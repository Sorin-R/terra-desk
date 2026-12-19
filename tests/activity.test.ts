import { it, expect } from 'vitest'
import { activity, contacts, urgency } from '../apps/dashboard/activity.ts'
import type { Case } from '../packages/contracts/index.ts'
const fixture = (received: string, email = 'example@terra.test'): Case => ({
  id: received,
  source: 'form',
  received,
  warning: '2026-06-09T10:00Z',
  due: '2026-06-09T12:00Z',
  info: { name: 'Sample', email, subject: 'Site', details: 'Test', flags: [] },
})
it('uses London midnight, limits counts to the chosen period and excludes future events', () => {
  const now = Date.parse('2026-06-09T13:00Z')
  const cases = [
    '2026-06-02T22:59Z',
    '2026-06-02T23:00Z',
    '2026-06-08T23:00Z',
    '2026-06-10T00:00Z',
  ].map((t) => fixture(t))
  expect(activity(cases, 'Day', now).at(-1)?.total).toBe(1)
  expect(activity(cases, 'Week', now).at(-1)?.total).toBe(2)
  expect(activity(cases, 'Month', now).at(-1)?.total).toBe(3)
  expect(activity(cases, 'Week', now).at(-1)?.label).toBe('9 Jun')
})
it('keeps each case when the contact shares a mailbox', () => {
  const a = fixture('first'),
    b = fixture('second', 'EXAMPLE@terra.test')
  expect(contacts([a, b])).toEqual([[a, b]])
  expect(contacts([fixture('a', ''), fixture('b', '')])).toHaveLength(2)
})
it('moves a case to the next column at the exact deadline', () => {
  const item = fixture('2026-06-08T11:00Z')
  expect(urgency(item, Date.parse(item.warning) - 1)).toBe('On track')
  expect(urgency(item, Date.parse(item.warning))).toBe('Due soon')
  expect(urgency(item, Date.parse(item.due))).toBe('Overdue')
})
