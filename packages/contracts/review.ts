import { z } from 'zod'
export const services = ['AI automation', 'Mobile app', 'Website', 'Backend'] as const
const line = z.string().trim().min(1).max(500)
const fact = z.strictObject({ quote: line, evidence: z.string().regex(/^E[1-9][0-9]*$/) })
export const scopeSchema = z.strictObject({
  route: z.enum(['lead', 'manual', 'change', 'ignore']),
  services: z.array(z.enum(services)).max(4),
  requirements: z.array(fact).max(12),
  budget: fact.nullable(),
  timeline: fact.nullable(),
  missing: z.array(line).max(10),
  risks: z.array(line).max(8),
  questions: z.array(line).max(3),
  brief: z.string().trim().min(1).max(2500),
  draft: z.string().trim().max(3500),
})
export type Scope = z.infer<typeof scopeSchema>
export type Span = { id: string; field: string; text: string }
export type Qualification = { scope: Scope; spans: Span[]; band: string | null; priceNote: string }
export const draftSchema = z.strictObject({
  to: z.email().max(254),
  subject: z
    .string()
    .trim()
    .min(1)
    .max(220)
    .regex(/^[^\r\n\0]+$/),
  body: z
    .string()
    .trim()
    .min(1)
    .max(5000)
    .regex(/^[^\0]+$/),
})
export type Draft = z.infer<typeof draftSchema>
export const sender = 'hello@studio.test'
export const decisions = z.strictObject({
  policy: z.number().int().positive().optional(),
  action: z.enum(['approve', 'reject', 'crm']),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  reason: z.string().trim().max(500).optional(),
  recipient: z.email().optional(),
})
export type Revision = Draft & { revision: number; digest: string; actor: string; created: string }
export type Usage = {
  id: string
  case_id: string
  provider: string
  model: string
  prompt: string
  catalogue: string
  status: string
  started: string
  finished: string | null
  input_tokens: number | null
  output_tokens: number | null
  cache_read: number | null
  cache_write: number | null
  cost_usd: string | null
}
export type Review = {
  pilot: import('./pilot.ts').PilotDetails | null
  id: string
  state: string
  error: string | null
  qualification: Qualification | null
  drafts: Revision[]
  crm: boolean
  delivery: string | null
  reason: string | null
  usage: Usage[]
}
export type OverviewData = {
  usage: Usage[]
  crm: {
    id: string
    email: string
    stage: string
    next_task: string
    follow_up: string
    created: string
  }[]
  qualifier: boolean
  dispatcher: boolean
}
