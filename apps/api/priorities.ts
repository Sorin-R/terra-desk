import { pinDeadlines } from './deadlines.ts'
import { purchases } from './purchases.ts'
import type { PoolClient } from 'pg'
import { open } from '../../packages/database/shadow.ts'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import type { Deal } from '../../packages/contracts/sales.ts'
import { closed } from '../../packages/contracts/sales.ts'
import {
  type Daily,
  type Item,
  type Person,
  permitted,
  overdue,
  instant,
  suggest,
} from '../../packages/contracts/today.ts'
import { type Role } from '../../packages/contracts/people.ts'
import { dailyBilling } from './billing.ts'

export async function priorities(
  db: PoolClient,
  business: string,
  role: Role,
  member: string,
  enabled: boolean,
): Promise<Daily> {
  const owner = role === 'owner',
    now = Date.now()
  const people: Person[] = [],
    team: Daily['team'] = [],
    items: Item[] = [],
    proposals: Daily['proposals'] = []
  let bot: Daily['bot'] = null
  const links = new Map<string, string>()
  const merged = new Map<string, string>()
  if (owner) {
    for (const r of (
      await db.query('SELECT id,profile,joined_to FROM people WHERE business=$1', [business])
    ).rows) {
      if (r.joined_to) {
        merged.set(r.id, r.joined_to)
        continue
      }
      const { name, company } = open(r.profile, 'person:' + business + ':' + r.id)
      people.push({ id: r.id, name, company })
    }
    for (const r of (
      await db.query(
        'SELECT source,reference,coalesce(p.joined_to,p.id) person FROM people_links l JOIN people p ON p.id=l.person AND p.business=l.business WHERE l.business=$1',
        [business],
      )
    ).rows)
      links.set(r.source + r.reference, r.person)
    for (const r of (
      await db.query(
        'SELECT u.id,u.profile,g.role FROM team_grants g JOIN team_users u ON g.member=u.id WHERE g.business=$1 AND u.login IS NOT NULL',
        [business],
      )
    ).rows)
      team.push({ id: r.id, name: open(r.profile, 'team:' + r.id).name, role: r.role })
    const paired = (
      await db.query(
        `SELECT name,chat,expires,issue,CASE WHEN paired THEN 'paired' WHEN expires<=now() THEN 'expired' WHEN chat IS NULL THEN 'waiting' ELSE 'confirm' END state FROM private_bots WHERE business=$1`,
        [business],
      )
    ).rows[0]
    bot = paired ?? null
    for (const r of (
      await db.query(
        'SELECT id,payload FROM daily_proposals WHERE business=$1 AND expires>now() ORDER BY expires DESC',
        [business],
      )
    ).rows) {
      const p = open(r.payload, 'proposal:' + business + ':' + r.id)
      proposals.push({ ...p, id: r.id, matches: suggest(p.text, people) })
    }
  }
  const saved = (
    await db.query(
      `SELECT d.*,u.role FROM daily_items d LEFT JOIN team_grants u ON u.business=d.business AND u.member=d.owner_id WHERE d.business=$1`,
      [business],
    )
  ).rows
  const states = new Map(saved.map((r) => [r.id, r]))
  function add(base: Pick<Item, 'id' | 'kind' | 'due' | 'text' | 'person'> & Partial<Item>) {
    const row = states.get(base.id)
    const assignee = row?.role && permitted(row.role, base.kind) ? row.owner_id : 'owner'
    if (row?.done || (!owner && (member !== assignee || !permitted(role, base.kind)))) return
    items.push({
      ...base,
      person: owner && base.person ? (merged.get(base.person) ?? base.person) : null,
      owner: assignee,
      done: false,
      due: row?.due?.getTime() ?? base.due,
      snooze: row?.snooze?.getTime() ?? 0,
      hold: row?.hold ?? null,
      promise: row?.promise?.getTime() ?? 0,
      version: row?.version ?? 0,
    })
  }
  for (const r of saved)
    if (r.payload && !r.done && (owner || r.owner_id === member))
      add({ ...open(r.payload, 'task:' + business + ':' + r.id), id: r.id, due: r.due.getTime() })
  const grants = new Map(
    (await db.query('SELECT member,role FROM team_grants WHERE business=$1', [business])).rows.map(
      (row) => [row.member, row.role],
    ),
  )
  await pinDeadlines(db, business)
  const combined = await purchases(business, db)
  const linked = new Set(combined.flatMap((d) => d.messages))
  for (const sale of combined) {
    if (!sale.remind || closed(sale.stage)) continue
    const when = instant(sale.remind + 'T09:00')
    if (when)
      add({
        id: 'purchase:' + sale.id,
        kind: sale.stage === 'quoted' ? 'Quote' : 'Follow-up',
        text: 'Follow up ' + sale.title,
        person: sale.person,
        due: when,
      })
  }
  const enquiries = await db.query(
    `SELECT e.id,e.payload,coalesce(st.due,e.due) due,d.payload deal,st.payload shared,
 NOT EXISTS(SELECT FROM inbox_delivery WHERE enquiry=e.id AND state='accepted')
 AND NOT EXISTS(SELECT FROM shadow_reviews WHERE enquiry=e.id AND action='manual') waiting
 FROM shadow_enquiries e JOIN desk_accounts a ON e.account=a.id LEFT JOIN sales_deals d ON d.id=e.id LEFT JOIN shared_threads st ON st.message=e.id AND st.business=a.business
 WHERE a.business=$1 AND NOT e.archived AND (e.eligible OR d.payload IS NOT NULL)`,
    [business],
  )
  for (const r of enquiries.rows) {
    const shared = r.shared ? open(r.shared, 'thread:' + business + ':' + r.id) : null
    if (shared && shared.status !== 'Open') continue
    const deal: Deal | null = !linked.has(r.id) && r.deal ? open(r.deal, 'sale:' + r.id) : null
    if (deal && closed(deal.stage)) continue
    const quote = deal?.stage === 'quoted'
    if (!quote && !r.waiting) continue
    const id = (quote ? 'quote:' : 'reply:') + r.id
    if (shared?.assignee && !states.has(id)) {
      const grant = grants.get(shared.assignee)
      if (grant) states.set(id, { owner_id: shared.assignee, role: grant })
    }
    if (!owner && states.get(id)?.owner_id !== member) continue
    const mail: ShadowContent = open(r.payload, r.id)
    const name =
      (mail.quoteForm ? mail.customer?.name : mail.source.name) || mail.source.subject || 'Enquiry'
    add({
      id,
      kind: quote ? 'Quote' : 'Reply',
      person: links.get('message' + r.id) ?? null,
      text: (quote ? 'Follow up quote for ' : 'Reply to ') + name,
      due: (quote && deal?.remind ? instant(deal.remind + 'T09:00') : null) ?? r.due.getTime(),
    })
  }
  if (owner || role === 'finance')
    for (const mode of ['live', 'sandbox'] as const) {
      const board = await dailyBilling(db, business, mode)
      const projects = new Map(board.projects.map((p) => [p.id, p.client]))
      const clients = new Map(board.clients.map((c) => [c.id, c.name]))
      for (const b of board.bills) {
        if (!overdue(b, now)) continue
        const client = projects.get(b.project) ?? ''
        add({
          id: mode + ':' + b.id,
          kind: 'Invoice',
          text: (b.number || 'Invoice') + ' · ' + (clients.get(client) ?? b.description),
          person: links.get('client' + client) ?? null,
          mode,
          balance: b.remaining,
          currency: b.currency,
          due: b.due,
          blocked: !!(b.disputed || b.refunded || b.refundPending || b.error),
        })
      }
    }
  items.sort(
    (a, b) => a.due - b.due || (b.balance ?? 0) - (a.balance ?? 0) || a.id.localeCompare(b.id),
  )
  return { items, people, team, proposals, bot, enabled, owner, now }
}
