import { pinDeadlines } from './deadlines.ts'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { randomUUID } from 'node:crypto'
import { transaction } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import {
  sharedPath,
  sharedCommand,
  renderReply,
  type Shared,
  type Thread,
  type Action,
} from '../../packages/contracts/shared.ts'
import { businessOf } from './business.ts'
import { access } from './people.ts'
import { deny, logAction, staffFor } from './team.ts'
import { customerList, purchases, sharedSettings, storeSale } from './purchases.ts'
import { sheet } from './sheet.ts'

export function checkText(body: string) {
  if (/{{|}}/.test(body)) deny('Resolve all saved reply variables before previewing.', 422)
}
export async function checkWriter(db: PoolClient, id: string, sid: string) {
  const active = await db.query(
    'SELECT 1 FROM shared_threads WHERE message=$1 AND session_id<>$2 AND lease>now()',
    [id, sid],
  )
  if (active.rowCount)
    deny(
      'A colleague is preparing a reply. Ask them to release it or try again in five minutes.',
      409,
    )
}
type Content = Pick<Thread, 'assignee' | 'cover' | 'status' | 'tags' | 'draft'>
async function workspace(db: PoolClient, req: FastifyRequest, business: string): Promise<Shared> {
  const role = await access(db, req, business)
  if (role === 'finance') deny()
  const actor = staffFor(req)?.member ?? 'owner'
  const settings = await sharedSettings(business, db)
  const members: Shared['members'] = [{ id: 'owner', name: 'Owner', role: 'owner' }]
  for (const u of (
    await db.query(
      "SELECT u.id,u.profile,g.role FROM team_grants g JOIN team_users u ON u.id=g.member WHERE g.business=$1 AND g.role<>'finance' AND u.login IS NOT NULL",
      [business],
    )
  ).rows)
    members.push({ id: u.id, name: open(u.profile, 'team:' + u.id).name, role: u.role })
  await pinDeadlines(db, business, settings.calendar)
  const rows = await db.query(
    `SELECT e.id,e.payload,e.received,e.due original,e.eligible,e.priority,CASE WHEN e.chat_result IS NOT NULL THEN 'chat' ELSE coalesce(e.channel,'email') END channel,
 t.revision,t.due,t.warning,t.payload state,CASE WHEN t.lease>now() THEN t.writer END writer,t.session_id=$2 mine,
 EXISTS(SELECT FROM inbox_delivery WHERE enquiry=e.id AND state='accepted') OR EXISTS(SELECT FROM shadow_reviews WHERE enquiry=e.id AND action='manual') answered
 FROM shadow_enquiries e JOIN desk_accounts a ON a.id=e.account LEFT JOIN shared_threads t ON t.message=e.id AND t.business=a.business
 WHERE a.business=$1 AND NOT e.archived ORDER BY e.received DESC`,
    [business, req.session.get('sid')],
  )
  const threads: Thread[] = []
  const allowed = new Set(members.map((m) => m.id))
  const c = settings.calendar
  for (const r of rows.rows) {
    const state: Content = r.state
      ? open(r.state, 'thread:' + business + ':' + r.id)
      : { assignee: null, cover: null, status: 'Open', tags: [], draft: '' }
    if (state.assignee && !allowed.has(state.assignee)) state.assignee = null
    if (state.cover && !allowed.has(state.cover)) state.cover = null
    if (role === 'service' && state.assignee !== actor && state.cover !== actor) continue
    const mail: ShadowContent = open(r.payload, r.id)
    const person = mail.quoteForm ? mail.customer : mail.source
    const due = r.due?.getTime() ?? r.original.getTime()
    const warning = r.warning?.getTime() ?? due - c.warning * 60000
    threads.push({
      ...state,
      id: r.id,
      version: r.revision ?? 0,
      channel: r.channel,
      received: r.received.toISOString(),
      eligible: r.eligible,
      priority: r.priority,
      due: new Date(due).toISOString(),
      warning,
      answered: r.answered,
      writer: r.writer ?? null,
      mine: !!r.writer && !!r.mine,
      name: person?.name ?? '',
      company: person?.company ?? '',
      subject: mail.source.subject ?? '',
      details: mail.source.details?.slice(0, 5000) ?? '',
      notes: [],
    })
  }
  const visible = new Map(threads.map((t) => [t.id, t]))
  for (const r of (
    await db.query('SELECT * FROM shared_notes WHERE business=$1 ORDER BY recorded DESC', [
      business,
    ])
  ).rows) {
    const item = visible.get(r.message)
    if (item)
      item.notes.push({
        ...open(r.payload, 'private:' + r.id),
        author: r.actor,
        at: r.recorded.toISOString(),
      })
  }
  const batches =
    role === 'owner'
      ? (
          await db.query('SELECT * FROM shared_imports WHERE business=$1 ORDER BY created DESC', [
            business,
          ])
        ).rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          created: r.created.toISOString(),
          count: open(r.receipt, 'import:' + business + ':' + r.id).length,
        }))
      : []
  return {
    actor,
    role,
    settings,
    members,
    threads,
    people: role === 'service' ? [] : await customerList(db, business),
    deals: role === 'service' ? [] : await purchases(business, db),
    batches,
  }
}
async function update(db: PoolClient, req: FastifyRequest, business: string, action: Action) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:shared'),hashtext($1))", [business])
  if (['import', 'preview', 'undo', 'export', 'deal'].includes(action.op)) {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:people'),hashtext($1))", [business])
    await db.query("SELECT pg_advisory_xact_lock(hashtext('today'),hashtext($1))", [business])
  }
  if ('id' in action && action.op !== 'deal' && action.op !== 'undo')
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [action.id])
  const data = await workspace(db, req, business)
  const { settings, role, actor } = data
  const manager = role === 'owner' || role === 'manager'
  const current = () => deny('This record changed. Refresh before saving.', 409)
  if (action.op === 'settings') {
    if (role !== 'owner') deny()
    if (action.revision !== settings.revision) current()
    for (const reply of action.replies) {
      try {
        renderReply(reply.text, { name: 'Name', company: 'Company', subject: 'Subject' })
      } catch {
        deny('Check saved reply variables.', 422)
      }
    }
    const { calendar, pipeline, replies, views } = action
    if (
      calendar.enabled &&
      Number(calendar.end.slice(0, 2)) * 60 +
        Number(calendar.end.slice(3)) -
        Number(calendar.start.slice(0, 2)) * 60 -
        Number(calendar.start.slice(3)) <
        30
    )
      deny('Choose at least 30 working minutes per day.', 422)
    await db.query(
      'INSERT INTO shared_settings VALUES($1,1,$2) ON CONFLICT(business) DO UPDATE SET revision=shared_settings.revision+1,payload=excluded.payload',
      [business, seal({ calendar, pipeline, replies, views }, 'settings:' + business)],
    )
    await logAction(
      db,
      business,
      actor,
      'Updated shared workspace settings',
      String(settings.revision + 1),
    )
    return {}
  }
  if (action.op === 'deal') {
    if (role === 'service') deny()
    if (action.revision !== settings.revision) current()
    await storeSale(db, business, actor, settings, action.id, action.version, action.data)
    return {}
  }
  if (
    action.op === 'preview' ||
    action.op === 'import' ||
    action.op === 'export' ||
    action.op === 'undo'
  ) {
    if (role !== 'owner') deny()
    return sheet(db, business, action, data)
  }
  const t = data.threads.find((t) => t.id === action.id) ?? deny('Conversation unavailable.', 403)
  const sid = req.session.get('sid')!
  const args = [business, t.id]
  const valid = (id: string | null) => {
    if (id && !data.members.some((m) => m.id === id)) deny('Choose a current member.', 422)
  }
  await db.query(
    'INSERT INTO shared_threads(business,message,due,warning) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [...args, t.due, new Date(t.warning)],
  )
  if (action.op === 'start' || action.op === 'release') {
    await checkWriter(db, t.id, sid)
    if (action.op === 'start') {
      if (t.answered || !t.eligible) deny('This conversation is read-only.', 409)
      await db.query(
        "UPDATE shared_threads SET writer=$3,session_id=$4,lease=now()+interval '5 minutes' WHERE business=$1 AND message=$2",
        [...args, actor, sid],
      )
    } else
      await db.query(
        'UPDATE shared_threads SET writer=NULL,session_id=NULL,lease=NULL WHERE business=$1 AND message=$2 AND session_id=$3',
        [...args, sid],
      )
    return {}
  }
  if (!('version' in action) || action.version !== t.version) current()
  let note = '',
    mention: string | null = null
  if (action.op === 'assign') {
    if (!manager && t.assignee !== actor && (t.assignee || action.assignee !== actor)) deny()
    valid(action.assignee)
    valid(action.cover)
    if (action.cover && action.cover === action.assignee)
      deny('Choose another colleague for cover.', 422)
    if (t.writer && !t.mine) deny('A colleague is replying. Wait until the reply is released.', 409)
    const moved = t.assignee !== action.assignee || t.cover !== action.cover
    t.assignee = action.assignee
    t.cover = action.cover
    t.status = action.status
    t.tags = [...new Set(action.tags)]
    if (moved) {
      await db.query(
        'UPDATE daily_items SET owner_id=$3,version=version+1 WHERE business=$1 AND id=ANY($2::text[])',
        [business, ['reply:' + t.id, 'quote:' + t.id], t.assignee === 'owner' ? null : t.assignee],
      )
      const name = (id: string | null) => data.members.find((m) => m.id === id)?.name ?? 'None'
      note = 'Assigned to ' + name(t.assignee) + ' · Cover ' + name(t.cover)
      mention = t.assignee
      await db.query(
        'UPDATE shared_threads SET writer=NULL,session_id=NULL,lease=NULL WHERE business=$1 AND message=$2',
        args,
      )
    }
    if (action.handover) note += (note ? ' · ' : '') + action.handover
  } else if (action.op === 'note') {
    valid(action.mention)
    note = action.text
    mention = action.mention
  } else if (action.op === 'draft') {
    if (!t.mine || !t.eligible || t.answered) deny('Start a reply before saving a draft.', 409)
    checkText(action.text)
    t.draft = action.text
    await db.query(
      'UPDATE shared_threads SET writer=NULL,session_id=NULL,lease=NULL WHERE business=$1 AND message=$2',
      args,
    )
  }
  if (note) {
    const id = randomUUID()
    await db.query(
      'INSERT INTO shared_notes(business,message,id,actor,payload) VALUES($1,$2,$3,$4,$5)',
      [...args, id, actor, seal({ text: note, mention }, 'private:' + id)],
    )
  }
  const { assignee, cover, status, tags, draft } = t
  await db.query(
    'UPDATE shared_threads SET payload=$3,revision=revision+1 WHERE business=$1 AND message=$2',
    [...args, seal({ assignee, cover, status, tags, draft }, 'thread:' + business + ':' + t.id)],
  )
  await logAction(db, business, actor, 'Shared Inbox · ' + action.op, t.id)
  return {}
}
export function sharedRoutes(app: FastifyInstance) {
  app.get(sharedPath, async (req) => transaction((db) => workspace(db, req, businessOf(req))))
  app.post(sharedPath, async (req) => {
    const action =
      sharedCommand.safeParse(req.body).data ??
      deny('Check the shared inbox fields and try again.', 422)
    return transaction((db) => update(db, req, businessOf(req), action))
  })
}
