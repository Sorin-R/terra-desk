import type { FastifyInstance } from 'fastify'
import { current } from './agent.ts'
import { businessOf } from './business.ts'
import { type Category, type Feedback, type Result } from '../../packages/contracts/agent.ts'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import { upworkQuery, type UpworkItem, type UpworkPage } from '../../packages/contracts/upwork.ts'
import { isUpwork, upworkSource } from '../../packages/workflows/upwork.ts'
import { pool } from '../../packages/database/runtime.ts'
import { open } from '../../packages/database/shadow.ts'

const size = 15
// Filter before decrypting, and only load encrypted content for the visible page.
const list = `WITH mail AS (
  SELECT id,received,false held FROM shadow_enquiries
    WHERE is_upwork AND account='email' AND channel='email'
  UNION ALL
  SELECT id,received,true held FROM filter_pending
    WHERE is_upwork AND account='email' AND channel='email' AND expires>now()
), classified AS (
  SELECT m.*,CASE WHEN a.category IN ('lead','product') THEN 'qualified'
    WHEN a.category='review' OR a.issue IS NOT NULL AND a.finished IS NOT NULL THEN 'review'
    WHEN a.category IS NULL THEN 'pending' ELSE 'other' END AS state
  FROM mail m LEFT JOIN agent_tasks a USING(id)
  WHERE EXISTS (SELECT 1 FROM desk_accounts WHERE id='email' AND business=$1)
)`
type Row = {
  id: string
  received: Date
  held: boolean
  state: UpworkItem['state']
  payload: Buffer
  category: Category | null
  result: Buffer | null
  feedback: Buffer | null
  issue: string | null
}

function present(row: Row): UpworkItem {
  const mail: ShadowContent = open(row.payload, row.id)
  const source = upworkSource(mail.source)
  if (!isUpwork('email', source.email)) throw Error('Mismatched sender')
  const reviewed: Feedback | null = row.feedback ? open(row.feedback, 'feedback:' + row.id) : null
  const result: Result | null = row.result ? open(row.result, 'agent:' + row.id) : null
  const manual = !!reviewed
  return {
    id: row.id,
    received: row.received.toISOString(),
    held: row.held,
    sender: source.email,
    subject: source.subject,
    body: source.details,
    state: row.state,
    category: row.category,
    reviewed: manual,
    reason: manual
      ? reviewed.note || 'Reviewed manually.'
      : (result?.reason ?? (row.issue ? 'Unable to complete qualification. Check Skills.' : '')),
    next: manual ? '' : (result?.next ?? ''),
    evidence: result?.evidence ?? '',
    product: manual && reviewed.product !== result?.product ? '' : (result?.productName ?? ''),
    budget: result?.budget ?? '',
    skills: result?.skills ?? [],
    score: manual ? null : (result?.score ?? null),
  }
}

export function upworkRoutes(app: FastifyInstance) {
  app.get('/v1/agent/upwork', async (req, res): Promise<UpworkPage> => {
    res.header('Cache-Control', 'private, no-store')
    const business = businessOf(req)
    if (business !== 'main')
      throw Object.assign(Error('Unavailable'), { statusCode: 404, review: true })
    const params = upworkQuery.safeParse(req.query)
    if (!params.success)
      throw Object.assign(Error('Invalid view.'), { statusCode: 400, review: true })
    const { view } = params.data
    const { config } = await current(pool, false, business)
    const {
      rows: [counts],
    } = await pool.query<UpworkPage['counts']>(
      list +
        `
      SELECT count(*)::int "all",
        count(*) FILTER (WHERE state='qualified')::int qualified,
        count(*) FILTER (WHERE state='review')::int review,
        count(*) FILTER (WHERE state='pending')::int pending,
        count(*) FILTER (WHERE state='other')::int other FROM classified`,
      [business],
    )
    if (!counts) throw Error('Missing totals')
    const pages = Math.max(1, Math.ceil(counts[view] / size))
    const page = Math.min(pages, params.data.page)
    const { rows } = await pool.query<Row>(
      list +
        `
      SELECT m.*,coalesce(e.payload,p.payload) payload,a.result,a.category,a.feedback,a.issue
      FROM (SELECT * FROM classified WHERE $2='all' OR state=$2 ORDER BY received DESC,id DESC LIMIT $3 OFFSET $4) m
      LEFT JOIN shadow_enquiries e ON NOT m.held AND e.id=m.id
      LEFT JOIN filter_pending p ON m.held AND p.id=m.id
      LEFT JOIN agent_tasks a ON a.id=m.id
      ORDER BY m.received DESC,m.id DESC`,
      [business, view, size, (page - 1) * size],
    )
    return {
      counts,
      page,
      pages,
      enabled: config.consent && config.modes.email !== 'off',
      items: rows.map(present),
    }
  })
}
