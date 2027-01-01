import { z } from 'zod'
import { modes, type Mode } from './billing.ts'
import { type Card } from './setup.ts'
import { catalogueRate } from './sales.ts'
import { type AgentConfig } from './agent.ts'
import { instant } from './today.ts'

export const quotesPath = '/v1/agent/quotes'
export const responsePath = quotesPath + '/response'
export const reportPath = quotesPath + '/report'
const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\p{Cc}]+$/u)
const ref = { id: z.uuid(), version: z.int().positive() }
const choice = z.strictObject({
  product: z.string().trim().min(1).max(64),
  quantity: z.int().min(1).max(9999),
  optional: z.boolean(),
})
const deposit = z.strictObject({
  mode: modes,
  client: z.uuid(),
  amount: z.int().min(30).max(99999999),
})
export const draftInput = z.strictObject({
  title: label,
  recipient: label,
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  source: z.uuid().nullable(),
  expires: z.iso.date(),
  scope: z.string().trim().min(1).max(2500),
  lines: z.array(choice).min(1).max(20),
  deposit: deposit.nullable(),
})
export const quoteCommand = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('save'),
    previous: z.strictObject(ref).nullable(),
    catalogue: z.int().nonnegative(),
    input: draftInput,
  }),
  z.strictObject({
    op: z.literal('approve'),
    ...ref,
    maximum: z.int().positive(),
    confirmLive: z.boolean(),
  }),
  z.strictObject({ op: z.literal('withdraw'), ...ref }),
  z.strictObject({
    op: z.literal('suggest'),
    brief: z.string().trim().min(1).max(4000),
    ai: z.boolean(),
    source: z.uuid().nullable(),
  }),
])
const bearer = { token: z.string().regex(/^[a-f0-9]{64}$/) }
export const clientCommand = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('view'), ...bearer }),
  z.strictObject({
    op: z.literal('accept'),
    ...bearer,
    name: label,
    extras: z.array(z.string().max(64)).max(20),
    total: z.int().positive(),
    confirmed: z.literal(true),
  }),
  z.strictObject({ op: z.literal('decline'), ...bearer, name: label, confirmed: z.literal(true) }),
])
export type Input = z.infer<typeof draftInput>
export type Selection = z.infer<typeof choice>
export type Offer = { id: string; name: string; unit: number; description: string }
export type Line = Selection & Pick<Offer, 'name' | 'unit'>
export type Status =
  'Draft' | 'Approved' | 'Superseded' | 'Accepted' | 'Declined' | 'Withdrawn' | 'Expired'
export type ClientQuote = {
  ref: string
  version: number
  brand: string
  card: Card
  recipient: string
  title: string
  expires: string
  scope: string
  lines: Line[]
  status: Status
  deposit: { mode: Mode; amount: number } | null
  selected: string[]
  link: string
}
export type OwnerQuote = ClientQuote & {
  id: string
  input: Input
  created: string
  decided: string | null
  signed: string
  token: string
  current: boolean
  balance: number | null
  invoiceState: string
}
export type Suggestion = { scope: string; lines: Selection[]; missing: string[]; engine: string }
export type QuoteBoard = {
  quotes: OwnerQuote[]
  catalogue: number
  offers: Offer[]
  brand: string
  pricing: string
  clients: { id: string; mode: Mode; name: string; email: string }[]
  sources: { id: string; title: string; name: string; email: string }[]
}
export function priceList(config: AgentConfig): Offer[] {
  if (config.sales.pricing === 'disabled') return []
  return config.products.flatMap((p) => {
    const rate = catalogueRate(p.price)
    if (!p.enabled || rate === null || rate < 0.3 || rate > 999999.99) return []
    return [{ id: p.id, name: p.name, description: p.description, unit: Math.round(rate * 100) }]
  })
}
export function expiresAt(day: string) {
  const next = new Date(Date.parse(day + 'T12:00Z') + 86400000).toISOString().slice(0, 10)
  return instant(next + 'T00:00') ?? 0
}
export function total(lines: Line[], extras: string[]) {
  const allowed = new Set(lines.filter((l) => l.optional).map((l) => l.product))
  if (new Set(extras).size !== extras.length || extras.some((x) => !allowed.has(x)))
    throw Error('Check selected extras.')
  return lines.reduce(
    (n, l) => n + (!l.optional || extras.includes(l.product) ? l.unit * l.quantity : 0),
    0,
  )
}
export const maximum = (lines: Line[]) => lines.reduce((n, l) => n + l.quantity * l.unit, 0)
export function priced(input: Input, config: AgentConfig, now = Date.now()): Line[] {
  if (expiresAt(input.expires) <= now) throw Error('Set a current or future expiry date.')
  if (
    /[$£€¥%]|\b(?:GBP|USD|EUR|discounts?|rebates?|pounds?|free of charge|per cent|percent|half price|no charge)\b|\b(?:cost|rate|fee|price|pay|deposit)\b.{0,30}\d/i.test(
      input.title + ' ' + input.scope,
    )
  )
    throw Error('Keep pricing in the catalogue lines. Discounts are unavailable.')
  if (
    input.lines.every((l) => l.optional) ||
    new Set(input.lines.map((l) => l.product)).size !== input.lines.length
  )
    throw Error('Include a required service and select each service once.')
  const options = priceList(config)
  const lines = input.lines.map((l) => {
    const p = options.find((v) => v.id === l.product)
    if (!p) throw Error('Use enabled services with fixed GBP prices.')
    if (config.sales.pricing === 'catalogue' && l.quantity !== 1)
      throw Error('Fixed catalogue pricing allows one unit per service.')
    return { ...l, name: p.name, unit: p.unit }
  })
  if (maximum(lines) > 99999999) throw Error('Quote is above the supported total.')
  if (input.deposit && total(lines, []) - input.deposit.amount < 30)
    throw Error('Leave at least £0.30 outstanding before optional extras.')
  return lines
}
