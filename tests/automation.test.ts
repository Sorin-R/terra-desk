import { describe, it, expect } from 'vitest'
import { occurrence, dueOccurrence, paid, match } from '../packages/workflows/automation.ts'
import {
  request,
  kits,
  industries,
  rule,
  schedule,
  type Schedule,
} from '../packages/contracts/automation.ts'
import { jobInput } from '../packages/contracts/jobs.ts'
import { portalCommand } from '../packages/contracts/support.ts'
import type { Bill } from '../packages/contracts/billing.ts'
const id = 'bfb56568-1f28-47c1-b43c-399027a4b368'
const plan: Schedule = {
  first: '2027-01-31',
  next: '2027-01-31',
  months: 1,
  end: null,
  id,
  kind: 'Repeat job',
  title: 'Test',
  industry: null,
  state: 'Active',
}
describe('Repeat work', () => {
  it.each([
    ['2027-01-31', '2027-02-28'],
    ['2027-02-28', '2027-03-31'],
    ['2027-03-31', '2027-04-30'],
    ['2027-12-31', '2028-01-31'],
    ['2028-01-31', '2028-02-29'],
  ])('anchors the next visit after %s', (day, expected) =>
    expect(occurrence(plan, day, true)).toBe(expected),
  )
  it('preserves a leap-day anniversary', () => {
    const p = { ...plan, first: '2028-02-29', months: 12 as const }
    expect(occurrence(p, '2029-01-01')).toBe('2029-02-28')
    expect(occurrence(p, '2031-03-01')).toBe('2032-02-29')
  })
  it('skips missed dates on resume and coalesces downtime on active contracts', () => {
    expect(occurrence(plan, '2027-06-01')).toBe('2027-06-30')
    expect(dueOccurrence(plan, '2027-06-01')).toBe('2027-05-31')
    expect(dueOccurrence(plan, '2027-06-30')).toBe('2027-06-30')
    expect(dueOccurrence({ ...plan, end: '2027-05-31' }, '2027-06-01')).toBeNull()
    expect(dueOccurrence({ ...plan, state: 'Paused' }, '2027-06-30')).toBeNull()
    expect(dueOccurrence({ ...plan, state: 'Cancelled' }, '2027-06-30')).toBeNull()
    expect(dueOccurrence({ ...plan, next: '2027-07-31' }, '2027-06-30')).toBeNull()
  })
  it('rejects invalid end dates, billing and unknown options', () => {
    const s = {
      id,
      title: 'Test',
      kind: 'Contract review',
      first: plan.first,
      months: 3,
      end: null,
      industry: null,
    }
    expect(schedule.safeParse(s).success).toBe(true)
    for (const patch of [
      { first: '2027-02-29' },
      { end: '2027-01-01' },
      { months: 0 },
      { charge: true },
      { kind: 'Invoice' },
    ])
      expect(schedule.safeParse({ ...s, ...patch }).success).toBe(false)
  })
  it.each(industries)('provides a usable %s checklist without permissions', (industry) => {
    const k = kits[industry]
    expect(
      jobInput.safeParse({
        title: k.label,
        tasks: k.tasks,
        member: 'owner',
        site: null,
        due: plan.first,
        asset: '',
        access: '',
      }).success,
    ).toBe(true)
    expect(
      request.safeParse({
        revision: 0,
        command: { op: 'template', industry, apply: true, role: 'owner' },
      }).success,
    ).toBe(false)
  })
})
describe('Workflows', () => {
  it('matches literal text and delays the event, not the time of processing', () => {
    const r = rule.parse({ trigger: 'Quote idle', title: 'Call', hours: 2, contains: '[A]' })
    const signal = { trigger: r.trigger, at: 500, key: 'quote:key', label: 'Order [a]' }
    expect(match(r, signal)?.due).toBe(7200500)
    expect(match(r, { ...signal, label: 'A' })).toBeNull()
    expect(match(r, { ...signal, trigger: 'Job completed' })).toBeNull()
    for (const patch of [{ hours: -1 }, { hours: 0.5 }, { hours: 2161 }, { bill: true }])
      expect(rule.safeParse({ ...r, ...patch }).success).toBe(false)
  })
  it('requires a settled payment without a refund or dispute', () => {
    const b = { paid: 30000, remaining: 0, paidAt: 1, status: 'paid' } as Bill
    expect(paid(b)).toBe(true)
    for (const patch of [
      { status: 'open' },
      { paidAt: 0 },
      { paid: 0 },
      { remaining: 1 },
      { error: true },
      { disputed: true },
      { refunded: 1 },
      { refundPending: true },
    ])
      expect(paid({ ...b, ...patch })).toBe(false)
  })
  it('limits what a customer can submit', () => {
    const v = {
      op: 'feedback',
      token: 'a'.repeat(64),
      code: 'a'.repeat(16),
      id,
      score: 5,
      text: 'Good',
      complaint: false,
    }
    expect(portalCommand.safeParse(v).success).toBe(true)
    for (const patch of [
      { score: 0 },
      { score: 6 },
      { score: 2.5 },
      { text: 'x'.repeat(1201) },
      { resolved: true },
      { person: id },
    ])
      expect(portalCommand.safeParse({ ...v, ...patch }).success).toBe(false)
  })
})
