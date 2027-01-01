import { code } from '../../packages/contracts/region.ts'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { pool, log } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import {
  base,
  command,
  modes,
  progress,
  validBill,
  type Mode,
  type Command,
  type RecordItem,
  type Board,
  type Bill,
} from '../../packages/contracts/billing.ts'
import { businessOf } from './business.ts'
import { browserHost } from './browser-login.ts'
import { live } from './deployment.ts'
import {
  gateway,
  connectStripe,
  verifyEvent,
  createDraft,
  finalise,
  syncBill,
  deliver,
  fail,
  type Keys,
} from './stripe.ts'

type Profile = {
  id: string
  business: string
  mode: Mode
  account: string
  credentials: Buffer | null
  checked: string | null
  last_event: string | null
}
function keys(profile: Profile): Keys {
  if (!profile.credentials) fail('Connect Stripe first.', 409)
  return open(profile.credentials, 'billing-keys:' + profile.id)
}
async function board(db: PoolClient, mode: Mode, p?: Profile): Promise<Board> {
  const records: RecordItem[] = p
    ? (
        await db.query<{ id: string; payload: Buffer }>(
          'SELECT id,payload FROM billing_records WHERE profile=$1 ORDER BY created DESC',
          [p.id],
        )
      ).rows.map((r) => open(r.payload, 'bill:' + p.id + ':' + r.id))
    : []
  return {
    mode,
    connected: !!p?.credentials,
    account: p?.account.slice(-6) ?? '',
    checked: p?.checked ?? null,
    lastEvent: p?.last_event ?? null,
    clients: records.filter((r) => r.kind === 'client'),
    projects: records.filter((r) => r.kind === 'project'),
    bills: records.filter((r) => r.kind === 'invoice'),
  }
}
async function save(db: PoolClient, p: Profile, r: RecordItem) {
  await db.query(
    `INSERT INTO billing_records(profile,id,kind,payload,external_id,checked)
 VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(profile,id) DO UPDATE SET payload=excluded.payload,external_id=excluded.external_id,checked=now()
 WHERE billing_records.kind=excluded.kind`,
    [
      p.id,
      r.id,
      r.kind,
      seal(r, 'bill:' + p.id + ':' + r.id),
      r.kind === 'project' ? null : r.stripe || null,
    ],
  )
}
// Persist checkpoints before remote calls. A session lock prevents two tabs or
// a webhook and a manual refresh from applying competing snapshots.
async function locked<T>(
  business: string,
  mode: Mode,
  fn: (db: PoolClient, p: Profile | undefined) => Promise<T>,
) {
  const db = await pool.connect()
  try {
    if (
      !(
        await db.query('SELECT pg_try_advisory_lock(hashtext($1),hashtext($2)) AS ok', [
          'billing:' + business,
          mode,
        ])
      ).rows[0].ok
    )
      fail('Stripe is already syncing. Please retry shortly.', 409)
    const p = (
      await db.query<Profile>('SELECT * FROM billing_profiles WHERE business=$1 AND mode=$2', [
        business,
        mode,
      ])
    ).rows[0]
    return await fn(db, p)
  } finally {
    db.release(true)
  }
}

async function update(db: PoolClient, p: Profile, s: Board, b: Bill, op?: Command) {
  const project = s.projects.find((r) => r.id === b.project) ?? fail('Project not found.', 404)
  const c = s.clients.find((r) => r.id === project.client) ?? fail('Customer not found.', 404)
  const stripe = gateway(keys(p).key)
  let next = b
  try {
    if (op?.op === 'retry' || op?.op === 'invoice') {
      if (b.status !== 'draft') return
      if (!b.stripe) {
        if (Date.now() - b.created > 23 * 3600000)
          fail('Check the original request in Stripe before retrying this invoice.', 409)
        next = await createDraft(stripe, b, c)
        await save(db, p, next)
      }
      await finalise(stripe, next, c, p.mode)
    }
    if (!next.stripe) fail('Retry the incomplete invoice first.')
    next = await syncBill(stripe, next, c, p.mode)
    if (op && (op.op === 'send' || op.op === 'refund' || op.op === 'void')) {
      if (op.confirm !== c.email || op.amount !== next.amount)
        fail('Check the recipient and amount again.', 409)
      next = await deliver(stripe, next, c, p.mode, op.op, op.request)
    }
    await save(db, p, next)
  } catch (e) {
    await save(db, p, { ...next, error: true })
    throw e
  }
}

function makeBill(action: Extract<Command, { op: 'invoice' }>): Bill {
  return {
    ...action.input,
    id: action.id,
    kind: 'invoice',
    created: Date.now(),
    stripe: '',
    number: '',
    link: '',
    pdf: '',
    status: 'draft',
    remaining: action.input.amount,
    due: 0,
    paid: 0,
    paidAt: 0,
    refunded: 0,
    sent: 0,
    error: false,
    charges: [],
    intentIds: [],
    refundPending: false,
    checked: 0,
  }
}
// Stage both records inside the same transaction as acceptance. The normal
// invoice retry path performs the remote work only after this commit.
export async function reserveDeposit(
  db: PoolClient,
  business: string,
  mode: Mode,
  client: string,
  email: string,
  project: string,
  id: string,
  title: string,
  total: number,
  amount: number,
) {
  if (!live) fail('Billing requires owner sign-in.', 409)
  const locked = (
    await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1),hashtext($2)) ok', [
      'billing:' + business,
      mode,
    ])
  ).rows[0].ok
  if (!locked) fail('Billing is busy. Please try again shortly.', 409)
  const p = (
    await db.query<Profile>('SELECT * FROM billing_profiles WHERE business=$1 AND mode=$2', [
      business,
      mode,
    ])
  ).rows[0]
  if (!p?.credentials) fail('The deposit is unavailable. Please contact the business.', 409)
  const data = await board(db, mode, p)
  if (
    !data.clients.some((c) => c.id === client && c.email.toLowerCase() === email) ||
    [...data.clients, ...data.projects, ...data.bills].some((r) => r.id === project || r.id === id)
  )
    fail('The deposit details have changed. Please contact the business.', 409)
  const record = {
    kind: 'project' as const,
    id: project,
    client,
    name: title,
    accepted: true as const,
    total,
    stage: 'Accepted' as const,
  }
  const input = {
    project,
    description: 'Deposit · ' + title,
    type: 'Deposit' as const,
    amount,
    days: 7,
  }
  if (!validBill(record, [], input)) fail('Check the deposit amount.', 409)
  await save(db, p, record)
  await save(db, p, makeBill({ op: 'invoice', id, input }))
}
export async function issueDeposit(business: string, mode: Mode, id: string) {
  try {
    await change(business, mode, { op: 'retry', id })
  } catch {
    log.warn('billing.quote_deposit_pending')
  }
}
async function change(business: string, mode: Mode, action: Command) {
  return locked(business, mode, async (db, p) => {
    if (action.op === 'connect' || action.op === 'test') {
      if (!live) fail('Connect Stripe on an HTTPS installation with owner sign-in.', 403)
      if (action.op === 'connect' && mode === 'live' && !action.confirmLive)
        fail('Confirm live mode.')
      const id = p?.id ?? randomUUID()
      const key =
        action.op === 'connect' ? action.key : p ? keys(p).key : fail('Connect Stripe first.')
      const url = 'https://' + browserHost + base + '/hook/' + id
      const verified = await connectStripe(
        key,
        mode,
        url,
        p ? { account: p.account, keys: p.credentials ? keys(p) : null } : undefined,
        async (account) => {
          if (
            (
              await db.query(
                'SELECT 1 FROM billing_profiles WHERE mode=$1 AND account=$2 AND business<>$3',
                [mode, account, business],
              )
            ).rowCount
          )
            fail('That Stripe account already belongs to another business.', 409)
        },
      )
      await db.query(
        `INSERT INTO billing_profiles(id,business,mode,account,credentials,checked)
      VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(id) DO UPDATE SET credentials=excluded.credentials,checked=now()`,
        [id, business, mode, verified.account, seal(verified.keys, 'billing-keys:' + id)],
      )
      return
    }
    if (!p) fail('Connect Stripe first.', 409)
    const secret = keys(p)
    const stripe = gateway(secret.key)
    if (action.op === 'disconnect') {
      await stripe.webhookEndpoints.del(secret.endpoint).catch((e: unknown) => {
        if (!(e instanceof Error && 'code' in e && e.code === 'resource_missing')) throw e
      })
      await db.query(
        'UPDATE billing_profiles SET credentials=NULL,checked=NULL,last_event=NULL WHERE id=$1',
        [p.id],
      )
      return
    }
    const data = await board(db, mode, p)
    const prior = [...data.clients, ...data.projects, ...data.bills].find((r) => r.id === action.id)
    if ('input' in action && prior) {
      if (prior.kind !== action.op) fail('Request reference already in use.', 409)
      return
    }
    if (action.op === 'client') {
      const { name, email, existing } = action.input
      if (data.clients.some((c) => c.email === email || c.stripe === existing))
        fail('This customer is already linked.', 409)
      const customer = existing
        ? await stripe.customers.retrieve(existing)
        : await stripe.customers.create(
            { name, email, metadata: { desk_client: action.id } },
            { idempotencyKey: 'desk:' + p.id + ':' + action.id },
          )
      if (
        customer.deleted ||
        customer.livemode !== (mode === 'live') ||
        customer.email?.toLowerCase() !== email ||
        customer.name !== name
      )
        fail('Use the exact name and email from Stripe.')
      return save(db, p, { kind: 'client', id: action.id, name, email, stripe: customer.id })
    }
    if (action.op === 'project') {
      const { client, source } = action.input
      if (!data.clients.some((c) => c.id === client)) fail('Customer not found.', 404)
      if (source) {
        if (code(action.input) !== 'GBP') fail('Linked catalogue deals require GBP.', 409)
        if (data.projects.some((v) => v.source === source))
          fail('That deal already has a project.', 409)
        if (
          !(
            await db.query(
              `SELECT 1 FROM shadow_enquiries e JOIN desk_accounts a ON e.account=a.id
        WHERE e.id=$1 AND a.business=$2`,
              [source, business],
            )
          ).rowCount
        )
          fail('Deal unavailable.', 404)
      }
      return save(db, p, { ...action.input, kind: 'project', stage: 'Accepted', id: action.id })
    }
    if (action.op === 'invoice') {
      const project = data.projects.find((r) => r.id === action.input.project)
      if (!project || !validBill(project, data.bills, action.input))
        fail('Check the amount, project balance and invoice type.', 409)
      const record = { ...makeBill(action), language: project.language }
      await save(db, p, record)
      return update(db, p, data, record, action)
    }
    if (prior?.kind === 'client' && action.op === 'sync') {
      const current = await stripe.customers.retrieve(prior.stripe)
      if (
        current.deleted ||
        !current.name ||
        !current.email ||
        !z.email().safeParse(current.email).success
      )
        fail('Check this customer in Stripe.')
      return save(db, p, { ...prior, name: current.name, email: current.email.toLowerCase() })
    }
    if (prior?.kind === 'project' && (action.op === 'start' || action.op === 'complete')) {
      const state = progress(prior, data.bills)
      if (action.op === 'complete' && !state.settled)
        fail('Settle all invoices before completing this project.')
      if (
        action.op === 'start' &&
        (prior.stage !== 'Accepted' ||
          (state.deposit &&
            (state.deposit.status !== 'paid' ||
              state.deposit.refunded ||
              state.deposit.refundPending)))
      )
        fail('The deposit is still outstanding.')
      return save(db, p, { ...prior, stage: action.op === 'start' ? 'Started' : 'Completed' })
    }
    if (prior?.kind !== 'invoice' || action.op === 'start' || action.op === 'complete')
      fail('Record unavailable.', 404)
    return update(db, p, data, prior, action)
  })
}

// Re-read Stripe instead of trusting amounts or the order of event delivery.
async function receive(id: string, raw: Buffer, signature: string) {
  const row = (
    await pool.query<Profile>(
      'SELECT * FROM billing_profiles WHERE id=$1 AND credentials IS NOT NULL',
      [id],
    )
  ).rows[0]
  if (!row) fail('Unknown endpoint.', 404)
  const secret = keys(row)
  let event
  try {
    event = verifyEvent(gateway(secret.key), secret, raw, signature, row.mode)
  } catch {
    fail('Invalid Stripe signature or mode.')
  }
  if (!event) return
  const { id: eventId, reference } = event
  await locked(row.business, row.mode, async (db, p) => {
    if (!p?.credentials?.equals(row.credentials!)) fail('Endpoint changed.', 409)
    if (
      (await db.query('SELECT 1 FROM billing_events WHERE profile=$1 AND event=$2', [id, eventId]))
        .rowCount
    )
      return
    const data = await board(db, row.mode, p)
    const bill = data.bills.find((b) => b.stripe === reference || b.charges.includes(reference))
    if (bill) await update(db, p, data, bill)
    await db.query(
      'INSERT INTO billing_events(profile,event,reference) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [id, eventId, reference],
    )
    await db.query('UPDATE billing_profiles SET last_event=now() WHERE id=$1', [id])
  })
}
// Catch missed events and partial outages, including refunds made from Stripe.
async function reconcile() {
  await pool.query("DELETE FROM billing_events WHERE received < now()-interval '31 days'")
  const due = await pool.query<{
    business: string
    mode: Mode
    id: string
  }>(`SELECT p.business,p.mode,r.id FROM billing_records r JOIN billing_profiles p ON p.id=r.profile
   WHERE p.credentials IS NOT NULL AND r.kind='invoice' AND r.external_id IS NOT NULL
   AND r.checked<now()-interval '2 hours' ORDER BY r.checked LIMIT 8`)
  for (const r of due.rows) {
    await change(r.business, r.mode, { op: 'sync', id: r.id }).catch(() =>
      log.warn('billing.refresh_failed'),
    )
  }
}
export const hookPath = base + '/hook/:profile'
export function billingRoutes(app: FastifyInstance) {
  app.get(base + '/:mode', async (req) => {
    const { mode } = z.object({ mode: modes }).safeParse(req.params).data ?? fail('Unknown mode.')
    const db = await pool.connect()
    try {
      const profile = (
        await db.query<Profile>('SELECT * FROM billing_profiles WHERE business=$1 AND mode=$2', [
          businessOf(req),
          mode,
        ])
      ).rows[0]
      return await board(db, mode, profile)
    } finally {
      db.release()
    }
  })
  app.post(
    base + '/:mode',
    { config: { rateLimit: { max: 35, timeWindow: '1 minute' } } },
    async (req) => {
      if (!live) fail('Billing changes require an active HTTPS installation.', 403)
      const { mode } = z.object({ mode: modes }).safeParse(req.params).data ?? fail('Unknown mode.')
      const input = command.safeParse(req.body)
      if (!input.success) fail('Check the billing fields, amount and Stripe mode.')
      try {
        await change(businessOf(req), mode, input.data)
      } catch (e) {
        if (e instanceof Error && 'review' in e) throw e
        if (e instanceof Error && 'code' in e && e.code === '23505')
          fail('This Stripe account or record is already linked.', 409)
        fail('Unable to confirm with Stripe. Check permissions and status before retrying.', 502)
      }
      return { ok: true }
    },
  )
  if (!live) return
  app.register(async (scope) => {
    scope.removeContentTypeParser('application/json')
    scope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) =>
      done(null, body),
    )
    scope.post(
      hookPath,
      { bodyLimit: 524288, config: { rateLimit: { max: 240, timeWindow: '1 minute' } } },
      async (req) => {
        const params = z.object({ profile: z.uuid() }).safeParse(req.params)
        const signature = req.headers['stripe-signature']
        if (!params.success || typeof signature !== 'string' || !Buffer.isBuffer(req.body))
          fail('Bad Stripe request.')
        await receive(params.data.profile, req.body, signature)
        return { received: true }
      },
    )
  })
  let working = false
  const timer = setInterval(() => {
    if (working) return
    working = true
    void reconcile()
      .catch(() => log.warn('billing.reconcile_failed'))
      .finally(() => {
        working = false
      })
  }, 60000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
  })
}

// Use the same lock as manual sync and webhooks. This path only reads Stripe.
export async function dailyBilling(db: PoolClient, business: string, mode: Mode, refresh?: string) {
  if (refresh) {
    if (!live) fail('Stripe refresh requires an active HTTPS installation.', 403)
    const lock = await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1),hashtext($2)) ok', [
      'billing:' + business,
      mode,
    ])
    if (!lock.rows[0].ok) fail('Stripe is syncing. Please retry shortly.', 409)
  }
  const profile = (
    await db.query<Profile>('SELECT * FROM billing_profiles WHERE business=$1 AND mode=$2', [
      business,
      mode,
    ])
  ).rows[0]
  const data = await board(db, mode, profile)
  if (!refresh) return data
  if (!profile?.credentials) fail('Reconnect Stripe before checking a reminder.', 409)
  const bill = data.bills.find((b) => b.id === refresh) ?? fail('Invoice unavailable.', 404)
  try {
    await update(db, profile, data, bill)
  } catch {
    fail('Stripe could not confirm the balance. No draft was approved.', 502)
  }
  return board(db, mode, profile)
}
