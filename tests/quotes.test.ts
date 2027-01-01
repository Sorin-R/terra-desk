import { describe, it, expect } from 'vitest'
import { initial } from '../packages/contracts/library.ts'
import {
  clientCommand,
  draftInput,
  expiresAt,
  maximum,
  priced,
  priceList,
  total,
  type Input,
} from '../packages/contracts/quotes.ts'
import { assemble, choices, localScope } from '../packages/workflows/quote-agent.ts'
import { cashRows, range, sumRows, sourceOf } from '../packages/contracts/performance.ts'
import type { Bill } from '../packages/contracts/billing.ts'
import type { Opportunity } from '../packages/contracts/sales.ts'

const config = {
  ...initial,
  products: initial.products.map((p) => ({
    ...p,
    enabled: true,
    price: p.id === 'web' ? '£1,200.10' : p.id === 'ai' ? 'GBP 250' : 'From £100',
  })),
}
const now = Date.parse('2026-05-10T00:00:00Z')
const client = 'be147a36-6159-4a90-9b9e-1e9c95870a11'
const input: Input = {
  title: 'Shop website',
  recipient: 'Robin',
  email: 'robin@example.test',
  expires: '2026-05-31',
  scope: 'Design and build the site.',
  source: null,
  lines: [
    { product: 'web', quantity: 2, optional: false },
    { product: 'ai', quantity: 1, optional: true },
  ],
  deposit: { mode: 'sandbox', client, amount: 30000 },
}
describe('Catalogue quote', () => {
  it('computes whole pence from fixed prices and selected extras', () => {
    const lines = priced(input, config, now)
    expect(priceList(config)).toHaveLength(2)
    expect(total(lines, [])).toBe(240020)
    expect(total(lines, ['ai'])).toBe(265020)
    expect(maximum(lines)).toBe(265020)
    for (const extras of [['ai', 'ai'], ['web'], ['alien']])
      expect(() => total(lines, extras)).toThrow()
  })
  it('rejects discounts and invented unit prices at the input boundary', () => {
    for (const v of [
      { ...input, discount: 10 },
      { ...input, lines: [{ ...input.lines[0], price: 0 }] },
    ])
      expect(draftInput.safeParse(v).success).toBe(false)
    for (const scope of ['Deposit £9', '15% off', 'offer a discount', 'cost is 100'])
      expect(() => priced({ ...input, scope }, config, now)).toThrow()
  })
  it('checks pricing policy, catalogue availability, quantity and the base deposit', () => {
    for (const pricing of ['disabled', 'catalogue'] as const)
      expect(() => priced(input, { ...config, sales: { ...config.sales, pricing } }, now)).toThrow()
    for (const lines of [
      input.lines.slice(1),
      [input.lines[0]!, input.lines[0]!],
      [{ ...input.lines[0]!, product: 'other' }],
      [{ ...input.lines[0]!, quantity: 9999 }],
    ])
      expect(() => priced({ ...input, lines }, config, now)).toThrow()
    expect(() =>
      priced({ ...input, deposit: { mode: 'live', client, amount: 240000 } }, config, now),
    ).toThrow()
  })
  it('expires at the end of the UK day including clock changes', () => {
    expect(expiresAt('2026-03-29')).toBe(Date.parse('2026-03-29T23:00Z'))
    expect(expiresAt('2026-10-25')).toBe(Date.parse('2026-10-26T00:00Z'))
    expect(() => priced(input, config, expiresAt(input.expires))).toThrow()
  })
  it('requires affirmative decisions and excludes owner fields', () => {
    const accept = {
      op: 'accept',
      token: 'f'.repeat(64),
      extras: [],
      name: 'Robin',
      total: 240020,
      confirmed: true,
    }
    expect(clientCommand.safeParse(accept).success).toBe(true)
    for (const patch of [
      { confirmed: false },
      { business: 'other' },
      { version: 2 },
      { name: '' },
      { token: 'short' },
      { deposit: 100 },
    ])
      expect(clientCommand.safeParse({ ...accept, ...patch }).success).toBe(false)
  })
  it('limits AI proposals to unique catalogue references and approved missing inputs', () => {
    const a = { required: ['web'], extras: ['ai'], missing: ['Deadline'] as ['Deadline'] }
    expect(assemble(config, a, 'AI').lines[1]?.optional).toBe(true)
    expect(choices.safeParse({ ...a, price: 1 }).success).toBe(false)
    expect(choices.safeParse({ ...a, missing: ['£1 deposit'] }).success).toBe(false)
    for (const extras of [['web'], ['other']])
      expect(() => assemble(config, { ...a, extras }, 'AI')).toThrow()
  })
  it('works without a provider and flags missing information', () => {
    const a = localScope(config, 'I need a new website')
    expect(a.lines[0]?.product).toBe('web')
    expect(a.missing).toContain('Deadline')
    expect(localScope(config, 'hello').lines).toEqual([])
  })
})
describe('Business performance', () => {
  const include = range({ mode: 'sandbox', from: '2026-06-01', to: '2026-06-30' })
  const payment = Date.parse('2026-06-01T00:30Z'),
    later = Date.parse('2026-06-30T23:00Z')
  const bill = {
    number: 'SB-1',
    id: 'invoice',
    paid: 30000,
    paidAt: payment,
    refunded: 5000,
    movements: [
      { at: payment, amount: 30000, reference: 'pay' },
      { at: later, amount: -5000, reference: 'refund' },
    ],
  } as Bill
  it('assigns a refund to its own UK day, even across reporting periods', () => {
    expect(sumRows(cashRows([bill], include).cash)).toBe(30000)
    expect(sumRows(cashRows([bill], (t) => !include(t)).cash)).toBe(-5000)
    expect(sumRows(cashRows([bill], () => true).cash)).toBe(25000)
  })
  it('never infers cash from an unpaid invoice or undated refund', () => {
    expect(
      cashRows([{ ...bill, paid: 0, paidAt: 0, refunded: 0, movements: [] }], include).cash,
    ).toEqual([])
    const legacy = cashRows([{ ...bill, movements: [] }], include)
    expect(legacy.incomplete).toBe(1)
    expect(sumRows(legacy.cash)).toBe(30000)
  })
  it('preserves manual, social and web sources', () => {
    expect(sourceOf({ manual: true } as Opportunity)).toBe('Manual')
    expect(sourceOf({ social: true, accountLabel: 'Instagram' } as Opportunity)).toBe('Instagram')
    expect(sourceOf({ source: 'chat', channel: 'email' } as Opportunity)).toBe('Website chat')
  })
})
