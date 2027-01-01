import { DateTime, IANAZone } from 'luxon'
import { z } from 'zod'
import { modes } from './billing.ts'
export const schedulePath = '/v1/agent/visits',
  bookingPath = schedulePath + '/booking',
  jobsPath = '/v1/agent/jobs'
export const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\p{Cc}]+$/u)
export const member = z.union([z.literal('owner'), z.uuid()])
export const zone = z
  .string()
  .max(72)
  .refine((v) => IANAZone.isValidZone(v))
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const windowFields = {
  zone,
  from: z.iso.date(),
  to: z.iso.date(),
  start: clock,
  end: clock,
  duration: z.int().min(15).max(480),
  buffer: z.int().min(0).max(120),
}
export const invitation = z.strictObject({
  ...windowFields,
  person: member,
  title: label,
  name: label,
  email: z.email().max(254),
  sender: z.union([z.literal(''), z.uuid()]),
})
export type Invite = z.infer<typeof invitation>
export const google = z.strictObject({
  client: label,
  secret: z.string().trim().min(1).max(512),
  refresh: z.string().trim().min(10).max(4096),
  calendar: label,
})
export type Google = z.infer<typeof google>
const revision = { id: z.uuid(), version: z.int().positive() }
export const scheduleCommand = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('invite'), input: invitation }),
  z.strictObject({ op: z.literal('calendar'), person: member, google: google.nullable() }),
  z.strictObject({ op: z.literal('cancel'), ...revision }),
  z.strictObject({
    op: z.literal('deposit'),
    ...revision,
    mode: modes,
    client: z.uuid(),
    total: z.int().max(99999999),
    amount: z.int().min(30),
    confirmed: z.literal(true),
  }),
])
const opaque = { token: z.string().regex(/^[a-f0-9]{64}$/) }
const current = { ...opaque, version: revision.version }
export const bookingCommand = z.discriminatedUnion('op', [
  z.strictObject({ ...opaque, op: z.literal('view') }),
  z.strictObject({
    ...current,
    op: z.literal('book'),
    at: z.int().positive(),
    zone,
    notify: z.boolean(),
  }),
  z.strictObject({ ...current, op: z.literal('cancel') }),
  z.strictObject({ ...current, op: z.literal('wait'), zone, notify: z.boolean() }),
  z.strictObject({ ...current, op: z.literal('mute') }),
])
export type VisitState = 'Invited' | 'Waiting' | 'Booked' | 'Cancelled'
export type Details = {
  input: Invite
  token: string
  zone: string
  notify: boolean
  invoice: null | { id: string; mode: 'sandbox' | 'live'; amount: number }
  notice: string
}
export type Visit = { id: string; version: number; state: VisitState; at: number | null }
export type PublicVisit = Omit<Visit, 'id'> & {
  brand: string
  title: string
  zone: string
  duration: number
  times: number[]
  emailEnabled: boolean
  notify: boolean
  unavailable: boolean
  payment: string
  link: string
}
export type Member = { id: string; name: string }
export type Schedule = {
  members: Member[]
  senders: Member[]
  calendars: string[]
  clients: { id: string; name: string; email: string; mode: 'sandbox' | 'live' }[]
  visits: (Visit & Details & { payment: string })[]
}
export type Block = { start: number; end: number }
export function windowOf(i: Invite) {
  if (i.from < '2000-01-01' || i.to > '2099-12-31') return null
  const a = DateTime.fromISO(i.from, { zone: i.zone }),
    b = DateTime.fromISO(i.to, { zone: i.zone })
  if (!a.isValid || !b.isValid || b < a || b.diff(a, 'days').days > 20 || i.end <= i.start)
    return null
  return { start: a.minus({ days: 1 }).toMillis(), end: b.plus({ days: 2 }).toMillis() }
}
// Keep absolute instants throughout. Skip gaps and repeated wall-clock starts.
export function slots(i: Invite, blocks: Block[], now = Date.now()) {
  const list: number[] = []
  if (!windowOf(i)) return list
  const pad = i.buffer * 60000
  for (
    let day = DateTime.fromISO(i.from, { zone: i.zone });
    day.toISODate()! <= i.to;
    day = day.plus({ days: 1 })
  ) {
    const stamp = day.toISODate() + 'T'
    const first = DateTime.fromISO(stamp + i.start, { zone: i.zone }),
      last = DateTime.fromISO(stamp + i.end, { zone: i.zone })
    if (first.toFormat('HH:mm') !== i.start || last.toFormat('HH:mm') !== i.end) continue
    for (
      let t = first;
      t.plus({ minutes: i.duration }) <= last;
      t = t.plus({ minutes: i.duration })
    ) {
      const start = t.toMillis(),
        end = start + i.duration * 60000
      if (
        start <= now ||
        t.getPossibleOffsets().length !== 1 ||
        t.offset !== t.plus({ minutes: i.duration }).offset
      )
        continue
      if (!blocks.some((b) => start - pad < b.end && end + pad > b.start)) list.push(start)
    }
  }
  return list
}
export function display(at: number, zone: string) {
  return DateTime.fromMillis(at, { zone })
    .setLocale('en-GB')
    .toFormat('ccc d LLL yyyy · HH:mm ZZZZ')
}
export function notices(at: number, enabled: boolean, now = Date.now()) {
  if (!enabled || at <= now) return []
  return [
    { kind: 'Confirmation', due: now },
    ...(at - now > 86400000 ? [{ kind: 'Reminder', due: at - 86400000 }] : []),
  ]
}
