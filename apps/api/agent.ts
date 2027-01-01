import { purchases } from './purchases.ts'
import { runTool } from './agent-policy.ts'
import { businessOf, connectionRoot, reserveBusinessName } from './business.ts'
import { businessFor } from '../../packages/database/accounts.ts'
import type { Deal } from '../../packages/contracts/sales.ts'
import { readSettings } from '../../packages/workflows/connection-env.ts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool, log, transaction } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import {
  config,
  channels,
  categoryKeys,
  feedback,
  isSale,
  type Assessment,
  type AgentStats,
  type Example,
  type AgentConfig,
} from '../../packages/contracts/agent.ts'
import type { MessageChannel } from '../../packages/contracts/shadow.ts'
import { initial } from '../../packages/contracts/library.ts'
import { analyse, messageText, model, mask } from '../../packages/workflows/agent.ts'
import { isUpwork, opportunityText } from '../../packages/workflows/upwork.ts'
import { chatLead } from '../../packages/workflows/quote-mail.ts'
export function apiKey(business: string) {
  return readSettings(connectionRoot('/connections', business) + '/openai').OPENAI_API_KEY ?? ''
}

function fail(message: string, statusCode = 400): never {
  throw Object.assign(Error(message), { statusCode, review: true })
}
const sources = `(SELECT id,coalesce(channel,'email') channel,payload,received,account,chat_result IS NOT NULL AS chat FROM shadow_enquiries UNION ALL
 SELECT id,channel,payload,received,account,false FROM filter_pending WHERE expires>now())`
const messageId = (params: unknown) =>
  z.object({ id: z.uuid() }).safeParse(params).data?.id ?? fail('Invalid message.')
export async function current(
  db: Pick<typeof pool, 'query'> = pool,
  lock = false,
  business = 'main',
): Promise<{ revision: number; config: AgentConfig }> {
  if (business !== 'main') {
    const {
      rows: [org],
    } = await db.query('SELECT * FROM businesses WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [
      business,
    ])
    if (!org) fail('Unknown business.', 404)
    return {
      revision: org.revision,
      config: config.parse(open(org.payload, 'agent-settings:' + business)),
    }
  }
  const {
    rows: [{ revision, payload, consent }],
  } = await db.query(
    'SELECT revision,payload,consent FROM agent_config' + (lock ? ' FOR UPDATE' : ''),
  )
  return {
    revision,
    config: { ...(payload ? config.parse(open(payload, 'agent-settings')) : initial), consent },
  }
}
type Row = Omit<Assessment, 'result' | 'feedback'> & {
  result: Buffer | null
  feedback: Buffer | null
  channel: MessageChannel
}
function decode({
  id,
  version,
  mode,
  revision,
  sorted,
  issue,
  finished,
  result,
  feedback,
}: Row): Assessment {
  return {
    id,
    version,
    mode,
    revision,
    sorted,
    issue,
    finished,
    result: result ? open(result, 'agent:' + id) : null,
    feedback: feedback ? open(feedback, 'feedback:' + id) : null,
  }
}
async function examples(business: string, channel: MessageChannel, settings: AgentConfig) {
  const { rows } = await pool.query<Row>(
    `SELECT a.* FROM agent_tasks a JOIN ${sources} s USING(id) WHERE a.channel=$1 AND s.account IN (SELECT id FROM desk_accounts WHERE business=$2) AND a.feedback IS NOT NULL ORDER BY updated DESC LIMIT 40`,
    [channel, business],
  )
  const items: Example[] = []
  for (const row of rows) {
    const { result, feedback: f } = decode(row)
    if (
      !f?.reuse ||
      !result?.evidence ||
      (f.product && !settings.products.some((p) => p.enabled && p.id === f.product))
    )
      continue
    items.push({
      excerpt: result.evidence,
      category: f.category,
      product: f.product,
      note: mask(f.note),
    })
    if (items.length === 3) break
  }
  return items
}
async function processNext() {
  const {
    rows: [job],
  } =
    await pool.query(`WITH next AS (SELECT id FROM agent_tasks WHERE finished IS NULL AND available<=now() ORDER BY queued,id LIMIT 1 FOR UPDATE SKIP LOCKED)
 UPDATE agent_tasks a SET lease=gen_random_uuid(),attempt=attempt+1,available=now()+interval '3 minutes'
 FROM next WHERE a.id=next.id RETURNING a.id,a.lease,a.channel,a.mode`)
  if (!job) return false
  const { id, lease, channel, mode } = job as {
    id: string
    lease: string
    channel: MessageChannel
    mode: string
  }
  try {
    const {
      rows: [row],
    } = await pool.query('SELECT payload,chat,account FROM ' + sources + ' s WHERE id=$1', [id])
    const business = row ? await businessFor(id) : 'main'
    const settings = await current(pool, false, business)
    const enabled = settings.config.consent && settings.config.modes[channel] !== 'off'
    if (row?.chat && (!enabled || !apiKey(business))) {
      await pool.query(
        'UPDATE agent_tasks SET finished=now(),lease=NULL WHERE id=$1 AND lease=$2',
        [id, lease],
      )
      return true
    }
    if (!row || !enabled) {
      await pool.query('DELETE FROM agent_tasks WHERE id=$1 AND lease=$2', [id, lease])
      return true
    }
    const key = apiKey(business)
    if (!key) {
      await pool.query(
        "UPDATE agent_tasks SET lease=NULL,attempt=attempt-1,available=now()+interval '30 seconds' WHERE id=$1 AND lease=$2",
        [id, lease],
      )
      return true
    }
    const mail: import('../../packages/contracts/shadow.ts').ShadowContent = open(row.payload, id)
    const upwork = channel === 'email' && isUpwork(row.account, mail.source.email)
    const examplesForMessage = await examples(business, channel, settings.config)
    const assessed = await runTool(business, 'classify', id, () =>
      analyse(
        settings.config,
        channel,
        upwork ? opportunityText(mail.source) : messageText(mail),
        examplesForMessage,
        key,
        upwork,
      ),
    )
    const result = row.chat ? chatLead(assessed) : assessed
    const sorted =
      mode === 'automatic' &&
      settings.config.modes[channel] === 'automatic' &&
      result.confidence === 'high' &&
      result.category !== 'review'
    await pool.query(
      `UPDATE agent_tasks SET result=$3,category=$4,revision=$5,finished=now(),issue=NULL,sorted=$6,lease=NULL,version=version+1
 WHERE id=$1 AND lease=$2 AND (($7='main' AND EXISTS (SELECT FROM agent_config WHERE revision=$5)) OR ($7<>'main' AND EXISTS (SELECT FROM businesses WHERE id=$7 AND revision=$5)))`,
      [
        id,
        lease,
        seal(result, 'agent:' + id),
        result.category,
        settings.revision,
        sorted,
        business,
      ],
    )
  } catch (error) {
    if (error instanceof Error && 'review' in error) {
      await pool.query(
        "UPDATE agent_tasks SET lease=NULL,finished=now(),issue=$3,category=coalesce(category,'review'),version=version+1 WHERE id=$1 AND lease=$2",
        [id, lease, error.message],
      )
      return true
    }
    await pool.query(
      `UPDATE agent_tasks SET lease=NULL,available=now()+interval '30 seconds',finished=CASE WHEN attempt>=2 THEN now() END,
 issue=CASE WHEN attempt>=2 THEN 'Analysis unavailable. Check the model in Skills and retry.' ELSE 'Analysis delayed. Retrying shortly.' END,
 category=CASE WHEN result IS NOT NULL THEN category WHEN attempt>=2 THEN 'review' END,version=version+1 WHERE id=$1 AND lease=$2`,
      [id, lease],
    )
  }
  return true
}
export function startAgent() {
  async function tick() {
    let busy = false
    try {
      busy = await processNext()
    } catch {
      log.error('agent.queue_failed')
    }
    setTimeout(tick, busy ? 300 : 4000).unref()
  }
  void tick()
}

async function stats(business: string): Promise<AgentStats> {
  const byProduct = new Map<string, number>()
  const summary: AgentStats = {
    total: 0,
    scoreTotal: 0,
    queued: 0,
    failed: 0,
    reviewed: 0,
    agree: 0,
    sales: 0,
    won: 0,
    lost: 0,
    value: 0,
    wonValue: 0,
    responded: 0,
    minutes: null,
    cost: 0,
    unknownCost: 0,
    tokens: 0,
    products: [],
    channels: Object.fromEntries(
      channels.map((c) => [c, { total: 0, sales: 0 }]),
    ) as AgentStats['channels'],
    categories: Object.fromEntries(categoryKeys.map((c) => [c, 0])) as AgentStats['categories'],
  }
  const combined = await purchases(business)
  const linked = new Set(combined.flatMap((d) => d.messages))
  const primaryMessages = new Set(
    combined.filter((d) => !d.social?.length).map((d) => d.messages[0]),
  )
  for (const d of combined) {
    if (d.social?.length)
      byProduct.set('Social comment', (byProduct.get('Social comment') ?? 0) + 1)
    else if (!d.messages.length)
      byProduct.set('Manual opportunity', (byProduct.get('Manual opportunity') ?? 0) + 1)
    summary.sales++
    if (d.stage === 'won') {
      summary.won++
      summary.wonValue += d.value ?? 0
    } else if (d.stage === 'lost') summary.lost++
    else summary.value += d.value ?? 0
  }
  const configs = new Map<string, AgentConfig>()
  let elapsed = 0,
    cursor = '00000000-0000-0000-0000-000000000000'
  for (;;) {
    const { rows } = await pool.query<
      Row & { business: string; sale: Buffer | null; minutes: number | null }
    >(
      `SELECT a.*,s.account,(SELECT business FROM desk_accounts WHERE id=s.account) business,d.payload sale,extract(epoch FROM (coalesce((SELECT min(recorded) FROM shadow_reviews WHERE enquiry=a.id AND action='manual'),(SELECT min(finished) FROM inbox_delivery WHERE enquiry=a.id AND state='accepted'))-s.received))/60 minutes
 FROM agent_tasks a JOIN ${sources} s USING(id) LEFT JOIN sales_deals d USING(id) WHERE a.id>$1 AND s.account IN (SELECT id FROM desk_accounts WHERE business=$2) ORDER BY a.id LIMIT 250`,
      [cursor, business],
    )
    for (const row of rows) {
      cursor = row.id
      const { result: r, feedback: f } = decode(row)
      if (!r) {
        if (row.finished) summary.failed++
        else summary.queued++
        continue
      }
      const category = f?.category ?? r.category
      const per = summary.channels[row.channel]
      per.total++
      summary.total++
      summary.categories[category]++
      summary.scoreTotal += r.score
      summary.tokens += r.tokens
      if (r.cost === null) summary.unknownCost++
      else summary.cost += r.cost
      if (row.minutes !== null && Number(row.minutes) >= 0) {
        summary.responded++
        elapsed += Number(row.minutes)
      }
      if (f) {
        summary.reviewed++
        if (f.category === r.category && f.product === r.product) summary.agree++
      }
      if (primaryMessages.has(row.id)) {
        per.sales++
        byProduct.set('Linked opportunity', (byProduct.get('Linked opportunity') ?? 0) + 1)
      }
      if (isSale(category) && !linked.has(row.id)) {
        const deal: Deal | null = row.sale ? open(row.sale, 'sale:' + row.id) : null
        const outcome = deal?.stage ?? f?.outcome
        const value = (deal ? deal.value : f?.value) ?? 0
        if (outcome === 'won') {
          summary.won++
          summary.wonValue += value
        } else if (outcome === 'lost') summary.lost++
        else summary.value += value
        summary.sales++
        per.sales++
        const product = f?.product ?? r.product
        if (!configs.has(row.business))
          configs.set(row.business, (await current(pool, false, row.business)).config)
        const settings = configs.get(row.business)!
        const name =
          settings.products.find((p) => p.id === product)?.name ||
          (product === r.product && r.productName) ||
          'Unassigned'
        byProduct.set(name, (byProduct.get(name) ?? 0) + 1)
      }
    }
    if (rows.length < 250) break
  }
  summary.minutes = summary.responded ? Math.round(elapsed / summary.responded) : null
  summary.products = Array.from(byProduct, ([name, count]) => ({ name, count })).sort(
    (a, b) => b.count - a.count,
  )
  return summary
}
export function agentRoutes(app: FastifyInstance) {
  const path = '/v1/agent',
    message = path + '/messages/:id'
  app.get(path + '/settings', async (req) => ({
    ...(await current(pool, false, businessOf(req))),
    model,
    provider: 'OpenAI',
    ready: !!apiKey(businessOf(req)),
  }))
  app.post(path + '/settings', async (req) => {
    const input =
      z.strictObject({ revision: z.int().nonnegative(), config }).safeParse(req.body).data ??
      fail('Check your skills, catalogue and channels.')
    return transaction(async (db) => {
      const business = businessOf(req)
      const old = await current(db, true, business)
      if (old.revision !== input.revision)
        fail('Settings changed in another window. Reload before editing.', 409)
      if (old.config.business !== input.config.business) {
        await reserveBusinessName(db, business, input.config.business)
        await db.query('UPDATE businesses SET name=$2 WHERE id=$1', [
          business,
          input.config.business,
        ])
      }
      if (business !== 'main') {
        await db.query(
          'UPDATE businesses SET payload=$2,modes=$3,revision=revision+1,consent=$4,enabled_since=CASE WHEN NOT consent THEN now() ELSE enabled_since END WHERE id=$1',
          [
            business,
            seal(input.config, 'agent-settings:' + business),
            input.config.modes,
            input.config.consent,
          ],
        )
      } else
        await db.query('UPDATE agent_config SET payload=$1,revision=revision+1,consent=$2', [
          seal(input.config, 'agent-settings'),
          input.config.consent,
        ])
      for (const channel of channels) {
        const mode = input.config.modes[channel]
        if (business === 'main')
          await db.query(
            "UPDATE agent_modes SET mode=$2,enabled_since=CASE WHEN mode='off' OR $3 THEN now() ELSE enabled_since END WHERE channel=$1",
            [channel, mode, !old.config.consent],
          )
        if (mode === 'off' || !input.config.consent)
          await db.query(
            `DELETE FROM agent_tasks WHERE channel=$1 AND finished IS NULL AND result IS NULL AND id IN (SELECT id FROM ${sources} s WHERE account IN (SELECT id FROM desk_accounts WHERE business=$2))`,
            [channel, business],
          )
      }
      await db.query(
        `UPDATE agent_tasks SET lease=NULL,attempt=0,available=now(),issue=NULL WHERE finished IS NULL AND id IN (SELECT id FROM ${sources} s WHERE account IN (SELECT id FROM desk_accounts WHERE business=$1))`,
        [business],
      )
      return { revision: old.revision + 1 }
    })
  })
  app.get(path + '/stats', async (req) => stats(businessOf(req)))
  app.post(
    path + '/test',
    { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } },
    async (req) => {
      const {
        text,
        channel,
        config: settings,
      } = z
        .strictObject({
          text: z.string().trim().min(1).max(3800),
          channel: z.enum(channels),
          config,
        })
        .safeParse(req.body).data ?? fail('Check your sample and instructions.')
      if (!apiKey(businessOf(req))) fail('Save a key in Settings → OpenAI first.')
      try {
        return await runTool(businessOf(req), 'sample', 'Skills test', () =>
          analyse(settings, channel, text, [], apiKey(businessOf(req))),
        )
      } catch (e) {
        if (e instanceof Error && 'review' in e) throw e
        fail('No assessment returned. Check model availability or shorten the sample.', 503)
      }
    },
  )
  app.get(message, async (req) => {
    const id = messageId(req.params)
    const {
      rows: [row],
    } = await pool.query<Row & { sale: Buffer | null }>(
      'SELECT a.*,d.payload sale FROM agent_tasks a JOIN ' +
        sources +
        ' s USING(id) LEFT JOIN sales_deals d USING(id) WHERE a.id=$1',
      [id],
    )
    if (!row) return null
    const result = { ...decode(row), business: await businessFor(id) }
    if (row.sale) {
      const deal: Deal = open(row.sale, 'sale:' + id)
      result.sale = {
        value: deal.value,
        outcome: deal.stage === 'won' || deal.stage === 'lost' ? deal.stage : 'open',
      }
    }
    return result
  })
  app.post(message + '/analyse', async (req) => {
    const id = messageId(req.params)
    const { rowCount } = await pool.query(
      `INSERT INTO agent_tasks (id,channel,mode)
 SELECT s.id,s.channel,'shadow' FROM ${sources} s JOIN agent_modes m USING(channel) JOIN desk_accounts d ON d.id=s.account JOIN businesses b ON b.id=d.business WHERE s.id=$1 AND CASE WHEN b.id='main' THEN m.mode<>'off' AND (SELECT consent FROM agent_config) ELSE b.consent AND b.modes->>s.channel<>'off' END
 ON CONFLICT (id) DO UPDATE SET mode='shadow',issue=NULL,
 category=CASE WHEN EXISTS (SELECT 1 FROM shadow_enquiries e WHERE e.id=EXCLUDED.id AND e.chat_result IS NOT NULL) THEN 'lead' END,
 result=(SELECT chat_result FROM shadow_enquiries e WHERE e.id=EXCLUDED.id),
 attempt=0,finished=NULL,sorted=false,available=now(),version=agent_tasks.version+1
 WHERE agent_tasks.feedback IS NULL AND agent_tasks.finished IS NOT NULL`,
      [id],
    )
    if (!rowCount)
      fail('Check channel mode. Only retained, unreviewed messages can be queued once.', 409)
    return { ok: true }
  })
  app.post(message + '/feedback', async (req) => {
    const id = messageId(req.params)
    const { version, decision } =
      z.strictObject({ version: z.int(), decision: feedback }).safeParse(req.body).data ??
      fail('Check the review and deal value.')
    return transaction(async (db) => {
      const settings = await current(db, true, await businessFor(id, db))
      const {
        rows: [row],
      } = await db.query<Row>(
        'SELECT a.* FROM agent_tasks a JOIN ' +
          sources +
          ' s USING(id) WHERE a.id=$1 AND a.version=$2 AND a.result IS NOT NULL FOR UPDATE OF a',
        [id, version],
      )
      if (!row) fail('This message changed. Refresh and review again.', 409)
      const prior = decode(row)
      if (
        decision.product &&
        !settings.config.products.some((p) => p.id === decision.product) &&
        decision.product !== (prior.feedback ?? prior.result)?.product
      )
        fail('Select a current product.')
      const {
        rows: [existing],
      } = await db.query('SELECT payload FROM sales_deals WHERE id=$1 FOR UPDATE', [id])
      if (existing && isSale(decision.category)) {
        const deal: Deal = open(existing.payload, 'sale:' + id)
        deal.value = decision.value
        if (decision.outcome !== 'open') {
          deal.stage = decision.outcome
          deal.remind = null
        } else if (deal.stage === 'won' || deal.stage === 'lost') deal.stage = 'contacted'
        await db.query(
          'UPDATE sales_deals SET payload=$2,revision=revision+1,updated=now() WHERE id=$1',
          [id, seal(deal, 'sale:' + id)],
        )
      }
      await db.query(
        'UPDATE agent_tasks SET feedback=$2,category=$3,updated=now(),version=version+1,sorted=false,lease=NULL,finished=coalesce(finished,now()) WHERE id=$1',
        [id, seal(decision, 'feedback:' + id), decision.category],
      )
      return { ok: true }
    })
  })
}
