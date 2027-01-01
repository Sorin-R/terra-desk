import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { TOTP } from 'otpauth'
import { z } from 'zod'
import type { PoolClient } from 'pg'
import { encrypt, decrypt } from '../../packages/database/capture.ts'

export const browserHost = z.hostname().parse(process.env.DESK_DOMAIN ?? 'desk.example.test')
export const credentials = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(15)
    .max(256)
    .refine((v) => v.trim().length > 0),
  otp: z.string().regex(/^\d{6}$/),
  remember: z.boolean().optional(),
})
type Login = z.infer<typeof credentials>
export async function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  )
}
export async function protectLogin({ email, password }: Login) {
  const salt = randomBytes(24).toString('hex')
  const digest = (await derive(password, salt)).toString('hex')
  return encrypt(JSON.stringify({ email, salt, digest }), 'browser-owner-v1')
}
export async function browserEnabled(db: Pick<PoolClient, 'query'>) {
  return !!(await db.query('SELECT 1 FROM owner_mfa WHERE browser_login IS NOT NULL')).rowCount
}
export const enrolment = credentials.omit({ remember: true })
export const recovery = enrolment.extend({
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
})

type Proof =
  { action: 'login' | 'issue'; input: Login } | { action: 'reset'; input: z.infer<typeof recovery> }

type SavedLogin = { email: string; salt: string; digest: string; recoveryDigest?: string }

const digestCode = (code: string) => createHash('sha256').update(code).digest()

// Bound scrypt memory across login, code issuance and password replacement.
let busy = false
async function checkOwner(db: Pick<PoolClient, 'query'>, proof: Proof) {
  if (busy) return false
  busy = true
  try {
    const {
      rows: [row],
    } = await db.query<{ browser_login: Buffer; secret: Buffer }>(
      'SELECT browser_login,secret FROM owner_mfa WHERE browser_login IS NOT NULL',
    )
    if (!row) return false
    const saved: SavedLogin = JSON.parse(decrypt(row.browser_login, 'browser-owner-v1'))
    if (proof.action === 'reset') {
      // Always compare a full digest, even for owners who have not opted in.
      const expected = saved.recoveryDigest
        ? Buffer.from(saved.recoveryDigest, 'hex')
        : Buffer.alloc(32)
      if (!timingSafeEqual(digestCode(proof.input.code), expected) || !saved.recoveryDigest)
        return false
    } else {
      const computed = await derive(proof.input.password, saved.salt)
      if (!timingSafeEqual(computed, Buffer.from(saved.digest, 'hex'))) return false
    }
    if (proof.input.email !== saved.email) return false
    const timestamp = Date.now()
    const delta = new TOTP({ secret: decrypt(row.secret, 'mfa') }).validate({
      token: proof.input.otp,
      timestamp,
      window: 1,
    })
    if (delta === null) return false
    const counter = Math.floor(timestamp / 30000) + delta
    let next = row.browser_login
    let code: string | undefined
    if (proof.action === 'issue') {
      code = randomBytes(32).toString('base64url')
      saved.recoveryDigest = digestCode(code).toString('hex')
      next = encrypt(JSON.stringify(saved), 'browser-owner-v1')
    }
    if (proof.action === 'reset') {
      // A newly protected password contains no recovery digest. Serialise with
      // session rotation so an in-flight "remember me" cannot survive the reset.
      next = await protectLogin(proof.input)
      await lockOwner(db)
    }
    // One transaction consumes the OTP, changes the credential if requested
    // and rejects a concurrent code use, reissue or server-side owner reset.
    const changed = await db.query(
      'UPDATE owner_mfa SET last_counter=$1,browser_login=$4 WHERE last_counter<$1 AND browser_login=$2 AND secret=$3',
      [counter, row.browser_login, row.secret, next],
    )
    if (!changed.rowCount) return false
    if (proof.action === 'reset') {
      await db.query('DELETE FROM sessions')
      await db.query('DELETE FROM team_sessions')
      await db.query('DELETE FROM access_codes')
    }
    return code ?? true
  } finally {
    busy = false
  }
}

export function lockOwner(db: Pick<PoolClient, 'query'>) {
  return db.query("SELECT pg_advisory_xact_lock(hashtext('desk:owner'))")
}

export async function verifyOwner(db: PoolClient, input: Login) {
  return (await checkOwner(db, { action: 'login', input })) === true
}

export async function issueRecoveryCode(
  db: Pick<PoolClient, 'query'>,
  input: z.infer<typeof enrolment>,
) {
  const result = await checkOwner(db, { action: 'issue', input })
  return typeof result === 'string' ? result : null
}

export async function resetPassword(
  db: Pick<PoolClient, 'query'>,
  input: z.infer<typeof recovery>,
) {
  return (await checkOwner(db, { action: 'reset', input })) === true
}
