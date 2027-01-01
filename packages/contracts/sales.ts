import { z } from 'zod'
import type { MessageChannel, MessageSource } from './shadow.ts'

export const stageNames = {
  new: 'New',
  contacted: 'In conversation',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
}
export type Stage = keyof typeof stageNames
export const stages = Object.keys(stageNames) as Stage[]
export const closed = (stage: Stage) => stage === 'won' || stage === 'lost'
export const salesOptions = z
  .strictObject({
    drafting: z.boolean(),
    memory: z.boolean(),
    days: z.int().min(0).max(90),
    tone: z.enum(['Warm', 'Formal', 'Concise']),
    pricing: z.enum(['confirm', 'catalogue', 'disabled']),
  })
  .default({ drafting: true, memory: true, days: 3, tone: 'Warm', pricing: 'confirm' })
export type Options = z.infer<typeof salesOptions>
export const amount = z
  .number()
  .min(0)
  .max(999999999)
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 0.0001)
export const deal = z.strictObject({
  stage: z.enum(stages),
  currency: z.enum(['GBP', 'EUR', 'USD']).optional(),
  value: amount.nullable(),
  remind: z.iso.date().nullable(),
  note: z.string().trim().max(1500),
})
export type Deal = z.infer<typeof deal>
export const version = z.strictObject({
  revision: z.int().nonnegative(),
  assessment: z.int().nonnegative(),
  settings: z.int().nonnegative(),
})
export type Version = z.infer<typeof version>
export const draftRequest = version.extend({
  kind: z.enum(['reply', 'estimate', 'quote', 'followup']),
  memory: z.boolean(),
  rate: amount.nullable(),
  units: z.int().min(1).max(9999),
})
export type DraftRequest = z.infer<typeof draftRequest>
export type Opportunity = Version & {
  managed?: boolean
  manual?: boolean
  social?: boolean
  stageLabel?: string
  business: string
  account: string
  accountLabel: string
  days: number
  id: string
  customer: string
  name: string
  address: string
  company: string
  channel: MessageChannel
  source?: MessageSource
  product: string
  price: string
  subject: string
  received: string
  score: number
  archived: boolean
  eligible: boolean
  deal: Deal
  lastReply: string | null
  quote: string | null
  quoteTotal?: number | null
}
export type SalesData = {
  labels?: Record<Stage, string>
  deals: Opportunity[]
  options: Options
  today: string
  requests: number
  tokens: number
  cost: number
}
export type Draft = {
  body: string
  context: number
  cost: number | null
  total: number | null
  engine: string
  kind: DraftRequest['kind']
}
export const money = (value: number) =>
  value.toLocaleString('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
export function catalogueRate(price: string) {
  const clean = price.trim()
  if (!/^(?:£|GBP\s*)\s*(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/i.test(clean)) return null
  const n = Number(clean.replace(/[^.\d]/g, ''))
  return amount.safeParse(n).success ? n : null
}
export function estimateTotal(rate: number | null, units: number) {
  if (
    rate === null ||
    !amount.safeParse(rate).success ||
    !Number.isInteger(units) ||
    units < 1 ||
    units > 9999
  )
    return null
  const total = (Math.round(rate * 100) * units) / 100
  return amount.safeParse(total).success ? total : null
}
export function reminderDate(from: string, days: number) {
  const date = new Date(from)
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/London' }).format(date)
  const result = new Date(day + 'T12:00:00Z')
  result.setUTCDate(result.getUTCDate() + days)
  return result.toISOString().slice(0, 10)
}
