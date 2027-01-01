import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import {
  phonePath,
  voicePath,
  phoneCommand,
  callLimit,
  type PhoneBoard,
  type Setup,
  type Note,
  type Callback,
} from '../../packages/contracts/phone.ts'
import { deadline } from '../../packages/contracts/shared.ts'
import {
  practise,
  reply,
  staffed,
  suitable,
  turn,
  type Step,
} from '../../packages/workflows/phone.ts'
import { transaction, log } from '../../packages/database/runtime.ts'
import { fingerprint, open, seal } from '../../packages/database/shadow.ts'
import { articles } from './support.ts'
import { sharedSettings } from './purchases.ts'
import { browserHost } from './browser-login.ts'
import { businessOf } from './business.ts'
import { staffFor } from './team.ts'
import { deny, logAction } from './audit.ts'

const base = (route: string) => 'https://' + browserHost + '/v1/phone/' + route + '/'
const bind = (b: string, id: string) => 'phone:' + b + ':' + id
function owner(req: FastifyRequest) {
  if (staffFor(req)) deny()
  return businessOf(req)
}
async function library(db: PoolClient, b: string) {
  return (await articles(db, b))
    .filter(suitable)
    .map((article) => ({ article, key: fingerprint(JSON.stringify(article)) }))
}
async function count(db: PoolClient, b: string) {
  return (
    (
      await db.query(
        "SELECT 1 FROM phone_calls WHERE business=$1 AND created>now()-interval '24 hours'",
        [b],
      )
    ).rowCount ?? 0
  )
}
async function board(b: string, available: boolean): Promise<PhoneBoard> {
  return transaction(async (db) => {
    const { calendar: c } = await sharedSettings(b, db)
    const active = (
      await db.query('SELECT * FROM phone_routes WHERE business=$1 AND expires>now()', [b])
    ).rows[0]
    const setup: Setup | null = active ? open(active.payload, bind(b, active.route)) : null
    const choices = (await library(db, b)).map(({ article, key }) => ({
      key,
      question: article.question,
      answer: article.answer,
    }))
    const calls = (
      await db.query(
        "SELECT * FROM phone_calls WHERE business=$1 AND step='callback' AND created>now()-interval '7 days' ORDER BY due",
        [b],
      )
    ).rows.map((row) => ({
      ...open(row.payload, bind(b, row.id)),
      id: row.id,
      created: +row.created,
      due: +row.due,
    }))
    return {
      available,
      open: staffed(c, Date.now()),
      hours:
        c.days.map((n) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][n - 1]).join(', ') +
        ' · ' +
        c.start +
        '–' +
        c.end +
        ' UK',
      count: await count(db, b),
      choices,
      calls,
      active: setup
        ? {
            url: base(active.route) + 'start',
            expires: +active.expires,
            staff: !!setup.staff,
            faqs: choices.filter((a) => setup.faqs.includes(a.key)).length,
          }
        : null,
    }
  })
}
async function closeTask(db: PoolClient, b: string, id: string) {
  await db.query(
    'UPDATE daily_items SET done=true,version=version+1 WHERE business=$1 AND id=$2 AND NOT done',
    [b, 'task:' + id],
  )
}
async function sweep() {
  await transaction(async (db) => {
    await db.query('DELETE FROM phone_routes WHERE expires<=now()')
    await db.query(
      "UPDATE phone_calls SET payload=NULL,step='end' WHERE step NOT IN ('callback','end') AND created<=now()-interval '10 minutes'",
    )
    const expired = await db.query(
      "DELETE FROM phone_calls WHERE (step='callback' AND created<=now()-interval '7 days') OR (step<>'callback' AND created<=now()-interval '24 hours') RETURNING business,id,step",
    )
    for (const row of expired.rows)
      if (row.step === 'callback') await closeTask(db, row.business, row.id)
  })
}
async function command(b: string, body: unknown, available: boolean) {
  const a =
    phoneCommand.safeParse(body).data ??
    deny('Check all fields. Use distinct UK numbers in +44 format.', 422)
  return transaction(async (db) => {
    if (a.op === 'close') {
      const changed = await db.query(
        "UPDATE phone_calls SET step='end',payload=NULL WHERE business=$1 AND id=$2 AND step='callback'",
        [b, a.id],
      )
      if (!changed.rowCount) deny('Callback already closed or unavailable.', 409)
      await closeTask(db, b, a.id)
      await logAction(db, b, 'owner', 'Phone callback closed', a.id)
      return {}
    }
    if (a.op === 'stop') {
      await db.query('DELETE FROM phone_routes WHERE business=$1', [b])
      await db.query(
        "UPDATE phone_calls SET step='end',payload=NULL WHERE business=$1 AND step NOT IN ('callback','end')",
        [b],
      )
      await logAction(db, b, 'owner', 'Phone pilot stopped', 'settings')
      return {}
    }
    const selected = (await library(db, b))
      .filter((s) => a.faqs.includes(s.key))
      .map((s) => s.article)
    if (selected.length !== a.faqs.length)
      deny('Phone answers changed. Refresh and review again.', 409)
    if (a.op === 'preview') return practise(a, selected, Date.now())
    if (!available) deny('A secured HTTPS owner installation is required.')
    const route = randomUUID()
    const saved = await db.query(
      "INSERT INTO phone_routes(business,route,expires,payload) VALUES($1,$2,now()+interval '24 hours',$3) ON CONFLICT(business) DO UPDATE SET route=excluded.route,expires=excluded.expires,payload=excluded.payload WHERE phone_routes.expires<=now()",
      [b, route, seal(a, bind(b, route))],
    )
    if (!saved.rowCount) deny('Stop the current pilot first.', 409)
    await logAction(db, b, 'owner', 'Phone pilot enabled', 'settings')
    return {}
  })
}

// Only the canonical HTTPS form endpoint accepts the test subaccount signature.
function verify(req: FastifyRequest, url: string, s: Setup) {
  if (
    req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded' ||
    typeof req.body !== 'string' ||
    req.headers['x-twilio-webhooks-signature-settings']
  )
    deny()
  const fields = new URLSearchParams(req.body)
  const keys = [...fields.keys()].sort()
  if (keys.length !== new Set(keys).size) deny()
  const data = Object.fromEntries(fields)
  const expected = createHmac('sha1', s.token)
    .update(url + keys.map((k) => k + data[k]).join(''))
    .digest('base64')
  const provided = Buffer.from(String(req.headers['x-twilio-signature'] ?? ''))
  if (provided.length !== expected.length || !timingSafeEqual(provided, Buffer.from(expected)))
    deny()
  if (
    data.AccountSid !== s.account ||
    data.From !== s.tester ||
    data.To !== s.line ||
    data.Direction !== 'inbound' ||
    !/^CA[a-f0-9]{32}$/i.test(data.CallSid ?? '')
  )
    deny()
  return data
}
const end = '<Response><Hangup/></Response>'
async function voice(req: FastifyRequest) {
  const { route, step } = req.params as { route: string; step: Step }
  if (
    !z.uuid().safeParse(route).success ||
    !['start', 'menu', 'speech', 'transfer', 'confirm'].includes(step) ||
    req.url !== '/v1/phone/' + route + '/' + step ||
    req.headers['x-desk-business'] !== undefined
  )
    deny()
  return transaction(async (db) => {
    // Serialise admission and transitions per test line. No external requests while locked.
    const row =
      (
        await db.query(
          'SELECT * FROM phone_routes WHERE route=$1 AND expires>clock_timestamp() FOR UPDATE',
          [route],
        )
      ).rows[0] ?? deny()
    const b: string = row.business,
      s: Setup = open(row.payload, bind(b, route))
    const data = verify(req, base(route) + step, s)
    const lookup = fingerprint(route + data.CallSid)
    const call = (
      await db.query(
        "SELECT *,created>clock_timestamp()-interval '10 minutes' AS recent FROM phone_calls WHERE business=$1 AND lookup=$2 FOR UPDATE",
        [b, lookup],
      )
    ).rows[0]
    const id: string = call?.id ?? randomUUID()
    if (step === 'start') {
      if (call || (await count(db, b)) >= callLimit) return end
      await db.query("INSERT INTO phone_calls(business,id,lookup,step) VALUES($1,$2,$3,'start')", [
        b,
        id,
        lookup,
      ])
    } else if (!call?.recent || call.step !== step) return end
    const { calendar } = await sharedSettings(b, db),
      now = Date.now()
    const sources =
      step === 'speech'
        ? (await library(db, b)).filter((a) => s.faqs.includes(a.key)).map((a) => a.article)
        : []
    const pending: Note | null = call?.payload ? open(call.payload, bind(b, id)) : null
    const result = turn(
      step,
      data,
      { sources, now, open: staffed(calendar, now), staff: !!s.staff },
      pending,
    )
    let due: Date | null = null
    let payload = result.next === 'confirm' && result.note ? seal(result.note, bind(b, id)) : null
    if (result.next === 'callback' && result.note) {
      // Escalate immediately if the normal target would outlast callback retention.
      const target = deadline(now, calendar.normal, calendar)
      due = new Date(target >= now + 6 * 86400000 ? now : target)
      const stored: Pick<Callback, 'number'> & Note = { ...result.note, number: s.tester }
      payload = seal(stored, bind(b, id))
      const task = 'task:' + id
      await db.query('INSERT INTO daily_items(business,id,payload,due) VALUES($1,$2,$3,$4)', [
        b,
        task,
        seal(
          { kind: 'Call', person: null, text: 'Review phone callback · ' + id.slice(0, 8) },
          'task:' + b + ':' + task,
        ),
        due,
      ])
      await logAction(db, b, 'phone', 'Pilot callback requested', id)
    }
    await db.query('UPDATE phone_calls SET step=$3,payload=$4,due=$5 WHERE business=$1 AND id=$2', [
      b,
      id,
      result.next,
      payload,
      due,
    ])
    return reply(result, base(route), s.staff)
  })
}
export function phoneRoutes(app: FastifyInstance, available: boolean) {
  app.get(phonePath, (req) => board(owner(req), available))
  app.post(phonePath, (req) => command(owner(req), req.body, available))
  if (!available) return
  const clean = () => void sweep().catch(() => log.error('phone.retention_failed'))
  clean()
  const timer = setInterval(clean, 30000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
  })
  app.register(async (sub) => {
    sub.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string', bodyLimit: 16384 },
      (_req, body, done) => done(null, body),
    )
    sub.post(voicePath, async (req, res) => res.type('text/xml').send(await voice(req)))
  })
}
