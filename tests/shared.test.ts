import { describe, expect, it } from 'vitest'
import {
  alertFor,
  calendar,
  deadline,
  matches,
  order,
  presets,
  renderReply,
  sharedCommand,
  standard,
  validateSale,
  type Thread,
} from '../packages/contracts/shared.ts'
import { columns, parseCSV, portable } from '../packages/contracts/sheet.ts'

const id = '920de000-9094-44b3-a270-e046a568e422'
const at = (s: string) => Date.parse(s + 'Z')
describe('Shared inbox', () => {
  it('counts only time inside UK opening hours and skips a Monday holiday', () => {
    const c = { ...standard, holidays: ['2026-12-21'] }
    expect(deadline(at('2026-12-18T18:00'), 90, c)).toBe(at('2026-12-22T10:30'))
    expect(deadline(at('2026-12-18T16:30'), 90, c)).toBe(at('2026-12-22T10:00'))
    expect(calendar.safeParse({ ...c, end: '09:00' }).success).toBe(false)
  })
  it('uses the new London offset after clocks change', () => {
    expect(deadline(at('2027-03-26T18:00'), 60, standard)).toBe(at('2027-03-29T09:00'))
    expect(deadline(at('2026-10-23T17:00'), 60, standard)).toBe(at('2026-10-26T10:00'))
  })
  it('warns only for actionable replies and matches shared filters', () => {
    const t = {
      eligible: true,
      status: 'Open',
      due: new Date(2000).toISOString(),
      warning: 1000,
      tags: ['Gold'],
      priority: true,
    } as Thread
    expect([999, 1000, 2000].map((n) => alertFor(t, n))).toEqual(['', 'Due soon', 'Overdue'])
    expect(alertFor({ ...t, answered: true }, 3000)).toBe('')
    expect(alertFor({ ...t, status: 'Waiting for customer' }, 3000)).toBe('')
    const v = { name: 'Important', tag: 'gold', priority: true, status: 'All' } as const
    expect(matches(t, v)).toBe(true)
    expect(matches({ ...t, priority: false }, v)).toBe(false)
  })
  it('substitutes only approved, present values without expanding nested variables', () => {
    const v = { name: 'Robin', company: '', subject: 'Sign $&' }
    expect(renderReply('Hi {{name}}, re {{subject}}', v)).toBe('Hi Robin, re Sign $&')
    for (const s of ['{{company}}', '{{notes}}', '{{name}'])
      expect(() => renderReply(s, v)).toThrow()
    expect(() => renderReply('{{name}}', { ...v, name: '{{subject}}' })).toThrow()
  })
  it('rejects additional scope, send operations and arbitrary mention targets', () => {
    for (const a of [
      { op: 'start', id, business: 'other' },
      { op: 'send', id },
      { op: 'note', id, version: 0, text: 'note', mention: 'all' },
    ])
      expect(sharedCommand.safeParse(a).success).toBe(false)
  })
})
describe('Opportunities', () => {
  const sale = order.parse({
    person: id,
    title: 'Shop sign',
    value: 120,
    stage: 'new',
    remind: null,
    fields: [],
    reason: '',
    messages: [],
  })
  it('enforces customer or message and unique message links', () => {
    expect(validateSale(sale, presets.General!)).toBe('')
    expect(validateSale({ ...sale, person: null }, presets.General!)).toContain('customer')
    expect(validateSale({ ...sale, messages: [id, id] }, presets.General!)).toContain('once')
  })
  it('requires the configured details and a reason for loss', () => {
    const agency = presets.Agency!
    expect(validateSale(sale, agency)).toContain('Project brief')
    expect(validateSale(sale, presets.Repairs!)).toContain('Visit address')
    const lost = {
      ...sale,
      stage: 'lost' as const,
      fields: [{ name: 'Project brief', value: 'New lettering' }],
    }
    expect(validateSale(lost, agency)).toContain('reason')
    expect(validateSale({ ...lost, reason: 'Budget' }, agency)).toBe('')
    expect(columns('Deals', agency)).toContain('Field / Project brief')
  })
})
describe('Spreadsheet exchange', () => {
  it('preserves commas, quotes, line breaks and neutralises formulas', () => {
    const names = ['Name', 'Company', 'Details']
    expect(parseCSV(portable([names, ['Dale, Jo', '"Works"', 'a\nb']]))).toEqual([
      names,
      ['Dale, Jo', '"Works"', 'a\nb'],
    ])
    for (const text of ['=sum(A1)', ' +4', '-5', '@ref', '\t=cmd', '＝X'])
      expect(portable([[text]])).toContain("'" + text)
  })
  it('rejects malformed, empty and oversized files', () => {
    for (const file of [
      'a\n"unfinished',
      'a\n"x"oops',
      'a\n',
      'a\n' + 'b\n'.repeat(251),
      'a\n' + ','.repeat(50),
    ])
      expect(() => parseCSV(file)).toThrow()
  })
})
