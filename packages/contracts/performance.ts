import { z } from 'zod'
import { modes, type Bill } from './billing.ts'
import { instant } from './today.ts'
import { reminderDate, type Opportunity } from './sales.ts'

export const period = z
  .strictObject({ from: z.iso.date(), to: z.iso.date(), mode: modes })
  .refine((p) => p.from <= p.to && p.from >= '2000-01-01' && p.to < '2099-12-31')
export type Period = z.infer<typeof period>
export function range(p: Period) {
  const start = instant(p.from + 'T00:00')!,
    end = instant(reminderDate(p.to + 'T12:00Z', 1) + 'T00:00')!
  return (ms: number) => ms >= start && ms < end
}
export function sourceOf(d: Opportunity) {
  if (d.social) return d.accountLabel
  if (d.manual) return 'Manual'
  const labels = {
    email: 'Email',
    quote: 'Quote form',
    chat: 'Website chat',
    instagram: 'Instagram',
    whatsapp: 'WhatsApp',
    messenger: 'Messenger',
  }
  return labels[d.source ?? d.channel]
}
export type ReportRow = {
  currency?: import('./region.ts').Currency | undefined
  at: number
  name: string
  detail: string
  value: number | null
  ref: string
}
export type Performance = {
  leads: ReportRow[]
  replies: ReportRow[]
  decisions: ReportRow[]
  sales: ReportRow[]
  cash: ReportRow[]
  incomplete: number
}
export function cashRows(bills: Bill[], include: (ms: number) => boolean) {
  const cash: ReportRow[] = []
  let incomplete = 0
  for (const b of bills) {
    const movements = b.movements ?? []
    const receipts = movements.filter((m) => m.amount > 0)
    const refunds = movements.filter((m) => m.amount < 0)
    const paid = receipts.reduce((n, m) => n + m.amount, 0)
    const refunded = -refunds.reduce((n, m) => n + m.amount, 0)
    const events = [...refunds]
    if (paid === b.paid) events.push(...receipts)
    else if (b.paidAt && b.paid > 0) events.push({ amount: b.paid, at: b.paidAt, reference: b.id })
    if (b.refunded !== refunded || (!b.paidAt && paid !== b.paid) || b.error) incomplete++
    for (const m of events)
      if (include(m.at))
        cash.push({
          at: m.at,
          name: b.number || b.description,
          ...(b.currency ? { currency: b.currency } : {}),
          detail: m.amount < 0 ? 'Refund' : 'Payment',
          value: m.amount,
          ref: m.reference,
        })
  }
  return { cash, incomplete }
}
export const sumRows = (rows: ReportRow[]) => rows.reduce((n, r) => n + (r.value ?? 0), 0)
