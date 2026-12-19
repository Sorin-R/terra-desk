import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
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
async function derive(password: string, salt: string) {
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
// Bound scrypt memory, including simultaneous requests behind the same proxy.
let busy = false
export async function verifyOwner(db: PoolClient, input: Login) {
  if (busy) return false
  busy = true
  try {
    const {
      rows: [row],
    } = await db.query('SELECT browser_login,secret FROM owner_mfa WHERE browser_login IS NOT NULL')
    if (!row) return false
    const { email, salt, digest } = JSON.parse(decrypt(row.browser_login, 'browser-owner-v1'))
    const computed = await derive(input.password, salt)
    if (!timingSafeEqual(computed, Buffer.from(digest, 'hex')) || input.email !== email)
      return false
    const timestamp = Date.now()
    const delta = new TOTP({ secret: decrypt(row.secret, 'mfa') }).validate({
      token: input.otp,
      timestamp,
      window: 1,
    })
    if (delta === null) return false
    const counter = Math.floor(timestamp / 30000) + delta
    // Reject a reused code or a credential rotation during verification.
    return !!(
      await db.query(
        'UPDATE owner_mfa SET last_counter=$1 WHERE last_counter<$1 AND browser_login=$2 AND secret=$3',
        [counter, row.browser_login, row.secret],
      )
    ).rowCount
  } finally {
    busy = false
  }
}
