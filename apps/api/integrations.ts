import { randomUUID, randomBytes, createHmac } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { pool, transaction, log } from '../../packages/database/runtime.ts'
import { fingerprint, open, seal } from '../../packages/database/shadow.ts'
import {
  feedPath,
  pull,
  endpoint,
  type Action,
  type Scope,
  type Subscription,
  type Delivery,
} from '../../packages/contracts/commerce.ts'
import { deny } from './audit.ts'
type Keys = { name: string; url: string | null; signing: string }
type Client = { business: string; id: string; scopes: Scope[]; payload: Buffer; revoked: boolean }
type Event = {
  id: string
  topic: string
  subject: string
  created: Date
  attempts: number
  payload: Buffer | null
  replayed: boolean
}
const secret = () => randomBytes(32).toString('hex')
const key = (b: string, id: string) => 'subscription:' + b + ':' + id
const keys = (s: Client): Keys => open(s.payload, key(s.business, s.id))
const lookup = (token: string) => fingerprint('subscription:' + token)
const lease =
  "(state='Queued' OR (state='Pending' AND lease<=clock_timestamp() AND attempts<CASE WHEN replayed THEN 4 ELSE 3 END))"
export async function subscriptions(db: PoolClient, b: string) {
  const subscriptions: Subscription[] = (
    await db.query<Client>('SELECT * FROM integrations WHERE business=$1', [b])
  ).rows.map((s) => {
    const { name, url } = keys(s)
    return {
      id: s.id,
      name,
      host: url ? new URL(url).hostname : 'Pull API',
      revoked: s.revoked,
      scopes: s.scopes,
    }
  })
  const history: Delivery[] = (
    await db.query(
      'SELECT id,subscription,topic AS type,created,state,attempts,replayed FROM integration_events WHERE business=$1 ORDER BY created DESC LIMIT 150',
      [b],
    )
  ).rows.map((r) => ({ ...r, at: +r.created }))
  return { subscriptions, history }
}
export async function manage(
  db: PoolClient,
  b: string,
  a: Extract<Action, { op: 'subscribe' | 'revoke' | 'retry' }>,
) {
  if (a.op === 'subscribe') {
    const token = secret(),
      signing = secret(),
      id = randomUUID()
    const payload = seal({ name: a.name, url: a.url, signing }, key(b, id))
    await db.query(
      'INSERT INTO integrations(business,id,lookup,payload,scopes) VALUES($1,$2,$3,$4,$5)',
      [b, id, a.url ? null : lookup(token), payload, [...new Set(a.scopes)]],
    )
    return { id, signing, ...(!a.url ? { token } : {}) }
  }
  if (a.op === 'revoke') {
    const result = await db.query<Client>(
      'SELECT * FROM integrations WHERE business=$1 AND id=$2 AND NOT revoked FOR UPDATE',
      [b, a.id],
    )
    const s = result.rows[0] ?? deny('Subscription unavailable.', 409)
    await db.query(
      'UPDATE integrations SET revoked=true,lookup=NULL,payload=$3 WHERE business=$1 AND id=$2',
      [b, a.id, seal({ name: keys(s).name, url: null, signing: '' }, key(b, a.id))],
    )
    await db.query(
      "UPDATE integration_events SET receipt=NULL,lease=NULL,payload=NULL,state=CASE WHEN state='Delivered' THEN state ELSE 'Revoked' END WHERE business=$1 AND subscription=$2",
      [b, a.id],
    )
  } else {
    const updated = await db.query(
      `UPDATE integration_events e SET state='Queued',lease=NULL,receipt=NULL,replayed=true
 FROM integrations i WHERE i.id=e.subscription AND NOT i.revoked AND e.business=$1 AND e.id=$2 AND e.state='Failed' AND NOT e.replayed AND e.created>now()-interval '30 days'`,
      [b, a.id],
    )
    if (!updated.rowCount) deny('This event cannot be replayed.', 409)
  }
  return {}
}
async function current(db: PoolClient, s: Client, v: Event) {
  const params = [s.business, v.subject]
  if (v.topic.startsWith('customer.')) {
    const r = (
      await db.query(
        'SELECT profile FROM people WHERE business=$1 AND id=$2 AND joined_to IS NULL',
        params,
      )
    ).rows[0]
    if (!r) return { id: v.subject, unavailable: true }
    const { name, email } = open(r.profile, 'person:' + s.business + ':' + v.subject)
    return { id: v.subject, name, email }
  }
  const row = (
    await db.query('SELECT due,done,payload FROM daily_items WHERE business=$1 AND id=$2', params)
  ).rows[0]
  if (!row?.payload) return { id: v.subject, unavailable: true }
  const { text, kind } = open(row.payload, 'task:' + s.business + ':' + v.subject)
  return { id: v.subject, kind, text, due: row.due, done: row.done }
}
async function claim(db: PoolClient, s: Client) {
  const result = await db.query<Event>(
    `SELECT * FROM integration_events WHERE subscription=$1 AND business=$2 AND ${lease} AND created>now()-interval '30 days' ORDER BY created,id LIMIT 1 FOR UPDATE`,
    [s.id, s.business],
  )
  const v = result.rows[0]
  if (!v) return null
  if (!s.scopes.some((scope) => v.topic.startsWith(scope + '.'))) deny()
  const aad = 'event:' + s.id + ':' + v.id
  const data = v.payload ? open(v.payload, aad) : await current(db, s, v)
  const receipt = randomUUID()
  await db.query(
    "UPDATE integration_events SET attempts=attempts+1,receipt=$2,lease=clock_timestamp()+interval '2 minutes',state='Pending',payload=$3 WHERE id=$1",
    [v.id, receipt, seal(data, aad)],
  )
  const body = JSON.stringify({
    id: v.id,
    type: v.topic,
    at: v.created.toISOString(),
    receipt,
    data,
  })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', keys(s).signing)
    .update(timestamp + '.' + body)
    .digest('hex')
  return {
    body,
    headers: { 'x-desk-time': timestamp, 'x-desk-signature': signature },
    receipt,
    id: v.id,
  }
}
async function acknowledge(db: PoolClient, s: Client, id: string, receipt: string) {
  const ok = await db.query(
    "UPDATE integration_events SET state='Delivered',payload=NULL,receipt=NULL,lease=NULL WHERE subscription=$1 AND id=$2 AND state='Pending' AND receipt=$3 AND lease>clock_timestamp()",
    [s.id, id, receipt],
  )
  if (!ok.rowCount) deny('Receipt expired or already used.', 409)
}
async function expire(db: PoolClient, s: Client) {
  await db.query(
    `UPDATE integration_events SET state='Failed',receipt=NULL,lease=NULL WHERE subscription=$1 AND state='Pending' AND lease<=clock_timestamp() AND attempts>=CASE WHEN replayed THEN 4 ELSE 3 END`,
    [s.id],
  )
}
export function eventRoutes(app: FastifyInstance) {
  app.post(
    feedPath,
    { config: { rateLimit: { max: 90, timeWindow: '1 minute' } } },
    async (req, res) => {
      const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] ?? deny()
      const action = pull.safeParse(req.body).data ?? deny('Invalid subscription request.', 422)
      const value = await transaction(async (db) => {
        const s =
          (
            await db.query<Client>(
              'SELECT * FROM integrations WHERE lookup=$1 AND NOT revoked FOR UPDATE',
              [lookup(token)],
            )
          ).rows[0] ?? deny()
        if (action.op === 'ack') {
          await acknowledge(db, s, action.id, action.receipt)
          return true
        }
        await expire(db, s)
        return claim(db, s)
      })
      if (value === true) return { ok: true }
      if (!value) return res.code(204).send()
      return res.headers(value.headers).type('application/json').send(value.body)
    },
  )
}
export async function dispatch(db: PoolClient, id: string) {
  const s = (
    await db.query<Client>(
      'SELECT * FROM integrations WHERE id=$1 AND NOT revoked AND lookup IS NULL FOR UPDATE',
      [id],
    )
  ).rows[0]
  if (!s) return
  const url = endpoint.parse(keys(s).url)
  const packet = await claim(db, s)
  if (!packet) return
  // Hold this subscription lock through delivery so a revocation cannot
  // complete between checking the key and transmitting the payload.
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', ...packet.headers },
      body: packet.body,
      signal: AbortSignal.timeout(5000),
    })
    await response.body?.cancel()
    if (!response.ok) return
  } catch {
    return
  }
  await acknowledge(db, s, packet.id, packet.receipt)
}
export function startEvents(app: FastifyInstance, send: boolean) {
  let busy = false
  const timer = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      await pool.query("DELETE FROM integration_events WHERE created<now()-interval '30 days'")
      await pool.query(
        "UPDATE integration_events SET state='Failed',receipt=NULL,lease=NULL WHERE state='Pending' AND lease<=clock_timestamp() AND attempts>=CASE WHEN replayed THEN 4 ELSE 3 END",
      )
      if (!send) return
      const due = await pool.query(
        `SELECT DISTINCT subscription FROM integration_events JOIN integrations ON integrations.id=subscription WHERE lookup IS NULL AND NOT revoked AND ${lease}`,
      )
      for (const { subscription } of due.rows) await transaction((db) => dispatch(db, subscription))
    } catch {
      log.error('integration.dispatch_failed')
    } finally {
      busy = false
    }
  }, 15000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
  })
}
