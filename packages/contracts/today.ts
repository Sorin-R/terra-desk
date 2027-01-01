import { z } from 'zod'
import { reminderDate } from './sales.ts'
import { invoiceText } from './region.ts'
import { type Bill } from './billing.ts'
import { type Role } from './people.ts'

export const dailyPath = '/v1/agent/today'
export const zone = 'Europe/London'
const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export function local(ms: number) {
  return clock.format(ms).replace(' ', 'T')
}
// London alternates between UTC and BST. Reject both the missing and repeated hour.
export function instant(value: string) {
  if (!/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(value)) return null
  const t = Date.parse(value + ':00Z')
  if (!Number.isFinite(t)) return null
  const matches = [t, t - 3600000].filter((n) => local(n) === value)
  return matches.length === 1 ? matches[0]! : null
}
export const when = z.string().refine((s) => instant(s) !== null)
export const byTomorrow = (ms: number) =>
  instant(reminderDate(new Date(ms).toISOString(), 1) + 'T00:00')!
export const types = ['Call', 'Appointment', 'Follow-up', 'Note'] as const
export type Kind = (typeof types)[number] | 'Reply' | 'Quote' | 'Invoice'
export type Person = { id: string; name: string; company: string }
export type Proposal = {
  id: string
  text: string
  kind: 'Note' | 'Follow-up'
  due: string
  matches: string[]
}
export type Item = {
  id: string
  kind: Kind
  text: string
  person: string | null
  due: number
  owner: string
  version: number
  snooze: number
  done: boolean
  currency?: import('./region.ts').Currency | undefined
  balance?: number
  mode?: 'sandbox' | 'live'
  hold?: 'dispute' | 'promise' | null
  promise?: number
  blocked?: boolean
}
export type Pairing = {
  name: string
  state: 'waiting' | 'confirm' | 'paired' | 'expired'
  chat: string | null
  expires: string
  issue: boolean
}
export type Daily = {
  items: Item[]
  people: Person[]
  team: { id: string; name: string; role: Role }[]
  proposals: Proposal[]
  bot: Pairing | null
  enabled: boolean
  owner: boolean
  now: number
}
const id = z
  .string()
  .max(100)
  .regex(/^(?:reply|quote|task|purchase|live|sandbox):[a-f0-9-]{36}$/)
const version = z.int().nonnegative()
const owner = z.union([z.uuid(), z.literal('owner')])
const task = {
  request: z.uuid(),
  kind: z.enum(types),
  person: z.uuid().nullable(),
  text: z.string().trim().min(1).max(1500),
  due: when,
  owner,
}
export const dailyCommand = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), ...task }),
  z.strictObject({
    op: z.literal('confirm'),
    ...task,
    person: z.uuid(),
    kind: z.enum(['Note', 'Follow-up']),
  }),
  z.strictObject({ op: z.literal('cancel'), request: z.uuid() }),
  z.strictObject({ op: z.literal('complete'), id, version }),
  z.strictObject({ op: z.literal('change'), id, version, due: when, owner }),
  z.strictObject({ op: z.literal('snooze'), id, version, until: when.nullable() }),
  z.strictObject({
    op: z.literal('hold'),
    id,
    version,
    reason: z.enum(['dispute', 'promise']).nullable(),
    until: when.nullable(),
  }),
  z.strictObject({ op: z.literal('review'), id, version, balance: z.int().positive() }),
  z.strictObject({
    op: z.literal('connect'),
    token: z
      .string()
      .trim()
      .regex(/^\d{5,18}:[a-zA-Z0-9_-]{30,100}$/),
  }),
  z.strictObject({
    op: z.literal('pair'),
    pin: z.string().regex(/^\d{8}$/),
    chat: z.string().regex(/^\d{1,18}$/),
  }),
  z.strictObject({ op: z.literal('revoke') }),
])
export type DailyCommand = z.infer<typeof dailyCommand>
export function permitted(role: Role, kind: Kind) {
  if (role === 'owner') return true
  if (kind === 'Invoice') return role === 'finance'
  if (kind === 'Note') return false
  if (kind === 'Quote') return role === 'manager' || role === 'sales'
  return role !== 'finance'
}
export function visible(i: Item, now: number) {
  return !i.done && i.snooze <= now && i.kind !== 'Note' && i.due < byTomorrow(now)
}
export function chaseable(i: Item, now: number) {
  return (
    i.kind === 'Invoice' &&
    !i.done &&
    !i.blocked &&
    !!i.balance &&
    i.snooze <= now &&
    i.hold !== 'dispute' &&
    !(i.hold === 'promise' && (!i.promise || i.promise > now))
  )
}
export function overdue(b: Bill, now: number) {
  return b.status === 'open' && b.remaining > 0 && b.due > 0 && b.due < now
}
export function reminder(b: Bill, now: number) {
  if (!overdue(b, now) || b.disputed || b.error || b.refundPending || b.refunded || !b.number)
    return null
  return invoiceText(b)
}
export function suggest(text: string, people: Person[]) {
  const words = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKC')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  const tokens = new Set(words(text))
  return people
    .filter((p) => words(p.name).some((s) => s.length > 1 && tokens.has(s)))
    .map((p) => p.id)
}
export function proposedTime(text: string, now: number) {
  const date =
    text.match(/\b20\d\d-\d\d-\d\d\b/)?.[0] ??
    reminderDate(new Date(now).toISOString(), /\btomorrow\b/i.test(text) ? 1 : 0)
  const time = text.match(
    /\b(?:at\s+)?(\d{1,2})(?::(\d\d))?\s*(am|pm)\b|\bat\s+(\d{1,2})(?::(\d\d))?\b/i,
  )
  if (!time) return date + 'T09:00'
  const hh = time[3] ? (Number(time[1]) % 12) + (/pm/i.test(time[3]) ? 12 : 0) : Number(time[4])
  const candidate = date + 'T' + String(hh).padStart(2, '0') + ':' + (time[2] ?? time[5] ?? '00')
  return instant(candidate) === null ? '' : candidate
}
