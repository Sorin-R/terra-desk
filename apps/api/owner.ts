import { TOTP } from 'otpauth'
import { pool, role, transaction } from '../../packages/database/runtime.ts'
import { encrypt } from '../../packages/database/capture.ts'
import { browserEnabled, credentials, protectLogin } from './browser-login.ts'
import { vps } from './deployment.ts'

// Called by scripts/vps.sh over stdin only. Never log input, environment or errors with SQL data.
async function run() {
  if (role !== 'api' || !vps) throw Error()
  if (process.argv[2] === 'status') {
    console.log((await browserEnabled(pool)) ? 'browser' : 'tunnel')
    return
  }
  const reset = process.argv[2] === 'reset-owner'
  if (!reset && process.argv[2] !== 'owner') throw Error()
  let text = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    text += chunk
    if (text.length > 2048) throw Error()
  }
  const [email, password, secret, otp] = text.split('\n')
  const parsed = credentials.safeParse({ email, password, otp })
  if (!parsed.success || !secret || !/^[A-Z2-7]{32}$/.test(secret)) {
    console.error('Enter a valid email, a password of 15 to 256 characters and six digits.')
    process.exitCode = 1
    return
  }
  const timestamp = Date.now()
  if (new TOTP({ secret }).validate({ token: parsed.data.otp, window: 1, timestamp }) !== 0) {
    console.error(
      'Authenticator code did not match the current time. No changes saved. Restart setup with a new key.',
    )
    process.exitCode = 1
    return
  }
  const login = await protectLogin(parsed.data)
  await transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:owner'))")
    const args = [encrypt(secret, 'mfa'), Math.floor(timestamp / 30000), login]
    const saved = await db.query(
      reset
        ? 'UPDATE owner_mfa SET secret=$1,last_counter=$2,browser_login=$3 WHERE id=true'
        : 'INSERT INTO owner_mfa(id,secret,last_counter,browser_login) VALUES(true,$1,$2,$3) ON CONFLICT(id) DO NOTHING',
      args,
    )
    if (!saved.rowCount) throw Error()
    await db.query('DELETE FROM sessions')
    await db.query('DELETE FROM team_sessions')
    await db.query('DELETE FROM access_codes')
  })
  console.log('Owner saved. Previous sessions and access codes were revoked.')
}
try {
  await run()
} catch {
  console.error(
    'Owner setup failed. Check the VPS status and whether the owner was already enrolled.',
  )
  process.exitCode = 1
} finally {
  await pool.end()
}
