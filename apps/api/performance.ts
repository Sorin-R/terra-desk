import type { FastifyInstance } from 'fastify'
import { transaction } from '../../packages/database/runtime.ts'
import { open } from '../../packages/database/shadow.ts'
import type { ShadowContent } from '../../packages/contracts/shadow.ts'
import {
  period,
  range,
  sourceOf,
  cashRows,
  type Performance,
} from '../../packages/contracts/performance.ts'
import { reportPath, total } from '../../packages/contracts/quotes.ts'
import { businessOf } from './business.ts'
import { deny } from './audit.ts'
import { dailyBilling } from './billing.ts'
import { opportunities, snapshot, type QuoteRow } from './quotes.ts'

export function performanceRoutes(app: FastifyInstance) {
  app.get(reportPath, async (req) => {
    const p = period.safeParse(req.query).data ?? deny('Choose a valid UK date range.', 422)
    const include = range(p),
      business = businessOf(req)
    return transaction(async (db) => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
      const board = await dailyBilling(db, business, p.mode)
      const report: Performance = {
        leads: [],
        replies: [],
        decisions: [],
        sales: [],
        ...cashRows(board.bills, include),
      }
      const booked = new Set<string>()
      const deals = await opportunities(db, business)
      const byID = new Map(deals.map((d) => [d.id, d]))
      const quotes = await db.query<QuoteRow>(
        'SELECT * FROM quote_versions WHERE business=$1 AND decided IS NOT NULL',
        [business],
      )
      for (const r of quotes.rows) {
        const q = snapshot(r)
        if ((q.input.deposit?.mode ?? 'live') !== p.mode) continue
        const at = r.decided!.getTime()
        if (q.purchase) booked.add(q.purchase)
        if (!include(at)) continue
        const amount = total(q.lines, q.selected)
        const entry = {
          at,
          name: q.input.title,
          detail: r.status,
          value: r.status === 'Accepted' ? amount : null,
          ref: 'Q-' + r.id.slice(0, 8).toUpperCase() + ' v' + r.version,
        }
        report.decisions.push(entry)
        if (r.status === 'Accepted') {
          const deal = q.purchase ? byID.get(q.purchase) : undefined
          report.sales.push({ ...entry, detail: deal ? sourceOf(deal) : 'Quote' })
        }
      }
      for (const d of deals) {
        const at = Date.parse(d.received)
        if (!include(at)) continue
        const row = {
          at,
          name: d.product || d.subject || d.name,
          detail: sourceOf(d),
          currency: d.deal.currency,
          value: d.deal.value === null ? null : Math.round(d.deal.value * 100),
          ref: d.id.slice(0, 8),
        }
        report.leads.push(row)
        if (p.mode === 'live' && d.deal.stage === 'won' && !booked.has(d.id)) report.sales.push(row)
      }
      const replies = await db.query(
        `SELECT e.id,e.received,e.payload,coalesce(e.channel,'email') channel,
 least((SELECT min(finished) FROM inbox_delivery WHERE enquiry=e.id AND state='accepted'),
 (SELECT min(recorded) FROM shadow_reviews WHERE enquiry=e.id AND action='manual')) responded
 FROM shadow_enquiries e JOIN desk_accounts b ON e.account=b.id
 WHERE b.business=$1 AND e.eligible AND e.received>=($2::date::timestamp AT TIME ZONE 'Europe/London')
 AND e.received<(($3::date+1)::timestamp AT TIME ZONE 'Europe/London')`,
        [business, p.from, p.to],
      )
      for (const r of replies.rows) {
        const mail: ShadowContent = open(r.payload, r.id)
        report.replies.push({
          at: r.received.getTime(),
          name: mail.source.subject || mail.source.name || 'Enquiry',
          detail: r.channel,
          value: r.responded ? Math.max(0, r.responded.getTime() - r.received.getTime()) : null,
          ref: r.id.slice(0, 8),
        })
      }
      for (const rows of [
        report.leads,
        report.sales,
        report.replies,
        report.decisions,
        report.cash,
      ])
        rows.sort((a, b) => b.at - a.at)
      return report
    })
  })
}
