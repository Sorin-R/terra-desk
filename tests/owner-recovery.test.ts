import { createHash, randomBytes } from 'node:crypto'
import { Secret, TOTP } from 'otpauth'
import { expect, it, vi } from 'vitest'
import {
  enrolment,
  issueRecoveryCode,
  protectLogin,
  recovery,
  resetPassword,
} from '../apps/api/browser-login.ts'

// Never load server keys. The browser-owner harness also exercises the actual encrypted database.
vi.mock('../packages/database/capture.ts', () => ({
  encrypt: (text: string) => Buffer.from(text),
  decrypt: (data: Buffer) => data.toString(),
}))

const email = 'owner@example.test'
const password = randomBytes(24).toString('hex')
const secret = new Secret({ size: 20 })
const otp = () => new TOTP({ secret }).generate()
const code = () => randomBytes(32).toString('base64url')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

function owner(login: Buffer, claim = true) {
  const calls: string[] = []
  const query = vi.fn().mockImplementation(async (sql: string, args: unknown[]) => {
    calls.push(sql)
    if (sql.startsWith('SELECT browser_login'))
      return { rows: [{ browser_login: login, secret: Buffer.from(secret.base32) }] }
    if (sql.startsWith('UPDATE owner_mfa')) {
      expect(sql).toContain('last_counter<$1 AND browser_login=$2 AND secret=$3')
      expect(args[1]).toBe(login)
      expect(args[2]).toEqual(Buffer.from(secret.base32))
      return { rowCount: claim ? 1 : 0 }
    }
    return { rowCount: 1 }
  })
  const updated = () => {
    const row = query.mock.calls.find(([sql]) => sql.startsWith('UPDATE owner_mfa'))
    return JSON.parse(row![1][3].toString()) as Record<string, string>
  }
  return { query, calls, updated }
}

function saved(value?: string) {
  return Buffer.from(
    JSON.stringify({
      email,
      digest: digest('old'),
      salt: 'old',
      ...(value && { recoveryDigest: digest(value) }),
    }),
  )
}

it('requires an owner email, valid password, single-use code and six-digit OTP', () => {
  const request = { email: email.toUpperCase(), password, otp: otp(), code: code() }
  expect(recovery.parse(request).email).toBe(email)
  for (const invalid of [
    { otp: '' },
    { otp: '1234567' },
    { password: 'short' },
    { password: ' '.repeat(20) },
    { code: 'a'.repeat(42) },
    { code: '/'.repeat(43) },
    { email: '' },
    { remember: true },
  ])
    expect(recovery.safeParse({ ...request, ...invalid }).success).toBe(false)
  expect(enrolment.safeParse(request).success).toBe(false)
})

it('adds only a recovery digest to a legacy owner and keeps existing sessions', async () => {
  const input = { email, password, otp: otp() }
  const login = await protectLogin(input)
  const db = owner(login)
  const issued = await issueRecoveryCode(db, input)
  expect(issued).toMatch(/^[a-zA-Z0-9_-]{43}$/)
  expect(db.updated()).toEqual({ ...JSON.parse(login.toString()), recoveryDigest: digest(issued!) })
  expect(db.calls.some((sql) => sql.startsWith('DELETE'))).toBe(false)
}, 30000)

it('rejects an invalid current password before changing the recovery code', async () => {
  const input = { email, password, otp: otp() }
  const db = owner(await protectLogin(input))
  expect(await issueRecoveryCode(db, { ...input, password: password + 'wrong' })).toBeNull()
  expect(db.calls).toHaveLength(1)
}, 30000)

it('rejects missing enrolment, wrong email, incorrect code and missing MFA before writing', async () => {
  const request = { email, password, otp: otp(), code: code() }
  for (const [record, input] of [
    [saved(), request],
    [saved(request.code), { ...request, email: 'other@example.test' }],
    [saved(code()), request],
    [saved(request.code), { ...request, otp: '' }],
  ] as const) {
    const db = owner(record)
    expect(await resetPassword(db, input)).toBe(false)
    expect(db.calls).toHaveLength(1)
  }
})

it('uses a single conditional claim before revoking sessions and terminal access codes', async () => {
  const input = { email, password, otp: otp(), code: code() }
  const db = owner(saved(input.code))
  const results = await Promise.all([resetPassword(db, input), resetPassword(db, input)])
  expect(results).toEqual([true, false])
  expect(db.updated().email).toBe(email)
  expect(db.updated().salt).not.toBe('old')
  expect(db.updated().digest).not.toBe(digest('old'))
  expect(db.updated()).not.toHaveProperty('recoveryDigest')
  expect(db.calls[1]).toContain('pg_advisory_xact_lock')
  expect(db.calls.slice(-3)).toEqual([
    'DELETE FROM sessions',
    'DELETE FROM team_sessions',
    'DELETE FROM access_codes',
  ])
}, 30000)

it('leaves sessions intact if a concurrent rotation or consumed OTP wins the claim', async () => {
  const input = { email, password, otp: otp(), code: code() }
  const db = owner(saved(input.code), false)
  expect(await resetPassword(db, input)).toBe(false)
  expect(db.calls.some((sql) => sql.startsWith('DELETE'))).toBe(false)
}, 30000)
