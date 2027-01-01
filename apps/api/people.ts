import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { businessOf } from './business.ts'
import { staffFor, deny, logAction, changeTeam } from './team.ts'
import { lockBudget, budget } from './agent-policy.ts'
import { transaction } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import {
  root,
  change,
  rights,
  type Activity,
  type PeopleView,
  type Role,
} from '../../packages/contracts/people.ts'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import { moneyFor } from '../../packages/contracts/region.ts'
import { type RecordItem } from '../../packages/contracts/billing.ts'
import { money } from '../../packages/contracts/sales.ts'

export async function access(db: PoolClient, req: FastifyRequest, business: string): Promise<Role> {
  const staff = staffFor(req)
  if (!staff) return 'owner'
  const grant = await db.query(
    `SELECT role FROM team_grants g JOIN team_sessions s USING(member)
 WHERE g.member=$1 AND g.business=$2 AND s.id=$3 AND s.expires>now() FOR SHARE`,
    [staff.member, business, req.session.get('sid')],
  )
  return grant.rows[0]?.role ?? deny()
}
async function activity(db: PoolClient, business: string, role: Role) {
  const can = rights(role)
  const events: Activity[] = []
  if (can.messages) {
    // Retain all explicitly linked threads. Limit the recent unlinked picker.
    const messages = await db.query(
      `WITH recent AS (
   SELECT e.id FROM shadow_enquiries e JOIN desk_accounts a ON e.account=a.id
   WHERE a.business=$1 AND $2::boolean ORDER BY e.received DESC LIMIT 100)
   SELECT e.id,e.payload,e.received,a.label FROM shadow_enquiries e JOIN desk_accounts a ON e.account=a.id
   WHERE a.business=$1 AND (e.id IN(SELECT id FROM recent) OR e.id IN
    (SELECT reference FROM people_links WHERE business=$1 AND source='message'))`,
      [business, can.edit],
    )
    for (const row of messages.rows) {
      const c: ShadowContent = open(row.payload, row.id)
      const sender = c.quoteForm ? c.customer : c.source
      events.push({
        source: 'message',
        reference: row.id,
        at: row.received,
        title: c.source.subject || row.label,
        info: [row.label, sender?.name, sender?.email, c.source.details?.slice(0, 360)]
          .filter(Boolean)
          .join(' · '),
      })
    }
    if (can.quotes && messages.rowCount) {
      const quotes = await db.query(
        'SELECT enquiry,generated,kind,estimate FROM sales_requests WHERE enquiry=ANY($1::uuid[]) AND estimate IS NOT NULL',
        [messages.rows.map((row) => row.id)],
      )
      for (const q of quotes.rows) {
        const draft: { total: number; body: string } = open(q.estimate, 'estimate:' + q.enquiry)
        events.push({
          source: 'message',
          reference: q.enquiry,
          at: q.generated,
          title: 'Draft ' + q.kind + ' · ' + money(draft.total),
          info: draft.body.slice(0, 360),
        })
      }
    }
  }
  if (can.invoices) {
    const billing = await db.query(
      `SELECT r.profile,r.id,r.payload,r.created,p.mode FROM billing_records r JOIN billing_profiles p ON p.id=r.profile WHERE p.business=$1`,
      [business],
    )
    const records = billing.rows.map((r) => ({
      data: open(r.payload, 'bill:' + r.profile + ':' + r.id) as RecordItem,
      mode: r.mode,
      profile: r.profile,
      created: r.created,
    }))
    const projects = new Map<string, string>()
    for (const { data, profile } of records)
      if (data.kind === 'project') projects.set(profile + data.id, data.client)
    for (const { data, profile, mode, created } of records) {
      if (data.kind === 'client')
        events.push({
          source: 'client',
          reference: data.id,
          at: created,
          title: mode + ' · ' + data.name,
          info: data.email,
        })
      if (data.kind !== 'invoice') continue
      const reference = projects.get(profile + data.project)
      if (!reference) continue
      events.push({
        source: 'client',
        reference,
        at: created,
        title: mode + ' · ' + (data.number || data.type) + ' · ' + moneyFor(data.amount, data),
        info: [
          data.description,
          data.status,
          'Paid ' + moneyFor(data.paid, data),
          'Outstanding ' + moneyFor(data.remaining, data),
          'Refunded ' + moneyFor(data.refunded, data),
        ].join(' · '),
      })
      if (data.paidAt && data.paid > 0)
        events.push({
          source: 'client',
          reference,
          at: new Date(data.paidAt).toISOString(),
          title: mode + ' · Payment recorded · ' + moneyFor(data.paid, data),
          info: data.number || data.description,
        })
    }
  }
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
export function peopleRoutes(app: FastifyInstance, teamEnabled: boolean) {
  app.get(root, async (req) =>
    transaction(async (db) => {
      const business = businessOf(req)
      const role = await access(db, req, business),
        can = rights(role)
      const people = (
        await db.query(
          'SELECT id,profile,joined_to AS joined FROM people WHERE business=$1 ORDER BY created DESC',
          [business],
        )
      ).rows.map((p) => ({
        id: p.id,
        joined: p.joined,
        ...open(p.profile, 'person:' + business + ':' + p.id),
      }))
      const links = (
        await db.query(
          'SELECT person,source,reference FROM people_links WHERE business=$1 AND source=ANY($2::text[])',
          [business, [...(can.messages ? ['message'] : []), ...(can.invoices ? ['client'] : [])]],
        )
      ).rows
      const view: PeopleView = {
        teamEnabled,
        role,
        people,
        links,
        events: await activity(db, business, role),
        team: [],
        history: [],
        usage: [],
        policy: null,
        spent: 0,
      }
      if (can.admin) {
        const members = await db.query(
          `SELECT u.id,u.profile,g.role,CASE WHEN u.login IS NOT NULL THEN 'Active' WHEN expires>now() THEN 'Invited' ELSE 'Expired' END AS state
      FROM team_users u JOIN team_grants g ON u.id=g.member WHERE g.business=$1`,
          [business],
        )
        view.team = members.rows.map((r) => ({
          id: r.id,
          role: r.role,
          state: r.state,
          ...open(r.profile, 'team:' + r.id),
        }))
        view.history = (
          await db.query(
            'SELECT actor,event,subject,recorded FROM desk_history WHERE business=$1 ORDER BY id DESC LIMIT 100',
            [business],
          )
        ).rows
        view.usage = (
          await db.query(
            'SELECT agent,tool,source,state,recorded,micro_usd FROM agent_usage WHERE business=$1 ORDER BY recorded DESC LIMIT 100',
            [business],
          )
        ).rows
        Object.assign(view, await budget(db, business))
      }
      return view
    }),
  )
  app.post(root, async (req) => {
    const data = change.safeParse(req.body).data ?? deny('Check the supplied details.', 400)
    const business = businessOf(req)
    return transaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:people'),hashtext($1))", [
        business,
      ])
      const role = await access(db, req, business),
        can = rights(role)
      const actor = staffFor(req)?.member ?? 'owner'
      if (data.op === 'invite' || data.op === 'access') {
        if (!can.admin || !teamEnabled) deny()
        return changeTeam(db, business, data)
      }
      if (data.op === 'policy') {
        if (!can.admin) deny()
        await lockBudget(db, business)
        await db.query(
          `INSERT INTO agent_policy VALUES($1,$2,$3,$4)
     ON CONFLICT(business) DO UPDATE SET agent=excluded.agent,tools=excluded.tools,cap=excluded.cap`,
          [business, data.agent, data.tools, data.cap],
        )
        await logAction(
          db,
          business,
          actor,
          'Approved AI policy',
          data.agent +
            ' · ' +
            (data.tools.join(', ') || 'all tools disabled') +
            ' · ' +
            data.cap +
            ' US cents/month',
        )
        return {}
      }
      if (data.op === 'create') {
        if (!can.edit) deny()
        const id = randomUUID()
        await db.query('INSERT INTO people(business,id,profile) VALUES($1,$2,$3)', [
          business,
          id,
          seal(data.profile, 'person:' + business + ':' + id),
        ])
        await logAction(db, business, actor, 'Added contact', id)
        return { id }
      }
      if (data.op === 'merge' || data.op === 'undo') {
        if (!can.merge || data.person === data.target) deny()
        // No data is moved or deleted. Disallow chains and stale confirmations.
        const result =
          data.op === 'undo'
            ? await db.query(
                'UPDATE people SET joined_to=NULL WHERE business=$1 AND id=$2 AND joined_to=$3',
                [business, data.person, data.target],
              )
            : await db.query(
                `UPDATE people SET joined_to=$3 WHERE business=$1 AND id=$2 AND joined_to IS NULL
     AND EXISTS(SELECT FROM people WHERE business=$1 AND id=$3 AND joined_to IS NULL)
     AND NOT EXISTS(SELECT FROM people WHERE business=$1 AND joined_to=$2)`,
                [business, data.person, data.target],
              )
        if (!result.rowCount) deny('Contact changed. Refresh before trying again.', 409)
        await logAction(
          db,
          business,
          actor,
          data.op === 'merge' ? 'Confirmed merge' : 'Reversed merge',
          data.person + ' → ' + data.target,
        )
        return {}
      }
      if (data.source === 'client' ? !can.invoices : !can.edit) deny()
      if (
        !(
          await db.query('SELECT FROM people WHERE business=$1 AND id=$2 AND joined_to IS NULL', [
            business,
            data.person,
          ])
        ).rowCount
      )
        deny()
      const args = [business, data.person, data.source, data.reference]
      if (data.op === 'link') {
        const valid =
          data.source === 'message'
            ? 'SELECT FROM shadow_enquiries e JOIN desk_accounts a ON e.account=a.id WHERE a.business=$1 AND e.id=$2'
            : "SELECT FROM billing_records r JOIN billing_profiles p ON p.id=r.profile WHERE p.business=$1 AND r.kind='client' AND r.id=$2"
        if (!(await db.query(valid, [business, data.reference])).rowCount) deny()
        if (
          !(
            await db.query(
              'INSERT INTO people_links VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
              args,
            )
          ).rowCount
        )
          deny('Already linked. Refresh the timeline.', 409)
      } else if (
        !(
          await db.query(
            'DELETE FROM people_links WHERE business=$1 AND person=$2 AND source=$3 AND reference=$4',
            args,
          )
        ).rowCount
      )
        deny()
      await logAction(
        db,
        business,
        actor,
        data.op + ' ' + data.source,
        data.reference + ' → ' + data.person,
      )
      return {}
    })
  })
}
