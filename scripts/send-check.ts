import { readFileSync } from 'node:fs'
import { hostingerTransport } from '../packages/workflows/hostinger-smtp.ts'
import { deliverClaim } from '../packages/database/dashboard-mail.ts'
import { pool } from '../packages/database/runtime.ts'
import { deliveryCheck, messageId } from '../packages/workflows/delivery-check.ts'

const purpose = process.argv.includes('--sent-copy') ? 'sent-copy' : 'dashboard'
const { message, digest } = deliveryCheck(readFileSync(0, 'utf8').trim(), purpose)
const smtp = hostingerTransport()
try {
  // Atomic one-use claim. No restart or retry path, even if the SMTP outcome is ambiguous.
  const {
    rows: [claim],
  } = await pool.query(
    "UPDATE delivery_check SET state='sending',started=now() WHERE state='approved' AND digest=$1 AND purpose=$2 AND approved>now()-interval '5 minutes' RETURNING id",
    [digest, purpose],
  )
  if (!claim) throw Error('No fresh unused approval. Nothing sent.')
  const id = messageId(claim.id)
  const { state: status, code } = await deliverClaim('delivery_check', claim.id, message, smtp)
  console.log(JSON.stringify({ status, code, messageId: id }))
  if (status !== 'accepted') process.exitCode = 1
} finally {
  smtp.close()
  await pool.end()
}
