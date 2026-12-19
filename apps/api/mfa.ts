import { TOTP, Secret } from 'otpauth'
import { createInterface } from 'node:readline/promises'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { encrypt } from '../../packages/database/capture.ts'
if ((await pool.query('SELECT 1 FROM owner_mfa')).rowCount)
  throw Error('Owner MFA is already enabled')
const secret = new Secret({ size: 20 })
const prompt = createInterface({ input: process.stdin, output: process.stdout })
console.log(
  'Add this time-based key to your authenticator for Terra Desk Local. Keep it private.\n' +
    secret.base32,
)
const token = await prompt.question(
  'Enter the six digits to enable MFA and close all sessions, or Enter to cancel: ',
)
prompt.close()
if (new TOTP({ secret }).validate({ token }) === 0) {
  await transaction(async (db) => {
    await db.query('INSERT INTO owner_mfa(id,secret,last_counter) VALUES(true,$1,$2)', [
      encrypt(secret.base32, 'mfa'),
      Math.floor(Date.now() / 30000),
    ])
    await db.query('DELETE FROM sessions')
    await db.query('DELETE FROM access_codes')
  })
  console.log('MFA enabled. Wait for the next authenticator code before signing in.')
} else console.log('Not enabled.')
await pool.end()
