import { z } from 'zod'
import { title } from './people.ts'
export const helpPath = '/v1/agent/support',
  portalPath = helpPath + '/portal'
export const levels = ['Urgent', 'Normal', 'Low'] as const
export type Level = (typeof levels)[number]
export const deadline = (at: number, level: Level) =>
  at + { Urgent: 4, Normal: 24, Low: 72 }[level] * 3600000
const text = z.string().trim().min(1).max(3000)
const id = z.uuid(),
  version = z.int().positive(),
  ref = { id, version }
export const article = z.strictObject({
  kind: z.enum(['FAQ', 'Manual', 'Policy']),
  audience: z.enum(['Customers', 'Staff']),
  title,
  question: z.string().trim().min(5).max(300),
  answer: text,
  expires: z.iso.date(),
})
export type Article = z.infer<typeof article> & { id: string; approved: boolean; until: number }
const reference = z.string().regex(/^[a-f0-9]{64}$/)
export const supportCommand = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('publish'),
    person: id,
    version: z.int().nonnegative(),
    items: z.array(reference).max(80),
    days: z.int().min(1).max(90),
    confirmed: z.literal(true),
  }),
  z.strictObject({ op: z.literal('revoke'), ...ref }),
  z.strictObject({ op: z.literal('source'), input: article }),
  z.strictObject({ op: z.literal('approve'), id, approved: z.boolean() }),
  z.strictObject({
    op: z.literal('register'),
    token: z
      .string()
      .trim()
      .regex(/^\d{5,18}:[a-zA-Z0-9_-]{30,100}$/),
  }),
  z.strictObject({ op: z.literal('disconnect'), id }),
  z.strictObject({
    op: z.literal('draft'),
    ...ref,
    ai: z.boolean(),
    audience: article.shape.audience,
  }),
  z.strictObject({ op: z.literal('attachment'), id, message: id }),
  z.strictObject({ op: z.literal('assign'), ...ref, member: z.union([id, z.literal('owner')]) }),
  z.strictObject({ op: z.literal('note'), ...ref, text }),
  z.strictObject({
    op: z.literal('reply'),
    ...ref,
    text,
    confirmed: z.literal(true),
    source: id.nullable(),
  }),
  z.strictObject({ op: z.literal('priority'), ...ref, level: z.enum(levels) }),
  z.strictObject({ op: z.literal('resolve'), ...ref, text }),
  z.strictObject({ op: z.literal('reopen'), ...ref }),
])
export type Command = z.infer<typeof supportCommand>
const credentials = { token: reference, code: z.string().regex(/^[A-Za-z0-9_-]{16}$/) }
export const feedbackActions = [
  z.strictObject({
    op: z.literal('review'),
    ...credentials,
    id,
    text: z.string().trim().min(1).max(1200),
  }),
  z.strictObject({
    op: z.literal('feedback'),
    ...credentials,
    id,
    score: z.int().min(1).max(5),
    text: z.string().trim().max(1200),
    complaint: z.boolean(),
  }),
  z.strictObject({ op: z.literal('optout'), ...credentials }),
] as const
export type FeedbackAction = z.infer<(typeof feedbackActions)[number]>
export const portalCommand = z.discriminatedUnion('op', [
  ...feedbackActions,
  z.strictObject({ op: z.literal('view'), ...credentials }),
  z.strictObject({ op: z.literal('file'), ...credentials, item: reference }),
  z.strictObject({
    op: z.literal('create'),
    ...credentials,
    request: id,
    title,
    text,
    item: reference.nullable(),
  }),
  z.strictObject({ op: z.literal('follow'), ...credentials, request: id, id, text }),
])
export type SharedItem = {
  key: string
  kind: 'Quote' | 'Booking' | 'File' | 'Milestone' | 'Invoice'
  label: string
  detail: string
  url?: string
}
export type Contact = { id: string; name: string; email: string }
export type Access = {
  id: string
  version: number
  person: string
  items: string[]
  active: boolean
  expires: number
}
export type TicketEvent = {
  id: string
  at: number
  type: 'Customer' | 'Reply' | 'Internal' | 'Resolution' | 'Change'
  text: string
  by: string
  attachment?: string
  delivery?: 'Unconfirmed' | 'Sent'
  source?: string
}
export type Ticket = {
  id: string
  version: number
  title: string
  customer: string
  channel: 'Portal' | 'Telegram'
  category: string
  level: Level
  opened: number
  due: number
  closed: number | null
  assigned: string
  handoff: boolean
  events: TicketEvent[]
}
export type ClientTicket = Pick<Ticket, 'id' | 'title' | 'closed' | 'due'> & {
  events: Pick<TicketEvent, 'type' | 'text' | 'at'>[]
}
export type Portal = {
  feedback?: { id: string; label: string; review: boolean }[]
  optedOut?: boolean
  business: string
  name: string
  items: SharedItem[]
  tickets: ClientTicket[]
}
export type Support = {
  owner: boolean
  actor: string
  team: { id: string; name: string }[]
  bot: { name: string; issue: boolean; id: string } | null
  tickets: Ticket[]
  portals: Access[]
  people: (Contact & { available: SharedItem[] })[]
  sources: Article[]
}
export type Suggestion = { text: string; source: string; reason: string; engine: string }
export type SupportResult = {
  ok?: boolean
  token?: string
  code?: string
  suggestion?: Suggestion
  file?: { bytes: string; name: string; type: string }
}
export function customerTicket(t: Ticket): ClientTicket {
  return {
    id: t.id,
    title: t.title,
    closed: t.closed,
    due: t.due,
    events: t.events
      .filter((e) => e.type === 'Customer' || e.type === 'Reply')
      .map(({ type, text, at }) => ({ type, text, at })),
  }
}
export function categoryOf(s: string) {
  if (/\b(refund|invoice|bill|billing|payment|paid)\b/i.test(s)) return 'Billing'
  if (/\b(appointment|booking|reschedule|visit)\b/i.test(s)) return 'Booking'
  if (/\b(fault|error|broken|offline|stopped|issue|failed|failure)\b/i.test(s)) return 'Technical'
  if (/\b(complain|complaint|unhappy|angry)\b/i.test(s)) return 'Complaint'
  return 'General'
}
export function receive(t: Ticket, event: TicketEvent) {
  if (t.closed !== null) {
    t.closed = null
    t.opened = event.at
    t.due = deadline(event.at, t.level)
    t.events.push({
      at: event.at,
      id: event.id + '-reopen',
      by: 'Desk',
      type: 'Change',
      text: 'Reopened by customer · next deadline ' + new Date(t.due).toISOString(),
    })
  }
  t.events.push(event)
  t.handoff = true
}
