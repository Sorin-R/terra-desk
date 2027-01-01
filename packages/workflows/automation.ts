import { DateTime } from 'luxon'
import { type Rule, type Schedule, type Trigger, type Preview } from '../contracts/automation.ts'
import type { Bill } from '../contracts/billing.ts'
export type Signal = {
  currency?: import('../contracts/region.ts').Currency
  trigger: Trigger
  key: string
  label: string
  at: number
  stop?: string | undefined
}
export function match(rule: Rule, s: Signal): Preview | null {
  if (
    (rule.trigger === 'Payment received' &&
      rule.currency &&
      rule.currency !== (s.currency ?? 'GBP')) ||
    rule.trigger !== s.trigger ||
    !s.label.toLowerCase().includes(rule.contains.toLowerCase())
  )
    return null
  return {
    title: rule.title + ' · ' + s.label,
    due: s.at + rule.hours * 3600000,
    reason:
      s.trigger +
      (s.currency ? ' · ' + s.currency : '') +
      ' · ' +
      (rule.contains ? 'matched “' + rule.contains + '”' : 'all records') +
      ' · ' +
      rule.hours +
      'h delay',
  }
}
export function paid(b: Bill) {
  return (
    b.status === 'paid' &&
    b.paid > 0 &&
    b.remaining === 0 &&
    b.paidAt > 0 &&
    !b.error &&
    !b.failed &&
    !b.refunded &&
    !b.disputed &&
    !b.refundPending
  )
}
// Always project from the original date. Adding one month to February's shortened
// date would otherwise permanently shift a 31st or a leap-day anniversary.
export function occurrence(
  s: Pick<Schedule, 'first' | 'months' | 'end'>,
  day: string,
  after = false,
) {
  const first = DateTime.fromISO(s.first, { zone: 'Europe/London' }),
    limit = DateTime.fromISO(day, { zone: 'Europe/London' })
  const distance = (limit.year - first.year) * 12 + limit.month - first.month
  let n = Math.max(0, Math.floor(distance / s.months))
  const date = () => first.plus({ months: n * s.months }).toISODate()!
  if (date() < day || (after && date() === day)) n++
  const next = date()
  return (s.end && next > s.end) || next > '2099-12-31' ? null : next
}
export function dueOccurrence(s: Schedule, today: string) {
  if (s.state !== 'Active' || !s.next || s.next > today || (s.end && today > s.end)) return null
  const target = occurrence(s, today)
  if (target === today) return today
  // Coalesce a period of downtime to the latest due occurrence.
  const first = DateTime.fromISO(s.first, { zone: 'Europe/London' }),
    now = DateTime.fromISO(today, { zone: 'Europe/London' })
  let n = Math.floor(((now.year - first.year) * 12 + now.month - first.month) / s.months)
  const date = () => first.plus({ months: n * s.months }).toISODate()!
  if (date() > today) n--
  return date()
}
