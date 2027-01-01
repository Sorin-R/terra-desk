import { grouped, purchases, sharedSettings, customerList } from './purchases.ts'
import { runTool } from './agent-policy.ts'
import { businessOf } from './business.ts'
import { businessFor } from '../../packages/database/accounts.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { seal, open, fingerprint } from '../../packages/database/shadow.ts'
import { senderFor } from '../../packages/database/inbox-filter.ts'
import {
  deal,
  version,
  draftRequest,
  reminderDate,
  closed,
  type Version,
  type Opportunity,
  type Deal,
  type SalesData,
} from '../../packages/contracts/sales.ts'
import type { AgentConfig, Feedback, Result } from '../../packages/contracts/agent.ts'
import { socialRecipient, type ShadowContent } from '../../packages/contracts/shadow.ts'
import { messageText } from '../../packages/workflows/agent.ts'
import { buildQuote, generate, safeContext } from '../../packages/workflows/sales.ts'
import { current, apiKey } from './agent.ts'

function fail(message: string, statusCode = 400): never {
  throw Object.assign(Error(message), { statusCode, review: true })
}
const identify = (params: unknown) =>
  z.object({ id: z.uuid() }).safeParse(params).data?.id ?? fail('Invalid message.')
type Settings = { config: AgentConfig; revision: number }
type RecordRow = {
  business: string
  account: string
  label: string
  id: string
  payload: Buffer
  channel: Opportunity['channel']
  chat: boolean
  archived: boolean
  eligible: boolean
  received: Date
  result: Buffer
  feedback: Buffer | null
  version: number
  revision: number | null
  state: Buffer | null
  replied: Date | null
  estimate: Buffer | null
}
const rowsSQL = `SELECT e.account,b.business,b.label,e.id,e.received,e.payload,e.archived,e.eligible,e.chat_result IS NOT NULL AS chat,a.channel,a.result,a.feedback,a.version,d.payload state,d.revision,
 coalesce((SELECT min(finished) FROM inbox_delivery WHERE enquiry=e.id AND state='accepted'),
 (SELECT min(recorded) FROM shadow_reviews WHERE enquiry=e.id AND action='manual')) replied,
 (SELECT estimate FROM sales_requests WHERE enquiry=e.id AND estimate IS NOT NULL ORDER BY generated DESC LIMIT 1) estimate
 FROM shadow_enquiries e JOIN agent_tasks a USING(id) LEFT JOIN sales_deals d USING(id) JOIN desk_accounts b ON b.id=e.account
 WHERE a.category IN ('lead','product') AND a.result IS NOT NULL`
function customer(id: string, c: ShadowContent, account: string) {
  const prefix = account === 'email' ? '' : account + ':'
  if (c.social)
    return fingerprint(
      JSON.stringify([
        'sales',
        c.social.channel,
        c.social.account,
        c.social.whatsapp?.business,
        socialRecipient(c.social),
      ]),
    )
  const email = (c.quoteForm ? c.customer?.email : c.source.email)?.trim().toLowerCase()
  return fingerprint(
    email && z.email().safeParse(email).success
      ? prefix + 'sales:email:' + email
      : 'sales:single:' + id,
  )
}
function unpack(r: RecordRow, settings: Settings) {
  const content: ShadowContent = open(r.payload, r.id)
  const result: Result = open(r.result, 'agent:' + r.id)
  const review: Feedback | null = r.feedback ? open(r.feedback, 'feedback:' + r.id) : null
  const product = settings.config.products.find(
    (p) => p.enabled && p.id === (review?.product ?? result.product),
  )
  const received = r.received.toISOString(),
    lastReply = r.replied?.toISOString() ?? null
  const days = settings.config.sales.days
  const state: Deal = r.state
    ? open(r.state, 'sale:' + r.id)
    : {
        stage:
          review?.outcome === 'won' || review?.outcome === 'lost'
            ? review.outcome
            : lastReply
              ? 'contacted'
              : 'new',
        value: review?.value ?? null,
        note: '',
        remind: days ? reminderDate(lastReply ?? received, days) : null,
      }
  if (closed(state.stage)) state.remind = null
  const address = senderFor(content).address
  const name =
    (content.quoteForm ? content.customer?.name : content.source.name) ||
    address ||
    'Unknown customer'
  const lastQuote: { body: string; total: number | null } | null = r.estimate
    ? open(r.estimate, 'estimate:' + r.id)
    : null
  const item: Opportunity = {
    id: r.id,
    revision: r.revision ?? 0,
    assessment: r.version,
    settings: settings.revision,
    business: r.business,
    account: r.account,
    accountLabel: r.label,
    days,
    customer: customer(r.id, content, r.account),
    name,
    address,
    company: content.customer?.company || content.source.company || '',
    channel: r.channel,
    source: r.chat ? 'chat' : r.channel,
    product: product?.name ?? '',
    price: product?.price ?? '',
    subject: content.source.subject,
    received,
    score: result.score,
    archived: r.archived,
    eligible: r.eligible,
    deal: state,
    lastReply,
    quote: lastQuote?.body ?? null,
    quoteTotal: lastQuote?.total ?? null,
  }
  return { item, content, product }
}
function check(s: Version, v: Version) {
  if (v.revision !== s.revision || v.assessment !== s.assessment || v.settings !== s.settings)
    fail('This opportunity changed. Refresh before trying again.', 409)
}
async function read(id: string, db?: PoolClient) {
  const settings = await current(db ?? pool, !!db, await businessFor(id, db ?? pool))
  const {
    rows: [row],
  } = await (db ?? pool).query<RecordRow>(
    rowsSQL + ' AND e.id=$1' + (db ? ' FOR UPDATE OF a' : ''),
    [id],
  )
  if (!row) fail('This message is no longer a sales enquiry.', 404)
  return { ...unpack(row, settings), settings }
}
// Build a local, non-reversible index only when memory is requested.
async function previous(item: Opportunity, config: AgentConfig) {
  let cursor = '00000000-0000-0000-0000-000000000000'
  for (;;) {
    const { rows } = await pool.query(
      'SELECT e.id,e.account,e.payload FROM shadow_enquiries e LEFT JOIN sales_contacts c USING(id) WHERE c.id IS NULL AND e.id>$1 ORDER BY e.id LIMIT 100',
      [cursor],
    )
    if (!rows.length) break
    const keys = rows.map((r) => customer(r.id, open(r.payload, r.id), r.account))
    await pool.query(
      'INSERT INTO sales_contacts SELECT i.id,i.key FROM unnest($1::uuid[],$2::text[]) i(id,key) JOIN shadow_enquiries e USING(id) ON CONFLICT DO NOTHING',
      [rows.map((r) => r.id), keys],
    )
    cursor = rows.at(-1).id
    if (rows.length < 100) break
  }
  const { rows } = await pool.query(
    `SELECT e.id,e.payload,r.id reply_id,r.payload answer FROM shadow_enquiries e
 JOIN sales_contacts c USING(id) LEFT JOIN agent_tasks a USING(id)
 LEFT JOIN LATERAL (SELECT s.id,s.payload FROM shadow_reviews s WHERE s.enquiry=e.id AND
 (s.action='manual' OR EXISTS (SELECT FROM inbox_delivery d WHERE d.enquiry=e.id AND d.state='accepted' AND s.recorded<=d.finished))
 ORDER BY s.recorded DESC LIMIT 1) r ON true
 WHERE c.customer=$1 AND e.account=$4 AND e.id<>$2 AND e.received<(SELECT received FROM shadow_enquiries WHERE id=$2)
 AND coalesce(e.channel,'email')=ANY($3::text[]) AND coalesce(a.category,'') NOT IN ('spam','promotion','review')
 ORDER BY e.received DESC LIMIT 4`,
    [
      item.customer,
      item.id,
      Object.keys(config.modes).filter((c) => config.modes[c as Opportunity['channel']] !== 'off'),
      item.account,
    ],
  )
  return rows.reverse().map((r) => ({
    incoming: messageText(open(r.payload, r.id)),
    reply: r.answer ? open(r.answer, r.reply_id).body : '',
  }))
}
export async function messageOpportunities(
  db: Pick<typeof pool, 'query'>,
  business: string,
  settings: Settings,
) {
  const { rows } = await db.query<RecordRow>(
    rowsSQL + ' AND b.business=$1 ORDER BY e.received DESC',
    [business],
  )
  return rows.map((r) => unpack(r, settings).item)
}
export function salesRoutes(app: FastifyInstance) {
  const path = '/v1/agent/sales'
  app.get(path, async (req): Promise<SalesData> => {
    const business = businessOf(req)
    const settings = await current(pool, false, business)
    const opportunities = await messageOpportunities(pool, business, settings)
    const {
      rows: [usage],
    } = await pool.query(
      'SELECT count(*)::int requests,coalesce(sum(tokens),0)::int tokens,coalesce(sum(cost),0)::float8 cost FROM sales_requests WHERE enquiry IN (SELECT e.id FROM shadow_enquiries e JOIN desk_accounts b ON b.id=e.account WHERE b.business=$1)',
      [business],
    )
    return {
      ...usage,
      today: reminderDate(new Date().toISOString(), 0),
      options: settings.config.sales,
      labels: (await sharedSettings(business)).pipeline.labels,
      deals: grouped(
        await purchases(business),
        opportunities,
        await customerList(pool, business),
        business,
      ),
    }
  })
  app.get(path + '/:id', async (req) => {
    const { item, settings } = await read(identify(req.params))
    return {
      item,
      options: settings.config.sales,
      enabled:
        settings.config.consent &&
        settings.config.modes[item.channel] !== 'off' &&
        !!apiKey(item.business),
    }
  })
  app.post(path + '/:id', async (req) => {
    const id = identify(req.params)
    const input =
      version.extend({ deal }).safeParse(req.body).data ??
      fail('Check the deal details, follow-up date and value.')
    return transaction(async (db) => {
      if (
        (
          await db.query('SELECT FROM purchase_messages WHERE message=$1 AND business=$2', [
            id,
            businessOf(req),
          ])
        ).rowCount
      )
        fail('Edit the linked opportunity in Sales.', 409)
      const { item } = await read(id, db)
      check(item, input)
      if ((input.deal.currency ?? 'GBP') !== (item.deal.currency ?? 'GBP'))
        fail('The currency is fixed for this deal.', 409)
      if (closed(input.deal.stage)) input.deal.remind = null
      const { rowCount } = await db.query(
        `INSERT INTO sales_deals(id,payload) VALUES($1,$2) ON CONFLICT(id)
 DO UPDATE SET payload=$2,revision=sales_deals.revision+1,updated=now() WHERE sales_deals.revision=$3`,
        [id, seal(input.deal, 'sale:' + id), input.revision],
      )
      if (!rowCount) fail('Refresh before changing this deal.', 409)
      const {
        rows: [row],
      } = await db.query('SELECT feedback FROM agent_tasks WHERE id=$1', [id])
      if (row.feedback) {
        const feedback: Feedback = open(row.feedback, 'feedback:' + id)
        feedback.value = input.deal.value
        feedback.outcome =
          input.deal.stage === 'won' || input.deal.stage === 'lost' ? input.deal.stage : 'open'
        await db.query('UPDATE agent_tasks SET version=version+1,feedback=$2 WHERE id=$1', [
          id,
          seal(feedback, 'feedback:' + id),
        ])
      } else await db.query('UPDATE agent_tasks SET version=version+1 WHERE id=$1', [id])
      return { ok: true }
    })
  })
  app.post(
    path + '/:id/draft',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const id = identify(req.params)
      const input =
        draftRequest.safeParse(req.body).data ?? fail('Check the draft request and price.')
      const { item, content, product, settings } = await read(id)
      check(item, input)
      const cfg = settings.config,
        key = apiKey(item.business)
      if (!cfg.consent || cfg.modes[item.channel] === 'off' || !cfg.sales.drafting || !key)
        fail('Enable OpenAI and drafting for this channel first.', 403)
      if (item.archived || closed(item.deal.stage) || !safeContext(messageText(content)))
        fail('This enquiry needs manual handling.', 409)
      try {
        buildQuote(input, cfg, product)
      } catch (e) {
        fail((e as Error).message)
      }
      const history = input.memory && cfg.sales.memory ? await previous(item, cfg) : []
      const output = await runTool(item.business, 'draft', id, () =>
        generate(cfg, item.channel, content, product, input, history, key).catch(() =>
          fail('No usable draft returned. Check OpenAI or prepare the reply manually.', 503),
        ),
      )
      await transaction(async (db) => {
        const fresh = await read(id, db)
        check(fresh.item, input)
        if (fresh.item.archived || fresh.item.lastReply !== item.lastReply)
          fail('The message changed. Reload before drafting.', 409)
        await db.query(
          'INSERT INTO sales_requests(id,enquiry,kind,tokens,cost,context_count,estimate) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [
            randomUUID(),
            id,
            input.kind,
            output.tokens,
            output.cost,
            output.context,
            output.total !== null ? seal(output, 'estimate:' + id) : null,
          ],
        )
      })
      return output
    },
  )
}
