import { salesOptions } from './sales.ts'
import { z } from 'zod'
import { socials, type MessageChannel } from './shadow.ts'
export const channels = ['email', 'quote', ...socials] as const
export const categories = {
  lead: 'Qualified lead',
  product: 'Product enquiry',
  support: 'Customer support',
  change: 'Client request',
  partner: 'Partnership',
  admin: 'Administration',
  promotion: 'Promotion',
  other: 'Other',
  spam: 'Quarantine',
  review: 'Needs review',
}
export const categoryKeys = Object.keys(categories) as (keyof typeof categories)[]
export const category = z.enum(categoryKeys)
export type Category = z.infer<typeof category>
export const isSale = (value: string) => value === 'lead' || value === 'product'
export const mode = z.enum(['off', 'shadow', 'automatic'])
export type Mode = z.infer<typeof mode>
const text = (limit: number) => z.string().trim().min(1).max(limit)
const item = {
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  name: text(72),
  enabled: z.boolean(),
  description: text(400),
}
export const product = z.strictObject({
  ...item,
  price: z.string().trim().max(100),
  terms: z.string().trim().max(240),
})
export const skill = z.strictObject({
  ...item,
  instructions: text(2600),
  channels: z
    .array(z.enum(channels))
    .min(1)
    .max(5)
    .refine((c) => new Set(c).size === c.length),
})
export type Skill = z.infer<typeof skill>
export type Product = z.infer<typeof product>
export const config = z
  .strictObject({
    consent: z.boolean(),
    sales: salesOptions,
    business: text(100),
    products: z.array(product).max(60),
    skills: z.array(skill).max(40),
    modes: z.record(z.enum(channels), mode),
  })
  .superRefine((s, ctx) => {
    for (const list of [s.products, s.skills]) {
      if (
        new Set(list.map((x) => x.id)).size !== list.length ||
        new Set(list.map((x) => x.name.toLowerCase())).size !== list.length
      )
        ctx.addIssue({ code: 'custom', message: 'Give each item a unique name.' })
    }
    for (const c of channels) {
      const length =
        s.skills
          .filter((k) => k.enabled && k.channels.includes(c))
          .reduce((n, k) => n + k.instructions.length + k.description.length + k.name.length, 0) +
        s.products
          .filter((p) => p.enabled)
          .reduce(
            (n, p) => n + p.description.length + p.name.length + p.terms.length + p.price.length,
            0,
          )
      if (length > 10500)
        ctx.addIssue({
          code: 'custom',
          message: 'Shorten the active skills or catalogue for ' + c + '.',
        })
    }
    if (new TextEncoder().encode(JSON.stringify(s)).length > 54000)
      ctx.addIssue({
        code: 'custom',
        message: 'This workspace has reached the configuration size limit.',
      })
  })
export type AgentConfig = z.infer<typeof config>
export type AgentSettings = {
  revision: number
  config: AgentConfig
  model: string
  provider: string
  ready: boolean
}
export const confidence = z.enum(['high', 'medium', 'low'])
export const verdict = z.strictObject({
  category,
  product: z.string().max(80),
  confidence,
  evidence: z.string().max(240),
  reason: text(350),
  next: text(260),
  requirements: z.string().max(180),
  budget: z.string().max(100),
  timeline: z.string().max(100),
  meeting: z.string().max(100),
  advice: z.string().max(450),
})
export type Verdict = z.infer<typeof verdict>
export type Result = Verdict & {
  productName: string
  score: number
  points: Record<string, number>
  engine: string
  skills: string[]
  tokens: number
  cost: number | null
}
export const feedback = z
  .strictObject({
    category,
    product: z.string().max(64),
    note: z.string().trim().max(320),
    reuse: z.boolean(),
    outcome: z.enum(['open', 'won', 'lost']),
    value: z.number().nonnegative().max(999999999).nullable(),
  })
  .refine((f) => isSale(f.category) || (f.outcome === 'open' && f.value === null), {
    message: 'Only sales can have deal outcomes.',
  })
export type Feedback = z.infer<typeof feedback>
export type Example = { excerpt: string; category: Category; product: string; note: string }
export type Assessment = {
  business?: string
  sale?: Pick<Feedback, 'outcome' | 'value'>
  id: string
  mode: Mode
  version: number
  revision: number | null
  sorted: boolean
  issue: string | null
  finished: string | null
  result: Result | null
  feedback: Feedback | null
}
export type AgentStats = {
  total: number
  scoreTotal: number
  queued: number
  failed: number
  reviewed: number
  agree: number
  sales: number
  won: number
  lost: number
  value: number
  wonValue: number
  responded: number
  minutes: number | null
  cost: number
  unknownCost: number
  tokens: number
  channels: Record<MessageChannel, { total: number; sales: number }>
  categories: Record<Category, number>
  products: { name: string; count: number }[]
}
