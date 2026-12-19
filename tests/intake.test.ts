import { describe, it, expect } from 'vitest'
import { quote } from '../packages/contracts/index.ts'
import { deadline } from '../packages/workflows/deadline.ts'
import { signature, verify } from '../packages/workflows/signature.ts'
import { parseMail } from '../apps/intake/parse.ts'

describe('Quote form', () => {
  const base = {
    submissionId: '4d76fa15-2cae-42b7-a03b-11a86699c415',
    firstName: 'Amy',
    lastName: 'Reed',
    email: 'amy@example.org',
    details: 'Website request',
  }
  it('accepts a minimal quote', () => expect(quote.parse(base)).toEqual(base))
  it.each([
    { extra: 'script' },
    { firstName: 'A\r\nBcc:other' },
    { email: 'not-mail' },
    { details: ' ' },
    { details: 'x'.repeat(12001) },
    { submissionId: 'unknown' },
  ])('rejects invalid fields %#', (patch) =>
    expect(quote.safeParse({ ...base, ...patch }).success).toBe(false),
  )
  it('binds exact bytes, nonce and time', () => {
    const time = '1800000000',
      nonce = '0123456789abcdef',
      raw = Buffer.from('original'),
      now = 1800000000000
    const mac = signature('secret', time, nonce, raw)
    expect(verify('secret', time, nonce, raw, mac, now)).toBe(true)
    expect(verify('secret', time, nonce, Buffer.from('changed'), mac, now)).toBe(false)
    expect(verify('secret', time, nonce + 'x', raw, mac, now)).toBe(false)
    expect(verify('secret', time, nonce, raw, mac, now + 301000)).toBe(false)
    expect(verify('secret', time, nonce, raw, mac, now - 301000)).toBe(false)
  })
})
describe('London work calendar', () => {
  it('accounts for a weekend and DST', () =>
    expect(deadline(new Date('2026-03-27T15:00Z')).due.toISOString()).toBe(
      '2026-03-30T14:00:00.000Z',
    ))
  it('skips closures after hours', () =>
    expect(deadline(new Date('2026-12-24T22:00Z'), '2026-12-25,2026-12-28').due.toISOString()).toBe(
      '2026-12-29T17:00:00.000Z',
    ))
  it('warns after six working hours', () =>
    expect(deadline(new Date('2026-12-14T09:00Z')).warning.toISOString()).toBe(
      '2026-12-14T15:00:00.000Z',
    ))
})
it('reads MIME as text and flags a different reply address', async () => {
  const item = await parseMail(
    Buffer.from(
      [
        'From: Jo <jo@example.org>',
        'Reply-To: alternate@example.org',
        'Subject: Website',
        'Content-Type: text/html',
        '',
        '<b>Brief</b><script>secret()</script>',
      ].join('\r\n'),
    ),
  )
  expect(item.details).toContain('Brief')
  expect(item.details).not.toContain('<script>')
  expect(item.flags).toContain('Check reply address')
})
