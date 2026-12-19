import { DateTime } from 'luxon'
import type { Case } from '../../packages/contracts/index.ts'
export const zone = 'Europe/London'
export function date(value: string, kind: 'heading' | 'full' | 'short' = 'full') {
  return DateTime.fromISO(value, { zone })
    .setLocale('en-GB')
    .toFormat(
      kind === 'heading'
        ? 'cccc, d LLLL yyyy'
        : kind === 'full'
          ? 'ccc d LLL, HH:mm'
          : 'd LLL, HH:mm',
    )
}
export const outstanding = (item: Case) =>
  !item.manual && item.delivery !== 'accepted' && item.review !== 'rejected'
export const urgency = (item: Case, now = Date.now()) =>
  !outstanding(item)
    ? item.manual
      ? 'Replied'
      : item.delivery === 'accepted'
        ? 'Captured'
        : 'Rejected'
    : now >= Date.parse(item.due)
      ? 'Overdue'
      : now >= Date.parse(item.warning)
        ? 'Due soon'
        : 'On track'
export const periods = ['Day', 'Week', 'Month'] as const
export type Period = (typeof periods)[number]
export function activity(cases: Case[], period: Period, now = Date.now()) {
  const today = DateTime.fromMillis(now, { zone }).startOf('day')
  const day = period === 'Day'
  const start = day ? today : today.minus({ days: period === 'Week' ? 6 : 29 })
  const steps = day ? 8 : period === 'Week' ? 7 : 10
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const boundary = day
      ? i === steps
        ? today.plus({ days: 1 })
        : start.set({ hour: i * 3 })
      : start.plus({ days: i * (period === 'Week' ? 1 : 3) })
    return {
      time: boundary.toMillis(),
      label: day
        ? i === steps
          ? '24:00'
          : boundary.toFormat('HH:mm')
        : i === 0
          ? 'Start'
          : boundary.minus({ days: 1 }).toFormat('d LLL'),
      count: 0,
    }
  })
  for (const item of cases) {
    const value = Date.parse(item.received)
    if (value < start.toMillis() || value > now) continue
    const bin = points.find((point) => point.time > value)
    if (bin) bin.count++
  }
  let total = 0
  return points.map((p) => ({ ...p, total: (total += p.count) }))
}
export function contacts(cases: Case[]) {
  const grouped = new Map<string, Case[]>()
  for (const item of cases) {
    const key = item.info.email.toLowerCase() || item.id
    const group = grouped.get(key) ?? []
    group.push(item)
    grouped.set(key, group)
  }
  return [...grouped.values()]
}
