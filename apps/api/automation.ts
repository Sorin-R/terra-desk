import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { pool, transaction, log } from '../../packages/database/runtime.ts'
import {
  request,
  automationPath,
  ukDay,
  type Feedback,
  type Board,
  type Command,
} from '../../packages/contracts/automation.ts'
import { occurrence, match } from '../../packages/workflows/automation.ts'
import { businessOf } from './business.ts'
import { staffFor } from './team.ts'
import { deny, logAction } from './audit.ts'
import { settings, commitSettings, runs, stop, cycle } from './automation-store.ts'
import { signals } from './automation-signals.ts'
import { catalogue, grant, identity } from './portal.ts'
import { customerList } from './purchases.ts'
import { lockFeedback, responses, invite, preferences } from './feedback.ts'

async function feedback(db: PoolClient, b: string): Promise<Feedback[]> {
  const contacts = await customerList(db, b)
  const { completed } = await catalogue(db, b, contacts)
  const all = await responses(db, b)
  const opted = new Set((await db.query(preferences, [b])).rows.map((r) => r.person))
  const rows = await db.query(
    'SELECT * FROM client_portals WHERE business=$1 AND lookup IS NOT NULL AND expires>clock_timestamp()',
    [b],
  )
  return contacts.flatMap((p) => {
    const r = rows.rows.find((x) => x.person === p.id)
    const g = r ? grant(r) : null
    const portal = g && g.identity === identity(p) ? String(r.id) : ''
    const jobs = completed.filter(
      (j) => j.person === p.id && portal && j.keys.some((k) => g?.items.includes(k)),
    )
    const history = all.filter((i) => i.person === p.id)
    if (!history.length && !jobs.length && !opted.has(p.id)) return []
    return [
      {
        name: p.name,
        person: p.id,
        portal,
        available: jobs
          .filter((j) => !all.some((i) => i.job === j.id))
          .map(({ id, label }) => ({ id, label })),
        optedOut: opted.has(p.id),
        blocked: history.some((i) => !i.resolved),
        responses: history.map((i) => ({
          ...i,
          portal: jobs.some((j) => j.id === i.job) ? i.portal : '',
        })),
      },
    ]
  })
}
async function lock(db: PoolClient, b: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('automation'),hashtext($1))", [b])
}
const stale = (): never => deny('Refresh and check the latest settings.', 409)
async function apply(db: PoolClient, b: string, a: Command, expected?: number) {
  await lock(db, b)
  const { data, revision } = await settings(db, b)
  if (expected !== undefined && revision !== expected) stale()
  const now = Date.now(),
    today = ukDay(now)
  let checked = false
  let counts
  switch (a.op) {
    case 'preview': {
      const examples = (await signals(db, b, [{ ...a.rule, since: 0 }])).flatMap((s) => {
        const example = match(a.rule, s)
        return !example || s.stop ? [] : [example]
      })
      return {
        examples: examples.sort((a, b) => b.due - a.due).slice(0, 5),
        matches: examples.length,
      }
    }
    case 'template':
      if (a.apply && !data.industries.includes(a.industry)) data.industries.push(a.industry)
      if (!a.apply) data.industries = data.industries.filter((i) => i !== a.industry)
      break
    case 'enable':
      if (data.rules.some((r) => r.trigger === a.rule.trigger)) stale()
      data.rules.push({ ...a.rule, since: now })
      break
    case 'disable':
      data.rules = data.rules.filter((r) => r.trigger !== a.trigger)
      break
    case 'schedule': {
      const s = a.schedule
      if (
        s.first < today ||
        (s.industry && !data.industries.includes(s.industry)) ||
        data.schedules.some((x) => x.id === s.id)
      )
        stale()
      data.schedules.push({ ...s, state: 'Active', next: s.first })
      break
    }
    case 'change': {
      const s = data.schedules.find((s) => s.id === a.id) ?? stale()
      if (s.state === 'Cancelled' || s.state === a.state) stale()
      if (a.state === 'Active') {
        const next = occurrence(s, today)
        if (!s.next || !next) return stale()
        s.next = next > s.next ? next : s.next
      }
      s.state = a.state
      if (a.state === 'Cancelled') s.next = null
      break
    }
    case 'stop': {
      const v = (await runs(db, b)).find((v) => v.id === a.id) ?? stale()
      await stop(db, b, v, 'Stopped by owner')
      break
    }
    case 'invite':
    case 'review':
      await lockFeedback(db, b)
      await invite(db, b, await feedback(db, b), a)
      break
    case 'run':
      checked = true
      counts = await cycle(db, b, data, now)
      break
  }
  if (a.op === 'change' || a.op === 'disable') {
    const prefix =
      a.op === 'change'
        ? 'schedule:' + a.id + ':'
        : {
            'Job completed': 'job',
            'Quote idle': 'quote',
            'Payment received': 'payment',
            'Reply received': 'reply',
          }[a.trigger] + ':'
    for (const v of await runs(db, b))
      if (v.key.startsWith(prefix)) await stop(db, b, v, 'Stopped by owner')
  }
  await commitSettings(db, b, data, !checked, checked)
  if (expected !== undefined) await logAction(db, b, 'owner', 'Automation · ' + a.op, 'settings')
  return { counts }
}
export function automationRoutes(app: FastifyInstance, enabled: boolean) {
  app.get(automationPath, async (req) => {
    if (staffFor(req)) deny()
    const b = businessOf(req)
    return transaction(async (db) => {
      const { data, ...meta } = await settings(db, b)
      return {
        ...data,
        ...meta,
        runs: await runs(db, b, true),
        feedback: await feedback(db, b),
      } satisfies Board
    })
  })
  app.post(automationPath, async (req) => {
    if (staffFor(req)) deny()
    const { command, revision } =
      request.safeParse(req.body).data ?? deny('Check the rule, dates and required fields.', 422)
    return transaction((db) => apply(db, businessOf(req), command, revision))
  })
  if (!enabled) return
  let busy = false
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      for (const { business } of (
        await pool.query('SELECT business FROM automation_settings WHERE enabled')
      ).rows) {
        try {
          await transaction((db) => apply(db, business, { op: 'run' }))
        } catch {
          log.error('automation.check_failed')
          await pool.query('UPDATE automation_settings SET issue=true WHERE business=$1', [
            business,
          ])
        }
      }
    } catch {
      log.error('automation.unavailable')
    } finally {
      busy = false
    }
  }, 60000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
  })
}
