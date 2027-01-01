import { z } from 'zod'
import { label } from './visits.ts'
import { local } from './today.ts'
export const automationPath = '/v1/agent/automation'
export const triggers = [
  'Reply received',
  'Quote idle',
  'Payment received',
  'Job completed',
] as const
export const industries = ['Agency', 'Trades', 'Appointments', 'Support'] as const
export const kinds = ['Repeat job', 'Contract review', 'Renewal reminder'] as const
export type Trigger = (typeof triggers)[number]
export type Industry = (typeof industries)[number]
export const presets: Record<Trigger, { title: string; hours: number; stop: string }> = {
  'Reply received': {
    title: 'Review customer reply',
    hours: 0,
    stop: 'Answered, archived or closed conversation',
  },
  'Quote idle': {
    title: 'Check quote before following up',
    hours: 72,
    stop: 'Reply or payment from the same email, expiry, decision or withdrawal',
  },
  'Payment received': {
    title: 'Check payment and next steps',
    hours: 0,
    stop: 'Refund, dispute or unavailable payment',
  },
  'Job completed': {
    title: 'Check handover and feedback',
    hours: 24,
    stop: 'Reopened job or cancelled visit',
  },
}
export const kits: Record<
  Industry,
  {
    label: string
    tasks: string[]
    skill: string
    trigger: Trigger
    hours: number
    months: number
    kind: (typeof kinds)[number]
  }
> = {
  Agency: {
    label: 'Campaign',
    tasks: ['Confirm brief and deliverables', 'Review creative with client', 'Record sign-off'],
    skill: 'Compare the brief with delivered assets and flag missing approvals.',
    trigger: 'Quote idle',
    hours: 48,
    months: 3,
    kind: 'Contract review',
  },
  Trades: {
    label: 'Service visit',
    tasks: [
      'Confirm access and safety checks',
      'Complete the service checklist',
      'Record evidence and handover',
    ],
    skill: 'Check the visit report for unresolved faults and missing parts.',
    trigger: 'Job completed',
    hours: 24,
    months: 12,
    kind: 'Repeat job',
  },
  Appointments: {
    label: 'Return visit',
    tasks: ['Confirm appointment details', 'Record attendance', 'Agree the next visit'],
    skill: 'Check availability before suggesting a return visit.',
    trigger: 'Payment received',
    hours: 2,
    months: 1,
    kind: 'Renewal reminder',
  },
  Support: {
    label: 'Service desk',
    tasks: ['Confirm impact', 'Record the fix', 'Check with the customer'],
    skill: 'Find current approved guidance and refer uncertain answers to a colleague.',
    trigger: 'Reply received',
    hours: 1,
    months: 1,
    kind: 'Contract review',
  },
}
export const rule = z.strictObject({
  trigger: z.enum(triggers),
  currency: z.enum(['GBP', 'EUR', 'USD']).optional(),
  hours: z.int().min(0).max(2160),
  contains: z.string().trim().max(80),
  title: label,
})
export const schedule = z
  .strictObject({
    id: z.uuid(),
    kind: z.enum(kinds),
    title: label,
    first: z.iso.date().regex(/^20/),
    months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
    end: z.iso.date().regex(/^20/).nullable(),
    industry: z.enum(industries).nullable(),
  })
  .refine((s) => !s.end || s.end >= s.first)
export type Rule = z.infer<typeof rule>
export type Schedule = z.infer<typeof schedule> & {
  state: 'Active' | 'Paused' | 'Cancelled'
  next: string | null
}
export type Settings = {
  industries: Industry[]
  rules: (Rule & { since: number })[]
  schedules: Schedule[]
}
export type Run = {
  id: string
  title: string
  reason: string
  due: number
  state: 'Waiting' | 'Created' | 'Stopped' | 'Done'
  key: string
}
export type Invitation = {
  id: string
  portal: string
  person: string
  job: string
  label: string
  at: number
  score?: number
  text?: string
  ticket?: string
  review?: number
  reviewText?: string
}
export type Feedback = {
  person: string
  name: string
  portal: string
  available: { id: string; label: string }[]
  blocked: boolean
  optedOut: boolean
  responses: (Invitation & { resolved: boolean })[]
}
export type Board = Settings & {
  revision: number
  runs: Run[]
  feedback: Feedback[]
  last: number | null
  issue: boolean
}
export type Preview = { title: string; due: number; reason: string }
export const automationCommand = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('preview'), rule }),
  z.strictObject({ op: z.literal('enable'), rule }),
  z.strictObject({ op: z.literal('disable'), trigger: z.enum(triggers) }),
  z.strictObject({ op: z.literal('template'), industry: z.enum(industries), apply: z.boolean() }),
  z.strictObject({ op: z.literal('schedule'), schedule }),
  z.strictObject({
    op: z.literal('change'),
    id: z.uuid(),
    state: z.enum(['Active', 'Paused', 'Cancelled']),
  }),
  z.strictObject({ op: z.literal('stop'), id: z.uuid() }),
  z.strictObject({ op: z.literal('invite'), portal: z.uuid(), job: z.uuid() }),
  z.strictObject({ op: z.literal('review'), id: z.uuid() }),
  z.strictObject({ op: z.literal('run') }),
])
export const request = z.strictObject({
  revision: z.int().nonnegative(),
  command: automationCommand,
})
export type Command = z.infer<typeof automationCommand>
export const ukDay = (at: number) => local(at).slice(0, 10)
