import { z } from 'zod'
import { modes, type Mode } from './billing.ts'
import { currency, type Currency } from './region.ts'
import { period } from './performance.ts'
export const commercePath = '/v1/agent/commerce',
  feedPath = '/v1/events'
const ref = z.uuid(),
  text = z.string().trim().min(1).max(250)
export const scope = z.enum(['customer', 'task'])
export type Scope = z.infer<typeof scope>
export const shopName = z
  .string()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$/)
export const policy = z.strictObject({
  days: z.int().min(1).max(365),
  until: z.iso.date(),
  instruction: z.string().trim().min(5).max(1000),
})
export type Policy = z.infer<typeof policy>
export const endpoint = z
  .string()
  .max(420)
  .regex(
    /^https:\/\/(?:[a-z0-9-]+\.app\.n8n\.cloud\/webhook|hook(?:\.[a-z0-9-]+)?\.make\.com)\/[a-zA-Z0-9_-]{8,180}$/,
  )
export const command = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('ledger'), period }),
  z.strictObject({ op: z.literal('import'), mode: modes, csv: z.string().max(48000) }),
  z.strictObject({
    op: z.literal('connect'),
    shop: shopName,
    token: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]{20,240}$/),
  }),
  z.strictObject({ op: z.literal('disconnect') }),
  z.strictObject({ op: z.literal('policy'), policy }),
  z.strictObject({
    op: z.literal('lookup'),
    order: z.string().regex(/^[1-9]\d{0,18}$/),
    person: ref,
  }),
  z.strictObject({
    op: z.literal('return'),
    id: ref,
    line: z.string().regex(/^\d{1,20}$/),
    kind: z.enum(['Return', 'Exchange']),
    reason: text,
    evidence: z.string().trim().min(1).max(1000),
  }),
  z.strictObject({
    op: z.literal('decide'),
    id: ref,
    outcome: z.enum(['Approved', 'Declined', 'More information']),
    note: text,
    version: z.int().positive(),
  }),
  z.strictObject({
    op: z.literal('subscribe'),
    name: text,
    scopes: z.array(scope).min(1).max(2),
    url: endpoint.nullable(),
  }),
  z.strictObject({ op: z.literal('revoke'), id: ref }),
  z.strictObject({ op: z.literal('retry'), id: ref }),
])
export type Action = z.infer<typeof command>
export const pull = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('next') }),
  z.strictObject({ op: z.literal('ack'), id: ref, receipt: ref }),
])
export const fee = z.strictObject({
  invoice: ref,
  reference: z.string().regex(/^[a-zA-Z0-9_-]{1,90}$/),
  date: z.iso.date(),
  currency,
  amount: z.int().positive().max(99999999),
})
export type Fee = z.infer<typeof fee>
export type Entry = {
  kind: 'Invoice' | 'Payment' | 'Refund' | 'Fee'
  date: string
  invoice: string
  number: string
  customer: string
  reference: string
  currency: Currency
  amount: number
  tax: number | null
  status: string
}
export type Books = {
  mode: Mode
  rows: Entry[]
  issues: string[]
  totals: {
    currency: Currency
    invoiced: number
    paid: number
    refunded: number
    fees: number
    net: number
  }[]
}
export type Order = {
  id: string
  shop: string
  order: string
  number: string
  person: string
  payment: string
  status: string
  cancelled: boolean
  items: { id: string; name: string; quantity: number }[]
  shipments: { status: string; delivered: string | null; tracking: string[] }[]
  at: number
}
export type Case = {
  id: string
  order: string
  shop: string
  number: string
  product: string
  line: string
  kind: string
  reason: string
  evidence: string
  advice: string
  decision: string
  note: string
  version: number
  at: number
}
export type Subscription = {
  id: string
  name: string
  scopes: Scope[]
  host: string
  revoked: boolean
}
export type Delivery = {
  id: string
  subscription: string
  type: string
  at: number
  state: string
  attempts: number
  replayed: boolean
}
export type Commerce = {
  people: { id: string; name: string; email: string }[]
  shop: string
  policy: Policy | null
  cases: Case[]
  subscriptions: Subscription[]
  history: Delivery[]
}
export type Result = {
  books?: Books
  order?: Order
  added?: number
  matched?: number
  token?: string
  signing?: string
  id?: string
}
