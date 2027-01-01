import type { PoolClient } from 'pg'
import { randomUUID } from 'node:crypto'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { seal, open, fingerprint } from '../../packages/database/shadow.ts'
import {
  initialPolicy,
  permitted,
  verified,
  type Action,
  type Board,
  type Connection,
  type Comment,
  type Direct,
  type Finding,
  type Policy,
  type Incoming,
  type Delivery,
} from '../../packages/contracts/social.ts'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import { deny, logAction } from './audit.ts'
import { purchases, sharedSettings } from './purchases.ts'
import { browserHost } from './browser-login.ts'
import { telegram } from '../../packages/workflows/private-assistant.ts'

export type Db = Pick<PoolClient, 'query'>
export async function socialLock(db: Db, business: string) {
  for (const area of ['desk:shared', 'today'])
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [area, business])
}
export async function preferences(
  db: Db,
  b: string,
): Promise<{ revision: number; policy: Policy }> {
  const row = (await db.query('SELECT * FROM social_policy WHERE business=$1', [b])).rows[0]
  return row
    ? { revision: row.revision, policy: open(row.payload, 'social-policy:' + b) }
    : { revision: 0, policy: initialPolicy }
}
export type PostRow = {
  business: string
  id: string
  payload: Buffer
  token: Buffer | null
  checked: Date | null
  failed: boolean
  lease: string | null
}
export function connection(row: PostRow): Connection {
  return {
    ...open(row.payload, 'social-post:' + row.id),
    id: row.id,
    active: !!row.token,
    checked: row.checked?.toISOString() ?? null,
    issue: row.failed
      ? 'Sync failed. Check ownership, token expiry, permissions and provider limits.'
      : '',
  }
}
export type Entry = {
  id: string
  source: string
  remote: string
  business: string
  revision: number
  signature: string
  payload: Buffer
  qualified: boolean
  purchase: string | null
  provisional: boolean
  alerted: boolean
  alert_issue: boolean
}
export type Detail = Incoming & Pick<Comment, 'caption' | 'parentText' | 'finding'>
export const unpack = (row: Entry): Detail => open(row.payload, 'social-entry:' + row.id)
async function direct(db: Db, b: string): Promise<Direct[]> {
  const rows = await db.query(
    `SELECT e.id,e.payload,e.received,m.purchase FROM shadow_enquiries e JOIN desk_accounts a ON a.id=e.account
 LEFT JOIN purchase_messages m ON m.message=e.id AND m.business=a.business
 WHERE a.business=$1 AND NOT e.archived AND e.channel IN ('messenger','instagram','whatsapp') ORDER BY e.received DESC`,
    [b],
  )
  const items: Direct[] = []
  for (const r of rows.rows) {
    const { social, source }: ShadowContent = open(r.payload, r.id)
    if (social)
      items.push({
        id: r.id,
        network:
          social.channel === 'messenger'
            ? 'Facebook'
            : social.channel === 'instagram'
              ? 'Instagram'
              : 'WhatsApp',
        account: social.account,
        identity: social.sender,
        author: source.name || social.sender,
        body: source.details,
        at: r.received.toISOString(),
        purchase: r.purchase,
      })
  }
  return items
}
export async function board(db: Db, b: string): Promise<Board> {
  const connections = (
    await db.query('SELECT * FROM social_posts WHERE business=$1 ORDER BY network,post', [b])
  ).rows.map(connection)
  const rows = (
    await db.query<Entry>('SELECT * FROM social_entries WHERE business=$1 ORDER BY recorded DESC', [
      b,
    ])
  ).rows
  const out = await db.query(
    'SELECT o.* FROM social_outbox o JOIN social_entries e ON e.id=o.entry WHERE e.business=$1',
    [b],
  )
  const historyByEntry = new Map<string, Comment['history']>()
  for (const o of out.rows) {
    const events = historyByEntry.get(o.entry) ?? []
    events.push({
      mode: o.mode,
      state: o.state,
      text: open(o.payload, 'social-out:' + o.entry + o.mode),
    })
    historyByEntry.set(o.entry, events)
  }
  const byPost = new Map(connections.map((s) => [s.id, s]))
  const comments = rows.map((r): Comment => {
    const detail = unpack(r)
    const s = byPost.get(r.source)!
    const history = historyByEntry.get(r.id) ?? []
    return {
      ...detail,
      id: r.id,
      revision: r.revision,
      source: r.source,
      purchase: r.purchase,
      history,
      actions: permitted(s, detail, Date.now()).filter(
        (mode) => !history.some((h) => h.mode === mode),
      ),
    }
  })
  return {
    ...(await preferences(db, b)),
    connections,
    comments,
    direct: await direct(db, b),
    deals: (await purchases(b, db)).map((d) => ({ id: d.id, title: d.title })),
    paired: !!(await db.query('SELECT 1 FROM private_bots WHERE business=$1 AND paired', [b]))
      .rowCount,
    alertIssue: rows.some((r) => r.alert_issue),
  }
}
export async function getEntry(db: Db, b: string, id: string, revision: number) {
  const row = (
    await db.query<Entry>(
      'SELECT * FROM social_entries WHERE business=$1 AND id=$2 AND revision=$3',
      [b, id, revision],
    )
  ).rows[0]
  return row ?? deny('Comment changed. Refresh and review it again.', 409)
}
async function unlink(db: Db, b: string, row: Entry) {
  await db.query('UPDATE social_entries SET purchase=NULL,provisional=false WHERE id=$1', [row.id])
  if (row.provisional)
    await db.query(
      `DELETE FROM purchases p WHERE business=$1 AND id=$2 AND revision=1
 AND NOT EXISTS(SELECT FROM social_entries WHERE business=$1 AND purchase=p.id)
 AND NOT EXISTS(SELECT FROM purchase_messages WHERE business=$1 AND purchase=p.id)`,
      [b, row.purchase],
    )
}
export async function record(
  db: PoolClient,
  s: Connection,
  b: string,
  prior: Entry | undefined,
  detail: Detail,
  signature: string,
) {
  const id = prior?.id ?? randomUUID(),
    f = detail.finding,
    qualified = f.route === 'Qualified'
  let purchase = prior?.purchase ?? null,
    provisional = prior?.provisional ?? false
  if (
    prior &&
    purchase &&
    !qualified &&
    provisional &&
    (
      await db.query('SELECT 1 FROM purchases WHERE business=$1 AND id=$2 AND revision=1', [
        b,
        purchase,
      ])
    ).rowCount
  ) {
    await unlink(db, b, prior)
    purchase = null
    provisional = false
  }
  if (qualified && !purchase) {
    purchase = randomUUID()
    provisional = true
    const label = (await sharedSettings(b, db)).pipeline.labels.new
    const title = (s.network + ' · ' + (f.service || s.label) + ' · ' + detail.author).slice(0, 120)
    await db.query('INSERT INTO purchases(business,id,payload) VALUES($1,$2,$3)', [
      b,
      purchase,
      seal(
        {
          title,
          person: null,
          stage: 'new',
          reason: '',
          fields: [],
          value: null,
          remind: null,
          label,
        },
        'purchase:' + b + ':' + purchase,
      ),
    ])
  }
  const notify = qualified && !prior?.alerted && (await preferences(db, b)).policy.alerts
  await db.query(
    `INSERT INTO social_entries(id,business,source,remote,recorded,revision,signature,payload,qualified,purchase,provisional,alerted)
 VALUES($1,$2,$3,$4,$5,1,$6,$7,$8,$9,$10,$11)
 ON CONFLICT(id) DO UPDATE SET revision=social_entries.revision+1,signature=$6,payload=$7,qualified=$8,purchase=$9,provisional=$10,alerted=social_entries.alerted OR $11`,
    [
      id,
      b,
      s.id,
      detail.remote,
      detail.at,
      signature,
      seal(detail, 'social-entry:' + id),
      qualified,
      purchase,
      provisional,
      notify,
    ],
  )
  const task = 'task:' + id
  if (f.route === 'Follow-up')
    await db.query(
      `INSERT INTO daily_items(business,id,payload,due) VALUES($1,$2,$3,now()) ON CONFLICT(business,id) DO NOTHING`,
      [
        b,
        task,
        seal(
          {
            kind: 'Follow-up',
            person: null,
            text: 'Review ' + s.network + ' comment on ' + s.label + ' in Social Inbox',
          },
          'task:' + b + ':' + task,
        ),
      ],
    )
  else
    await db.query('DELETE FROM daily_items WHERE business=$1 AND id=$2 AND version=1', [b, task])
  return notify ? id : null
}
export async function notifyOwner(b: string, id: string | null) {
  if (!id) return
  try {
    const bot = (await pool.query('SELECT * FROM private_bots WHERE business=$1 AND paired', [b]))
      .rows[0]
    if (!(await preferences(pool, b)).policy.alerts) return
    if (!bot) throw Error('Pair the private assistant first')
    const token: string = open(bot.token, 'bot:' + b + ':' + bot.id)
    await telegram(token, 'sendMessage', {
      chat_id: bot.chat,
      text: 'A social lead is ready for review. https://' + browserHost + '/#social/' + b,
      protect_content: true,
      link_preview_options: { is_disabled: true },
    })
  } catch {
    await pool.query('UPDATE social_entries SET alert_issue=true WHERE business=$1 AND id=$2', [
      b,
      id,
    ])
  }
}
export async function change(b: string, a: Extract<Action, { op: 'review' | 'link' | 'follow' }>) {
  const alert = await transaction(async (db) => {
    await socialLock(db, b)
    const row = await getEntry(db, b, a.id, a.revision),
      detail = unpack(row)
    const s = connection(
      (await db.query('SELECT * FROM social_posts WHERE id=$1 AND business=$2', [row.source, b]))
        .rows[0],
    )
    await logAction(db, b, 'owner', 'Social · ' + a.op, a.id)
    if (a.op === 'review') {
      const finding: Finding = {
        ...detail.finding,
        origin: 'Owner',
        route: a.route,
        reason: a.reason,
        confidence: null,
        suggestion: '',
      }
      return record(db, s, b, row, { ...detail, finding }, row.signature)
    }
    if (!row.purchase || !row.qualified) deny('Confirm the lead first.', 409)
    if (a.op === 'link') {
      if (
        !row.provisional ||
        !(
          await db.query('SELECT 1 FROM purchases WHERE business=$1 AND id=$2 AND revision=1', [
            b,
            row.purchase,
          ])
        ).rowCount
      )
        deny('This purchase was edited. Keep the original sales record.', 409)
      if (
        a.purchase === row.purchase ||
        !(await db.query('SELECT 1 FROM purchases WHERE business=$1 AND id=$2', [b, a.purchase]))
          .rowCount
      )
        deny()
      if (
        (
          await db.query('SELECT 1 FROM purchase_messages WHERE business=$1 AND purchase=$2', [
            b,
            row.purchase,
          ])
        ).rowCount
      )
        deny('The current opportunity already has linked messages.', 409)
      await unlink(db, b, row)
      await db.query('UPDATE social_entries SET purchase=$2,revision=revision+1 WHERE id=$1', [
        a.id,
        a.purchase,
      ])
    } else {
      const dm = (await direct(db, b)).find((d) => d.id === a.message)
      if (!dm || dm.purchase || !verified(s, detail, dm))
        deny('Verify the same account, sender and purchase first.', 409)
      await db.query('INSERT INTO purchase_messages(business,purchase,message) VALUES($1,$2,$3)', [
        b,
        row.purchase,
        a.message,
      ])
      await db.query('UPDATE purchases SET revision=revision+1 WHERE business=$1 AND id=$2', [
        b,
        row.purchase,
      ])
      await db.query(
        'UPDATE social_entries SET provisional=false,revision=revision+1 WHERE id=$1',
        [a.id],
      )
    }
    return null
  })
  await notifyOwner(b, alert)
}
export function confirmation(
  s: Connection,
  row: Entry,
  mode: Delivery,
  text: string,
  sid: string,
  period: number,
) {
  return fingerprint(
    JSON.stringify([
      sid,
      row.business,
      s.id,
      s.account,
      s.post,
      s.label,
      row.id,
      row.revision,
      mode,
      text,
      period,
    ]),
  )
}
