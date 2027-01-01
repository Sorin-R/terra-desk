import { addJob } from './job-store.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { open, seal, fingerprint } from '../../packages/database/shadow.ts'
import { contactCard, emptyCard, type Card } from '../../packages/contracts/setup.ts'
import { progress, state } from '../../packages/contracts/billing.ts'
import { closed } from '../../packages/contracts/sales.ts'
import {
  clientCommand,
  quoteCommand,
  quotesPath,
  responsePath,
  expiresAt,
  maximum,
  priced,
  priceList,
  total,
  type ClientQuote,
  type OwnerQuote,
  type QuoteBoard,
  type Input,
  type Status,
  type Line,
} from '../../packages/contracts/quotes.ts'
import { localScope, quoteAgent } from '../../packages/workflows/quote-agent.ts'
import { safeContext } from '../../packages/workflows/sales.ts'
import { businessOf } from './business.ts'
import { current, apiKey } from './agent.ts'
import { runTool } from './agent-policy.ts'
import { dailyBilling, issueDeposit, reserveDeposit } from './billing.ts'
import { purchases, customerList, grouped, sharedSettings } from './purchases.ts'
import { messageOpportunities } from './sales.ts'
import { deny, logAction } from './audit.ts'

type Snapshot = {
  input: Input
  brand: string
  card: Card
  lines: Line[]
  selected: string[]
  signed: string
  token: string
  invoice: string
  purchase?: string
}
export type QuoteRow = {
  business: string
  id: string
  version: number
  status: Status
  created: Date
  approved: Date | null
  decided: Date | null
  expires: Date
  current_version: boolean
  payload: Buffer
}
const aad = (b: string, id: string, v: number) => 'quote:' + b + ':' + id + ':' + v
export const snapshot = (r: QuoteRow): Snapshot => open(r.payload, aad(r.business, r.id, r.version))
const reference = (id: string) => 'Q-' + id.slice(0, 8).toUpperCase()
function status(r: QuoteRow): Status {
  return ['Draft', 'Approved'].includes(r.status) && r.expires.getTime() <= Date.now()
    ? 'Expired'
    : r.status
}
function visible(r: QuoteRow, q: Snapshot, link = ''): ClientQuote {
  const { recipient, title, scope, expires, deposit } = q.input
  return {
    ref: reference(r.id),
    version: r.version,
    brand: q.brand,
    card: q.card,
    lines: q.lines,
    recipient,
    title,
    scope,
    expires,
    status: status(r),
    selected: q.selected,
    deposit: deposit ? { mode: deposit.mode, amount: deposit.amount } : null,
    link,
  }
}
export async function opportunities(db: PoolClient, b: string) {
  const cfg = await current(db, false, b)
  return grouped(
    await purchases(b, db),
    await messageOpportunities(db, b, cfg),
    await customerList(db, b),
    b,
  )
}
async function workspace(db: PoolClient, b: string): Promise<QuoteBoard> {
  const { config, revision } = await current(db, false, b)
  const bills = {
    sandbox: await dailyBilling(db, b, 'sandbox'),
    live: await dailyBilling(db, b, 'live'),
  }
  const clients = Object.values(bills).flatMap((s) =>
    s.connected
      ? s.clients.map((c) => ({ id: c.id, mode: s.mode, name: c.name, email: c.email }))
      : [],
  )
  const sources = (await opportunities(db, b))
    .filter((s) => (s.deal.currency ?? 'GBP') === 'GBP' && !s.archived && !closed(s.deal.stage))
    .map((d) => ({ id: d.id, title: d.product || d.subject, name: d.name, email: d.address }))
  const rows = await db.query<QuoteRow>(
    'SELECT * FROM quote_versions WHERE business=$1 ORDER BY created DESC,version DESC',
    [b],
  )
  const quotes = rows.rows.map((r): OwnerQuote => {
    const q = snapshot(r),
      d = q.input.deposit
    const billing = d ? bills[d.mode] : undefined,
      project = billing?.projects.find((p) => p.id === r.id),
      invoice = billing?.bills.find((i) => i.id === q.invoice)
    return {
      ...visible(r, q),
      id: r.id,
      input: q.input,
      created: r.created.toISOString(),
      decided: r.decided?.toISOString() ?? null,
      current: r.current_version,
      signed: q.signed,
      token: status(r) === 'Approved' ? q.token : '',
      balance: project && billing ? progress(project, billing.bills).remaining : null,
      invoiceState: invoice ? state(invoice) : '',
    }
  })
  return {
    quotes,
    clients,
    sources,
    brand: config.business,
    catalogue: revision,
    pricing: config.sales.pricing,
    offers: priceList(config),
  }
}
async function branding(db: PoolClient, b: string) {
  const row = (await db.query('SELECT payload FROM desk_setup WHERE business=$1', [b])).rows[0]
  return row ? contactCard.parse(open(row.payload, 'setup:' + b).card) : emptyCard
}
async function lock(db: PoolClient, b: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:shared'),hashtext($1))", [b])
}
async function check(db: PoolClient, b: string, input: Input) {
  const settings = await current(db, true, b)
  let lines: Line[]
  try {
    lines = priced(input, settings.config)
  } catch (e) {
    return deny((e as Error).message, 422)
  }
  const d = input.deposit
  if (d) {
    const board = await dailyBilling(db, b, d.mode)
    const customer = board.clients.find((c) => c.id === d.client)
    if (
      !board.connected ||
      !customer ||
      customer.email.toLowerCase() !== input.email ||
      customer.name !== input.recipient
    )
      deny('Select the current billing customer and check the mode.', 409)
  }
  if (
    input.source &&
    !(await opportunities(db, b)).some(
      (o) =>
        o.id === input.source &&
        (o.deal.currency ?? 'GBP') === 'GBP' &&
        !o.archived &&
        !closed(o.deal.stage),
    )
  )
    deny('Select an open opportunity from this business.', 409)
  return { brand: settings.config.business, revision: settings.revision, lines }
}
async function latest(db: PoolClient, b: string, ref: { id: string; version: number }) {
  const r = (
    await db.query<QuoteRow>(
      'SELECT * FROM quote_versions WHERE business=$1 AND id=$2 AND version=$3 AND current_version FOR UPDATE',
      [b, ref.id, ref.version],
    )
  ).rows[0]
  return r ?? deny('Quote changed. Refresh and try again.', 409)
}
async function owner(b: string, body: unknown) {
  const a =
    quoteCommand.safeParse(body).data ??
    deny('Check the quote fields. Use catalogue services only.', 422)
  if (a.op === 'suggest') {
    const { config } = await current(pool, false, b)
    if (!config.sales.drafting || !safeContext(a.brief))
      deny('Drafting unavailable. Review this request manually.', 409)
    const offer = a.source
      ? await transaction(async (db) => (await opportunities(db, b)).find((o) => o.id === a.source))
      : null
    if (
      a.source &&
      (!offer ||
        (offer.deal.currency ?? 'GBP') !== 'GBP' ||
        offer.archived ||
        closed(offer.deal.stage))
    )
      deny('Select an open opportunity.', 409)
    if (!a.ai) return localScope(config, a.brief)
    const channel = offer?.channel ?? 'email',
      key = apiKey(b)
    if (!key || !config.consent || config.modes[channel] === 'off')
      deny('Enable business AI and drafting or use catalogue matching.', 403)
    const result = await runTool(b, 'draft', 'Quote scope', () =>
      quoteAgent(config, channel, a.brief, key).catch(() =>
        deny('Suggestion unavailable. Try catalogue matching.', 503),
      ),
    )
    return result.proposal
  }
  return transaction(async (db) => {
    await lock(db, b)
    if (a.op === 'save') {
      const { input, previous } = a
      const valid = await check(db, b, input)
      if (a.catalogue !== valid.revision) deny('Catalogue changed. Refresh before saving.', 409)
      const id = previous?.id ?? randomUUID(),
        version = (previous?.version ?? 0) + 1
      if (previous) {
        const row = await latest(db, b, previous)
        if (row.status === 'Accepted') deny('Accepted versions are final.', 409)
        await db.query(
          "UPDATE quote_versions SET current_version=false,token_hash=NULL,status=CASE WHEN status IN ('Draft','Approved') THEN 'Superseded' ELSE status END WHERE business=$1 AND id=$2 AND current_version",
          [b, id],
        )
      }
      const q: Snapshot = {
        input,
        brand: valid.brand,
        card: await branding(db, b),
        lines: valid.lines,
        selected: [],
        token: '',
        invoice: randomUUID(),
        signed: '',
      }
      await db.query(
        "INSERT INTO quote_versions(business,id,version,status,expires,payload,source_id) VALUES($1,$2,$3,'Draft',$4,$5,$6)",
        [
          b,
          id,
          version,
          new Date(expiresAt(input.expires)),
          seal(q, aad(b, id, version)),
          input.deposit?.mode === 'sandbox' ? null : input.source,
        ],
      )
      await logAction(db, b, 'owner', 'Saved quote v' + version, id)
      return { id }
    }
    const row = await latest(db, b, a)
    if (a.op === 'withdraw') {
      if (!['Approved', 'Draft'].includes(row.status)) deny('This decision is final.', 409)
      await db.query(
        "UPDATE quote_versions SET status='Withdrawn',token_hash=NULL WHERE business=$1 AND id=$2 AND current_version",
        [b, row.id],
      )
    } else {
      if (status(row) !== 'Draft') deny('This draft cannot be approved.', 409)
      const q = snapshot(row),
        fresh = await check(db, b, q.input)
      if (
        a.maximum !== maximum(q.lines) ||
        JSON.stringify(q.lines) !== JSON.stringify(fresh.lines) ||
        q.brand !== fresh.brand ||
        JSON.stringify(q.card) !== JSON.stringify(await branding(db, b))
      )
        deny('Prices or branding changed. Save a revised quote first.', 409)
      if (q.input.deposit?.mode === 'live' && !a.confirmLive) deny('Confirm the live deposit.', 409)
      if (
        q.input.source &&
        q.input.deposit?.mode !== 'sandbox' &&
        (
          await db.query(
            "SELECT 1 FROM quote_versions WHERE business=$1 AND source_id=$2 AND status IN ('Approved','Accepted') AND current_version",
            [b, q.input.source],
          )
        ).rowCount
      )
        deny('This opportunity already has a current offer. Withdraw or revise it first.', 409)
      q.token = randomBytes(32).toString('hex')
      await db.query(
        "UPDATE quote_versions SET status='Approved',approved=now(),token_hash=$3,payload=$4 WHERE business=$1 AND id=$2 AND current_version",
        [b, row.id, fingerprint('quote:' + q.token), seal(q, aad(b, row.id, row.version))],
      )
    }
    await logAction(
      db,
      b,
      'owner',
      a.op === 'withdraw' ? 'Withdrew quote' : 'Approved quote v' + row.version,
      row.id,
    )
    return { id: row.id }
  })
}
// Accepted live offers update one existing purchase or group the original enquiry.
// Sandbox offers have their own reporting cohort and never change the sales pipeline.
async function book(db: PoolClient, b: string, q: Snapshot, amount: number) {
  if (q.input.deposit?.mode === 'sandbox') return
  const id = q.input.source
  const sale = id ? (await opportunities(db, b)).find((s) => s.id === id) : null
  if (id && (!sale || sale.archived || closed(sale.deal.stage)))
    deny('This opportunity changed. Please contact the business.', 409)
  const label = (await sharedSettings(b, db)).pipeline.labels.won
  if (sale?.managed) {
    const row = (
      await db.query('SELECT payload FROM purchases WHERE business=$1 AND id=$2 FOR UPDATE', [
        b,
        id,
      ])
    ).rows[0]
    const key = 'purchase:' + b + ':' + id
    await db.query(
      'UPDATE purchases SET payload=$3,revision=revision+1 WHERE business=$1 AND id=$2',
      [
        b,
        id,
        seal(
          {
            ...open(row.payload, key),
            stage: 'won',
            value: amount / 100,
            label,
            reason: '',
            remind: null,
          },
          key,
        ),
      ],
    )
    q.purchase = sale.id
  } else {
    const purchase = randomUUID()
    let person: string | null = null
    if (!id) {
      await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:people'),hashtext($1))", [b])
      const matches = (await customerList(db, b)).filter(
        (p) => p.email.toLowerCase() === q.input.email && p.name === q.input.recipient,
      )
      if (matches.length === 1) person = matches[0]!.id
      else {
        person = randomUUID()
        await db.query('INSERT INTO people(business,id,profile) VALUES($1,$2,$3)', [
          b,
          person,
          seal(
            { name: q.input.recipient, email: q.input.email, company: '' },
            'person:' + b + ':' + person,
          ),
        ])
      }
    }
    await db.query('INSERT INTO purchases(business,id,person,payload) VALUES($1,$2,$3,$4)', [
      b,
      purchase,
      person,
      seal(
        {
          title: q.input.title,
          person,
          stage: 'won',
          reason: '',
          value: amount / 100,
          remind: null,
          fields: [],
          label,
        },
        'purchase:' + b + ':' + purchase,
      ),
    ])
    if (id)
      await db.query('INSERT INTO purchase_messages(business,purchase,message) VALUES($1,$2,$3)', [
        b,
        purchase,
        id,
      ])
    q.purchase = purchase
  }
}
async function customer(body: unknown) {
  const a =
    clientCommand.safeParse(body).data ?? deny('Check the decision and selected options.', 422)
  const hash = fingerprint('quote:' + a.token)
  const invalid = () =>
    deny('This link is unavailable or has expired. Ask the business for the latest quote.', 410)
  const result = await transaction(async (db) => {
    const b =
      (await db.query('SELECT business FROM quote_versions WHERE token_hash=$1', [hash])).rows[0]
        ?.business ?? invalid()
    await lock(db, b)
    const row =
      (
        await db.query<QuoteRow>(
          'SELECT * FROM quote_versions WHERE token_hash=$1 AND current_version AND expires>clock_timestamp() FOR UPDATE',
          [hash],
        )
      ).rows[0] ?? invalid()
    const q = snapshot(row)
    let issue = false
    if (a.op !== 'view' && row.status === 'Approved') {
      q.signed = a.name
      if (a.op === 'accept') {
        let amount: number
        try {
          amount = total(q.lines, a.extras)
        } catch {
          return deny('Invalid extras.', 422)
        }
        if (amount !== a.total) deny('The total changed. Review before accepting.', 409)
        q.selected = a.extras
        await book(db, b, q, amount)
        if (q.input.deposit?.mode !== 'sandbox') await addJob(db, b, row.id, q.input.title)
        const d = q.input.deposit
        if (d) {
          await reserveDeposit(
            db,
            b,
            d.mode,
            d.client,
            q.input.email,
            row.id,
            q.invoice,
            q.input.title,
            amount,
            d.amount,
          )
          issue = true
        }
        row.status = 'Accepted'
      } else row.status = 'Declined'
      const saved = await db.query(
        'UPDATE quote_versions SET status=$2,decided=clock_timestamp(),payload=$3 WHERE token_hash=$1 AND expires>clock_timestamp()',
        [hash, row.status, seal(q, aad(b, row.id, row.version))],
      )
      if (!saved.rowCount) invalid()
      await logAction(db, b, 'client', row.status + ' quote v' + row.version, row.id)
    }
    return { row, q, issue }
  })
  const { row, q, issue } = result,
    d = q.input.deposit
  let link = ''
  if (d && row.status === 'Accepted') {
    if (issue) await issueDeposit(row.business, d.mode, q.invoice)
    const board = await transaction((db) => dailyBilling(db, row.business, d.mode))
    const bill = board.bills.find((i) => i.id === q.invoice)
    if (bill?.status === 'open' && !bill.error && board.connected) link = bill.link
  }
  return visible(row, q, link)
}
export function quoteRoutes(app: FastifyInstance) {
  app.get(quotesPath, (req) => transaction((db) => workspace(db, businessOf(req))))
  app.post(quotesPath, (req) => owner(businessOf(req), req.body))
  app.post(responsePath, { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, (req) =>
    customer(req.body),
  )
}
