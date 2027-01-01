import { currency } from './region.ts'
import { z } from 'zod'
import { DateTime } from 'luxon'
import { stageNames, stages, amount, type Stage } from './sales.ts'
import { title, type Role } from './people.ts'
import type { MessageChannel } from './shadow.ts'
import { zone } from './today.ts'

export const sharedPath = '/v1/agent/shared'
const actor = z.union([z.uuid(), z.literal('owner')])
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const minutes = z.int().min(1).max(10080)
export const calendar = z
  .strictObject({
    enabled: z.boolean(),
    days: z.array(z.int().min(1).max(7)).min(1).max(7),
    start: time,
    end: time,
    normal: minutes,
    priority: minutes,
    warning: minutes,
    holidays: z.array(z.iso.date()).max(100),
  })
  .refine((c) => c.start < c.end)
export type Calendar = z.infer<typeof calendar>
export const standard: Calendar = {
  enabled: false,
  days: [1, 2, 3, 4, 5],
  start: '09:00',
  end: '17:00',
  normal: 240,
  priority: 60,
  warning: 30,
  holidays: [],
}
export function deadline(received: number, minutes: number, c: Calendar) {
  let day = DateTime.fromMillis(received, { zone }).startOf('day')
  let left = minutes * 60000
  const time = (s: string) => day.set({ hour: +s.slice(0, 2), minute: +s.slice(3) }).toMillis()
  for (let n = 0; n < 3700; n++, day = day.plus({ days: 1 })) {
    if (!c.days.includes(day.weekday) || c.holidays.includes(day.toISODate()!)) continue
    const start = Math.max(received, time(c.start)),
      end = time(c.end)
    if (end <= start) continue
    if (left <= end - start) return start + left
    left -= end - start
  }
  throw Error('Response target exceeds calendar range')
}
export const statuses = ['Open', 'Waiting for customer', 'Awaiting deposit', 'Resolved'] as const
const stage = z.enum(stages as [Stage, ...Stage[]])
const field = z.strictObject({ name: title, required: z.boolean() })
const labels = z.strictObject({
  new: title,
  contacted: title,
  quoted: title,
  won: title,
  lost: title,
})
const pipelineSchema = z
  .strictObject({
    labels,
    fields: z.array(field).max(8),
    reasons: z.array(title).min(1).max(15),
    hideValue: z.boolean(),
    hideFollowUp: z.boolean(),
  })
  .refine(
    (p) =>
      new Set(p.fields.map((f) => f.name.toLowerCase())).size === p.fields.length &&
      new Set(Object.values(p.labels).map((v) => v.toLowerCase())).size === 5,
  )
export type Pipeline = z.infer<typeof pipelineSchema>
export const presets: Record<string, Pipeline> = {
  General: {
    labels: stageNames,
    fields: [],
    reasons: ['Price', 'Timing', 'Chose another supplier', 'Other'],
    hideValue: false,
    hideFollowUp: false,
  },
  Agency: {
    labels: { ...stageNames, contacted: 'Discovery', quoted: 'Proposal sent' },
    fields: [
      { name: 'Project brief', required: true },
      { name: 'Campaign', required: false },
    ],
    reasons: ['Budget', 'Timing', 'Scope'],
    hideValue: false,
    hideFollowUp: false,
  },
  Repairs: {
    labels: {
      new: 'Job request',
      contacted: 'Visit booked',
      quoted: 'Estimate sent',
      won: 'Job approved',
      lost: 'Declined',
    },
    fields: [
      { name: 'Visit address', required: true },
      { name: 'Equipment', required: false },
    ],
    reasons: ['Outside service area', 'Parts unavailable', 'Estimate declined'],
    hideValue: false,
    hideFollowUp: false,
  },
}
export const template = z.strictObject({ name: title, text: z.string().trim().min(1).max(1500) })
export type Variables = { name: string; company: string; subject: string }
export function renderReply(text: string, v: Variables) {
  if (/[{}]/.test(text.replace(/{{(name|company|subject)}}/g, '')))
    throw Error('Only {{name}}, {{company}} and {{subject}} are available.')
  const body = text.replace(/{{(name|company|subject)}}/g, (_, key: keyof Variables) => {
    const value = v[key]?.trim()
    if (!value)
      throw Error('Missing ' + key + '. Complete the customer details or choose a different reply.')
    return value
  })
  if (/{{|}}/.test(body)) throw Error('Check unresolved variables.')
  return body
}
const view = z.strictObject({
  name: title,
  status: z.union([z.literal('All'), z.enum(statuses)]),
  tag: z.string().trim().max(60),
  priority: z.boolean(),
})
export type View = z.infer<typeof view>
export type Settings = {
  revision: number
  calendar: Calendar
  pipeline: Pipeline
  replies: z.infer<typeof template>[]
  views: View[]
}
export const defaults: Settings = {
  revision: 0,
  calendar: standard,
  pipeline: presets.General!,
  replies: [],
  views: [],
}
const ref = { id: z.uuid(), version: z.int().nonnegative() }
const contact = z.uuid().nullable()
const details = z.strictObject({ name: title, value: z.string().trim().max(300) })
export const order = z.strictObject({
  title,
  person: contact,
  stage,
  currency: currency.optional(),
  value: amount.nullable(),
  remind: z.iso.date().nullable(),
  reason: z.string().trim().max(120),
  fields: z.array(details).max(8),
  messages: z.array(z.uuid()).max(100),
})
export type Purchase = z.infer<typeof order>
export type Sale = Purchase & {
  social?: { network: string; post: string; remote: string }[]
  id: string
  version: number
  created: string
  label: string
}
export function validateSale(data: Purchase, p: Pipeline, hasComment = false) {
  if (!hasComment && !data.person && !data.messages.length)
    return 'Select a customer or at least one message.'
  if (new Set(data.messages).size !== data.messages.length)
    return 'A message can only be selected once.'
  if (data.stage === 'lost' && !p.reasons.includes(data.reason))
    return 'Choose a reason for the lost opportunity.'
  if (
    data.fields.some((f) => !p.fields.some((def) => def.name === f.name)) ||
    new Set(data.fields.map((f) => f.name)).size !== data.fields.length
  )
    return 'Check the configured fields.'
  for (const f of p.fields)
    if (f.required && !data.fields.find((d) => d.name === f.name)?.value)
      return 'Complete ' + f.name + '.'
  return ''
}
export const csvKinds = ['Customers', 'Deals', 'Follow-ups'] as const
export type CsvKind = (typeof csvKinds)[number]
const csv = {
  kind: z.enum(csvKinds),
  csv: z.string().min(1).max(55000),
  mapping: z.record(z.string().max(120), z.int().min(0).max(49)),
}
export const sharedCommand = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('assign'),
    ...ref,
    assignee: actor.nullable(),
    cover: actor.nullable(),
    status: z.enum(statuses),
    tags: z.array(title.max(60)).max(12),
    handover: z.string().trim().max(1000),
  }),
  z.strictObject({
    op: z.literal('note'),
    ...ref,
    text: z.string().trim().min(1).max(1500),
    mention: actor.nullable(),
  }),
  z.strictObject({ op: z.enum(['start', 'release']), id: z.uuid() }),
  z.strictObject({ op: z.literal('draft'), ...ref, text: z.string().trim().min(1).max(5000) }),
  z.strictObject({
    op: z.literal('settings'),
    revision: z.int().nonnegative(),
    calendar,
    pipeline: pipelineSchema,
    replies: z.array(template).max(30),
    views: z.array(view).max(30),
  }),
  z.strictObject({ op: z.literal('deal'), ...ref, revision: z.int().nonnegative(), data: order }),
  z.strictObject({ op: z.literal('preview'), ...csv }),
  z.strictObject({ op: z.literal('import'), ...csv, confirm: z.string().min(16).max(150) }),
  z.strictObject({ op: z.literal('undo'), id: z.uuid() }),
  z.strictObject({ op: z.literal('export'), kind: z.enum(csvKinds) }),
])
export type Action = z.infer<typeof sharedCommand>
export type Note = { text: string; mention: string | null; author: string; at: string }
export type Thread = Variables & {
  id: string
  channel: MessageChannel
  received: string
  eligible: boolean
  priority: boolean
  due: string
  warning: number
  details: string
  version: number
  assignee: string | null
  cover: string | null
  status: (typeof statuses)[number]
  tags: string[]
  notes: Note[]
  writer: string | null
  mine: boolean
  draft: string
  answered: boolean
}
export type Shared = {
  actor: string
  role: Role
  settings: Settings
  members: { id: string; name: string; role: Role }[]
  threads: Thread[]
  people: { id: string; name: string; email: string; company: string }[]
  deals: Sale[]
  batches: { id: string; kind: CsvKind; created: string; count: number }[]
}
export function matches(t: Thread, v: View) {
  return (
    (v.status === 'All' || t.status === v.status) &&
    (!v.priority || t.priority) &&
    (!v.tag || t.tags.some((tag) => tag.toLowerCase() === v.tag.toLowerCase()))
  )
}
export function alertFor(t: Thread, now: number) {
  if (t.answered || !t.eligible || t.status !== 'Open') return ''
  if (Date.parse(t.due) <= now) return 'Overdue'
  return now >= t.warning ? 'Due soon' : ''
}
