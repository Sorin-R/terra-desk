import { describe, it, expect } from 'vitest'
import { standard } from '../packages/contracts/shared.ts'
import type { Article } from '../packages/contracts/support.ts'
import { turn, reply, practise, staffed } from '../packages/workflows/phone.ts'
const now = Date.parse('2026-06-01T08:00Z')
const faq: Article = {
  id: 'a',
  kind: 'FAQ',
  audience: 'Customers',
  question: 'Where is the office?',
  title: 'Directions',
  answer: 'Oak & Pine Court',
  expires: '2026-06-02',
  until: now + 86400000,
  approved: true,
}
const ctx = { open: true, staff: true, sources: [faq], now }
const say = (SpeechResult: string, Confidence = '0.9', sources: Article[] = [faq]) =>
  turn('speech', { SpeechResult, Confidence }, { ...ctx, sources })
describe('Telephone receptionist', () => {
  it('uses local UK time, working days, closures and an exclusive closing time', () => {
    expect(staffed(standard, now)).toBe(true)
    expect(staffed(standard, now - 1)).toBe(false)
    expect(staffed(standard, now + 8 * 3600000)).toBe(false)
    expect(staffed(standard, now - 86400000)).toBe(false)
    expect(staffed({ ...standard, holidays: ['2026-06-01'] }, now)).toBe(false)
  })
  it('discloses before speech and accepts no speech without consent', () => {
    const start = reply(turn('start', {}, ctx), 'https://example.org/', '')
    expect(start).toContain('Twilio transcribing')
    expect(start.indexOf('</Say>')).toBeLessThan(start.indexOf('<Gather'))
    const confirmation = reply(turn('menu', { Digits: '2' }, ctx), 'https://example.org/', '')
    expect(confirmation.indexOf('seven days')).toBeLessThan(confirmation.indexOf('<Gather'))
    expect(start).not.toMatch(/Record|speech dtmf/)
    expect(turn('menu', { SpeechResult: 'yes' }, ctx).next).toBe('end')
    expect(turn('menu', { Digits: '1' }, ctx).next).toBe('speech')
    expect(turn('menu', { Digits: '2' }, ctx).next).toBe('confirm')
    expect(turn('confirm', { Digits: '1' }, ctx).next).toBe('end')
  })
  it('reads one authorised answer verbatim with XML escaping', () => {
    const result = say(faq.question)
    expect(reply(result, 'https://example.org/', '')).toContain('Oak &amp; Pine Court')
    expect(result.note?.uncertain).toBe(false)
  })
  it('declines ambiguous, expired, private, unapproved or risky answers', () => {
    for (const sources of [
      [faq, faq],
      [{ ...faq, until: now }],
      [{ ...faq, approved: false }],
      [{ ...faq, audience: 'Staff' as const }],
      [{ ...faq, kind: 'Policy' as const }],
      [{ ...faq, answer: 'Appointment confirmed' }],
      [{ ...faq, answer: '<Dial>123</Dial>' }],
    ]) {
      expect(say(faq.question, '1', sources).note?.uncertain).toBe(true)
    }
  })
  it.each(['', '0.84', '-1', 'NaN', '1.2', 'Infinity'])(
    'requires human review for confidence %s',
    (confidence) => {
      const result = say(faq.question, confidence)
      expect(result.say).not.toContain('Oak')
      expect(result.note?.uncertain).toBe(true)
    },
  )
  it('never reads back caller input or claims an appointment', () => {
    const request = 'Book an appointment tomorrow <Dial>now</Dial>'
    const result = say(request)
    expect(result.note?.topic).toBe('Appointment enquiry')
    expect(result.say).not.toMatch(/tomorrow|confirmed|<Dial>/)
    expect(say('I need a quote').note?.topic).toBe('Potential lead')
    expect(say('My order is broken').note?.topic).toBe('Support request')
  })
  it('drops obvious sensitive details and redirects emergency language', () => {
    for (const s of ['My PIN is 1234', 'Call 123 456', 'email me@example.org', 'x'.repeat(401)])
      expect(say(s).note?.words).toBe('')
    expect(say('I need an emergency appointment')).toMatchObject({ next: 'end', note: null })
    expect(say('emergency').say).toContain('local emergency services')
  })
  it('restricts transfers to a staffed line and handles missed calls', () => {
    expect(say('Speak to a person').next).toBe('transfer')
    for (const flags of [{ staff: false }, { open: false }]) {
      expect(turn('menu', { Digits: '0' }, { ...ctx, ...flags }).next).toBe('confirm')
    }
    expect(turn('transfer', { DialCallStatus: 'completed' }, ctx).next).toBe('end')
    for (const DialCallStatus of ['failed', 'busy', 'no-answer', 'canceled', ''])
      expect(turn('transfer', { DialCallStatus }, ctx).next).toBe('confirm')
  })
  it('rehearses a refusal, callback and handover without any side effects', () => {
    const a = {
      op: 'preview',
      entry: '0',
      open: false,
      staff: true,
      speech: '',
      confidence: null,
      connected: true,
      confirm: false,
      faqs: [],
    } as const
    expect(practise({ ...a, faqs: [] }, [], now).callback).toBe(false)
    expect(practise({ ...a, faqs: [], confirm: true }, [], now).callback).toBe(true)
    expect(practise({ ...a, faqs: [], open: true, confirm: true }, [], now).callback).toBe(false)
  })
})
