import { code, currency, language, byCurrency } from './region.ts'
import { z } from 'zod'

const label = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\p{Cc}]+$/u)
const pence = z.int().min(30).max(99999999)
export const modes = z.enum(['sandbox', 'live'])
export type Mode = z.infer<typeof modes>
export const base = '/v1/agent/billing'
export const clientInput = z.strictObject({
  name: label,
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  existing: z
    .string()
    .regex(/^cus_[A-Za-z0-9]{3,90}$/)
    .optional(),
})
export const projectInput = z.strictObject({
  currency: currency.optional(),
  language: language.optional(),
  client: z.uuid(),
  name: label,
  total: pence,
  source: z.uuid().optional(),
  accepted: z.literal(true),
})
export const invoiceInput = z.strictObject({
  currency: currency.optional(),
  project: z.uuid(),
  description: label,
  type: z.enum(['Deposit', 'Milestone', 'Final', 'Invoice']),
  lines: z
    .array(
      z.strictObject({
        name: label,
        unit: pence,
        quantity: z.int().min(1).max(9999),
        vat: z.enum(['none', '5', '20']),
      }),
    )
    .min(1)
    .max(10)
    .optional(),
  amount: pence,
  days: z.int().min(1).max(90),
})
export const command = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('connect'),
    key: z
      .string()
      .trim()
      .regex(/^rk_(test|live)_[A-Za-z0-9]{16,240}$/),
    confirmLive: z.boolean(),
  }),
  z.strictObject({ op: z.literal('test') }),
  z.strictObject({ op: z.literal('disconnect') }),
  z.strictObject({ op: z.literal('client'), id: z.uuid(), input: clientInput }),
  z.strictObject({ op: z.literal('project'), id: z.uuid(), input: projectInput }),
  z.strictObject({ op: z.literal('invoice'), id: z.uuid(), input: invoiceInput }),
  z.strictObject({ op: z.enum(['sync', 'retry', 'start', 'complete']), id: z.uuid() }),
  z.strictObject({
    op: z.enum(['send', 'void', 'refund']),
    id: z.uuid(),
    confirm: z.string().min(1).max(254),
    amount: pence,
    request: z.uuid(),
  }),
])
export type Command = z.infer<typeof command>
export type Client = { kind: 'client'; id: string; name: string; email: string; stripe: string }
export type Project = z.infer<typeof projectInput> & {
  kind: 'project'
  id: string
  stage: 'Accepted' | 'Started' | 'Completed'
}
export type Bill = z.infer<typeof invoiceInput> & {
  kind: 'invoice'
  id: string
  language?: import('./region.ts').Language | undefined
  created: number
  stripe: string
  number: string
  link: string
  pdf: string
  status: string
  due: number
  paid: number
  remaining: number
  refunded: number
  sent: number
  issued?: number
  paidAt: number
  movements?: { at: number; amount: number; reference: string }[]
  error: boolean
  charges: string[]
  intentIds: string[]
  failed?: boolean
  disputed?: boolean
  refundPending: boolean
  checked: number
}
export type RecordItem = Client | Project | Bill
export type Board = {
  mode: Mode
  connected: boolean
  account: string
  checked: string | null
  lastEvent: string | null
  clients: Client[]
  projects: Project[]
  bills: Bill[]
}
export const gbp = (n: number) =>
  new Intl.NumberFormat('en-GB', { currency: 'GBP', style: 'currency' }).format(n / 100)
export function parsePounds(v: string) {
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(v.trim())) return 0
  const n = Math.round(Number(v) * 100)
  return pence.safeParse(n).success ? n : 0
}
export function state(b: Bill, now = Date.now()) {
  if (b.status === 'void') return 'Void'
  if (b.refundPending) return 'Refund pending'
  if (b.refunded > 0) return b.refunded >= b.paid ? 'Refunded' : 'Part refunded'
  if (b.status === 'paid') return 'Paid'
  if (b.status === 'uncollectible') return 'Uncollectible'
  if (b.status === 'open') {
    if (b.failed) return 'Payment failed'
    if (b.due && b.due < now) return 'Overdue'
    return b.paid ? 'Part paid' : b.sent ? 'Sent' : 'Open'
  }
  return 'Incomplete'
}
export function totals(bills: Bill[], now = Date.now()) {
  if (byCurrency(bills).length > 1) throw Error('Select a single currency.')
  let paid = 0,
    refunds = 0,
    outstanding = 0,
    overdue = 0
  for (const b of bills) {
    refunds += b.refunded
    paid += b.paid - b.refunded
    if (b.status === 'open') {
      outstanding += b.remaining
      if (b.due && b.due < now) overdue += b.remaining
    }
  }
  return { paid, refunds, outstanding, overdue }
}
export function progress(project: Project, bills: Bill[]) {
  const items = bills.filter((b) => b.project === project.id && b.status !== 'void')
  const unbilled = project.total - items.reduce((sum, b) => sum + b.amount, 0)
  const { paid } = totals(items)
  const deposit = items.find((b) => b.type === 'Deposit')
  const settled =
    paid >= project.total && !items.some((b) => b.refundPending || b.status !== 'paid')
  const stage =
    project.stage === 'Completed' && settled
      ? 'Completed'
      : settled
        ? 'Paid'
        : items.some((b) => b.type === 'Final')
          ? 'Final invoice'
          : project.stage === 'Started'
            ? 'Started'
            : deposit?.status === 'paid' && !deposit.refunded && !deposit.refundPending
              ? 'Deposit paid'
              : project.stage === 'Completed'
                ? 'Review payment'
                : 'Accepted'
  return { stage, unbilled, paid, settled, deposit, remaining: project.total - paid }
}
export function validBill(project: Project, items: Bill[], input: z.infer<typeof invoiceInput>) {
  if (
    code(project) !== code(input) ||
    items.some((b) => b.project === project.id && code(b) !== code(project))
  )
    return false
  if (code(project) !== 'GBP' && input.lines?.some((l) => l.vat !== 'none')) return false
  const p = progress(project, items)
  if (
    input.lines &&
    input.lines.reduce((sum, line) => sum + line.unit * line.quantity, 0) !== input.amount
  )
    return false
  return (
    project.stage !== 'Completed' &&
    input.amount <= p.unbilled &&
    (input.type !== 'Final' || input.amount === p.unbilled) &&
    (input.type !== 'Deposit' ||
      (!p.deposit && p.unbilled === project.total && input.amount < project.total)) &&
    (input.amount === p.unbilled || p.unbilled - input.amount >= 30)
  )
}
export function safeLink(url: string | null | undefined, pdf = false) {
  if (!url) return ''
  try {
    const u = new URL(url)
    if (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      (u.hostname === 'invoice.stripe.com' || (pdf && u.hostname === 'pay.stripe.com'))
    )
      return u.href
  } catch {
    return ''
  }
  return ''
}
