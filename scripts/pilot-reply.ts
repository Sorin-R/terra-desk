import { deliverNotice } from '../packages/database/form-notices.ts'
import { sendingAccount } from '../packages/database/accounts.ts'
import { mailAccess } from '../packages/workflows/mail-account.ts'
import { mailbox } from '../packages/contracts/shadow.ts'
import { writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import nodemailer from 'nodemailer'
import { pool, role } from '../packages/database/runtime.ts'
import { open } from '../packages/database/shadow.ts'
import { buildEmail, buildReply, localTest } from '../packages/workflows/pilot-reply.ts'
import { deliverClaim } from '../packages/database/dashboard-mail.ts'
import { hostingerTransport } from '../packages/workflows/hostinger-smtp.ts'

if (role !== 'dispatcher') throw Error('Expected isolated sender')
const smtp = localTest
  ? nodemailer.createTransport({
      host: 'mailpit',
      port: 1025,
      ignoreTLS: true,
      disableFileAccess: true,
      disableUrlAccess: true,
    })
  : undefined
async function tick() {
  await pool.query(
    "UPDATE pilot_reply SET state='expired',finished=now() WHERE state='approved' AND approved<=now()-interval '5 minutes'",
  )
  await pool.query(
    "UPDATE pilot_reply SET state='unknown',finished=now() WHERE state='sending' AND started<now()-interval '3 minutes'",
  )
  // A crash after this claim must never result in another SMTP attempt.
  const {
    rows: [claim],
  } = await pool.query(
    "UPDATE pilot_reply SET state='sending',started=now() WHERE id=(SELECT id FROM pilot_reply WHERE state='approved' AND approved>now()-interval '5 minutes' ORDER BY approved LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *",
  )
  if (!claim) return
  const content = open(claim.payload, (claim.enquiry ? 'reply:' : 'compose:') + claim.id)
  const account = content.account ?? 'email'
  const c = await sendingAccount(account)
  const from = c?.address ?? mailbox
  const { account: _, ...input } = content
  const { message, digest } = claim.enquiry
    ? buildReply(content.target, content.body, localTest, from)
    : buildEmail(claim.id, input, localTest, from)
  if ((claim.enquiry && content.target.enquiry !== claim.enquiry) || digest !== claim.digest)
    throw Error('Invalid envelope')
  await deliverClaim(
    'pilot_reply',
    claim.id,
    message,
    smtp ?? (c ? (await mailAccess(c)).smtp() : hostingerTransport()),
    account,
    from,
  )
}
for (;;) {
  try {
    await tick()
    await deliverNotice(smtp)
    await pool.query(
      "INSERT INTO heartbeats(service,checked) VALUES('pilot-reply',now()) ON CONFLICT(service) DO UPDATE SET checked=now()",
    )
    writeFileSync('/tmp/alive', '')
  } catch {
    console.error('pilot-reply.storage_unavailable')
  }
  await wait(2500)
}
