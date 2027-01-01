import { randomUUID } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import {
  helpPath,
  portalPath,
  supportCommand,
  deadline,
  type Article,
  type Command,
  type Support,
  type SupportResult,
} from '../../packages/contracts/support.ts'
import { expiresAt } from '../../packages/contracts/quotes.ts'
import { candidates, grounded, assess, handover } from '../../packages/workflows/support.ts'
import { event, findCase, saveCase, unpack } from './support-store.ts'
import { businessOf } from './business.ts'
import { staffFor } from './team.ts'
import { deny, logAction } from './audit.ts'
import { members } from './visits.ts'
import { activeRecipient, portal, portals, publish } from './portal.ts'
import { register, customerPolling, download, sendCustomer } from './customer-telegram.ts'
import { apiKey, current } from './agent.ts'
import { runTool } from './agent-policy.ts'
import { live } from './deployment.ts'

const key = (b: string, id: string) => 'knowledge:' + b + ':' + id
function scope(req: FastifyRequest) {
  const b = businessOf(req),
    staff = staffFor(req)
  if (staff && !staff.businesses.some((s) => s.id === b && ['service', 'manager'].includes(s.role)))
    deny()
  return { b, actor: staff?.member ?? 'owner', owner: !staff }
}
export async function articles(db: PoolClient, b: string, owner = false): Promise<Article[]> {
  const rows = await db.query(
    'SELECT * FROM support_sources WHERE business=$1 AND ($2 OR (approved AND expires>clock_timestamp())) ORDER BY expires FOR SHARE',
    [b, owner],
  )
  return rows.rows.map((r) => ({
    ...open(r.payload, key(b, r.id)),
    id: r.id,
    until: +r.expires,
    approved: r.approved,
  }))
}
async function board(req: FastifyRequest): Promise<Support> {
  const { b, actor, owner } = scope(req)
  return transaction(async (db) => {
    const rows = await db.query(
      'SELECT * FROM support_cases WHERE business=$1 ORDER BY updated DESC',
      [b],
    )
    const tickets = rows.rows
      .map((r) => unpack(r).ticket)
      .filter((t) => owner || t.assigned === actor)
    return {
      tickets,
      actor,
      owner,
      team: owner ? await members(db, b) : [],
      sources: await articles(db, b, owner),
      bot: owner
        ? ((await db.query('SELECT id,name,issue FROM customer_bots WHERE business=$1', [b]))
            .rows[0] ?? null)
        : null,
      ...(owner ? await portals(db, b) : { people: [], portals: [] }),
    }
  })
}
async function suggest(b: string, actor: string, a: Extract<Command, { op: 'draft' }>) {
  const context = () =>
    transaction(async (db) => {
      const { ticket: t } = await findCase(db, b, a.id, a.version)
      if (actor !== 'owner' && t.assigned !== actor) deny()
      const question = t.events.findLast((e) => e.type === 'Customer')?.text ?? ''
      const choices = candidates(
        await articles(db, b),
        a.audience,
        question,
        Date.now(),
        a.ai && a.audience === 'Customers',
      )
      return { question, choices }
    })
  const { question, choices } = await context()
  if (!a.ai || a.audience === 'Staff' || choices.length !== 1) return grounded(choices)
  const api = apiKey(b)
  if (!live || !api || !(await current(pool, false, b)).config.consent)
    return handover('AI is disabled. Use local matching or hand over to staff.')
  try {
    const result = await runTool(b, 'draft', 'Support source review', () =>
      assess(api, question, choices[0]!),
    )
    return grounded((await context()).choices, result.data)
  } catch {
    return handover('The AI check was unavailable. Review manually.')
  }
}
async function change(req: FastifyRequest): Promise<SupportResult> {
  const { b, actor, owner } = scope(req)
  const a = supportCommand.safeParse(req.body).data ?? deny('Check the support fields.', 422)
  if (
    !owner &&
    ['publish', 'revoke', 'register', 'disconnect', 'source', 'approve', 'assign'].includes(a.op)
  )
    deny()
  if (a.op === 'register') {
    if (!live) deny('Customer Telegram requires an owner-secured installation.')
    return register(b, a.token)
  }
  if (a.op === 'draft') return { suggestion: await suggest(b, actor, a) }
  if (a.op === 'attachment') {
    if (!live) deny()
    return download(b, a.id, a.message, actor)
  }
  let delivery = ''
  const result = await transaction(async (db) => {
    const audit = (text: string, id: string) => logAction(db, b, actor, text, id)
    if (a.op === 'publish' || a.op === 'revoke') return publish(db, b, a)
    if (a.op === 'disconnect') {
      if (
        !(await db.query('DELETE FROM customer_bots WHERE business=$1 AND id=$2', [b, a.id]))
          .rowCount
      )
        deny()
      await audit('Disconnected customer Telegram', a.id)
      return { ok: true }
    }
    if (a.op === 'source') {
      const id = randomUUID(),
        until = expiresAt(a.input.expires)
      if (a.input.expires > '2099-12-31' || !(until > Date.now()))
        deny('Choose a current expiry date.', 422)
      await db.query(
        'INSERT INTO support_sources(business,id,expires,payload) VALUES($1,$2,$3,$4)',
        [b, id, new Date(until), seal(a.input, key(b, id))],
      )
      await audit('Indexed support passage for review', id)
      return { ok: true }
    }
    if (a.op === 'approve') {
      const changed = await db.query(
        'UPDATE support_sources SET approved=$3 WHERE business=$1 AND id=$2 AND (NOT $3 OR expires>clock_timestamp())',
        [b, a.id, a.approved],
      )
      if (!changed.rowCount) deny('Source expired or unavailable.', 409)
      await audit(a.approved ? 'Approved source' : 'Retired source', a.id)
      return { ok: true }
    }
    const c = await findCase(db, b, a.id, a.version),
      t = c.ticket
    if (!owner && t.assigned !== actor) deny()
    if (t.closed && a.op !== 'reopen' && a.op !== 'note')
      deny('Reopen the case before making changes.', 409)
    const add = (text: string) => t.events.push(event('Change', actor, text))
    switch (a.op) {
      case 'assign': {
        const m = (await members(db, b)).find((m) => m.id === a.member) ?? deny()
        t.assigned = m.id
        t.handoff = true
        add('Assigned to ' + m.name)
        break
      }
      case 'note':
        t.events.push(event('Internal', actor, a.text))
        break
      case 'priority':
        t.level = a.level
        t.due = deadline(t.opened, t.level)
        add('Priority ' + t.level + ' · due ' + new Date(t.due).toISOString())
        break
      case 'resolve':
        t.closed = Date.now()
        t.handoff = false
        t.events.push(event('Resolution', actor, a.text))
        break
      case 'reopen':
        if (!t.closed) deny('Case is already open.', 409)
        t.closed = null
        t.opened = Date.now()
        t.due = deadline(t.opened, t.level)
        t.handoff = true
        add('Reopened · due ' + new Date(t.due).toISOString())
        break
      case 'reply': {
        if (!c.route && (!c.portal || !(await activeRecipient(db, b, c.portal))))
          deny('The customer portal has expired or changed. Check access before replying.', 409)
        const e = event('Reply', actor, a.text)
        const sources = await articles(db, b, true)
        if (
          sources.some(
            (s) => s.audience === 'Staff' && a.text.toLowerCase().includes(s.answer.toLowerCase()),
          )
        )
          deny('Internal guidance cannot be sent to customers.', 422)
        if (
          !a.source &&
          sources.some(
            (s) =>
              s.audience === 'Customers' &&
              s.answer === a.text &&
              (!s.approved || s.until <= Date.now()),
          )
        )
          deny('Check the approved customer source again.', 409)
        if (a.source) {
          const source = sources.find((s) => s.id === a.source)
          if (
            !source ||
            !source.approved ||
            source.until <= Date.now() ||
            source.audience !== 'Customers' ||
            source.answer !== a.text
          )
            deny('Check the approved customer source again.', 409)
          e.source = source.title
        }
        if (c.route) {
          if (!owner || !live) deny('Only the owner can send a Telegram reply.')
          if (
            !(
              await db.query('SELECT 1 FROM customer_bots WHERE business=$1 AND id=$2', [
                b,
                c.route.bot,
              ])
            ).rowCount
          )
            deny('Original customer bot disconnected.', 409)
          e.delivery = 'Unconfirmed'
          delivery = e.id
        }
        t.events.push(e)
        t.handoff = false
        break
      }
    }
    await saveCase(db, b, c)
    await audit('Support · ' + a.op, t.id)
    return { ok: true }
  })
  if (delivery && a.op === 'reply') await sendCustomer(b, a.id, delivery)
  return result
}
export function supportRoutes(app: FastifyInstance) {
  app.get(helpPath, board)
  app.post(helpPath, change)
  app.post(portalPath, { config: { rateLimit: { max: 50, timeWindow: '1 minute' } } }, (req) =>
    portal(req.body),
  )
  if (live) customerPolling(app)
}
