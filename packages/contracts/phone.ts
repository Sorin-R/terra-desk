import { z } from 'zod'
export const phonePath = '/v1/agent/phone',
  voicePath = '/v1/phone/:route/:step'
export const callLimit = 10
const uk = z.string().regex(/^\+44(?:[12]\d{9}|7[1-57-9]\d{8})$/)
const enable = z
  .strictObject({
    op: z.literal('enable'),
    account: z.string().regex(/^AC[\da-f]{32}$/i),
    token: z.string().regex(/^[a-f\d]{32}$/i),
    line: uk,
    tester: uk,
    staff: z.union([uk, z.literal('')]),
    reviewed: z.literal(true),
    faqs: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(12),
  })
  .refine((a) => new Set([a.line, a.tester, a.staff]).size === 3)
export type Setup = z.infer<typeof enable>
export const example = z.strictObject({
  op: z.literal('preview'),
  open: z.boolean(),
  staff: z.boolean(),
  entry: z.enum(['0', '1', '2', '']),
  speech: z.string().trim().max(400),
  confidence: z.number().min(0).max(1).nullable(),
  connected: z.boolean(),
  confirm: z.boolean(),
  faqs: z.array(z.string()).max(12),
})
export type Example = z.infer<typeof example>
export const phoneCommand = z.union([
  enable,
  example,
  z.strictObject({ op: z.literal('stop') }),
  z.strictObject({ op: z.literal('close'), id: z.uuid() }),
])
export type Note = { topic: string; reason: string; uncertain: boolean; words: string }
export type Callback = Note & { id: string; number: string; created: number; due: number }
export type Practice = { lines: string[]; note: Note | null; callback: boolean }
export type PhoneBoard = {
  available: boolean
  open: boolean
  hours: string
  count: number
  active: { url: string; expires: number; staff: boolean; faqs: number } | null
  choices: { key: string; question: string; answer: string }[]
  calls: Callback[]
}
