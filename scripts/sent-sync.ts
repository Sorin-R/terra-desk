import { sendingAccount } from '../packages/database/accounts.ts'
import { mailAccess } from '../packages/workflows/mail-account.ts'
import { writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { ImapFlow } from 'imapflow'
import { pool, role } from '../packages/database/runtime.ts'
import { open } from '../packages/database/shadow.ts'
import { hostingerIMAP } from '../packages/workflows/hostinger-imap.ts'
import { fileSentCopy } from '../packages/workflows/sent-copy.ts'
import { localTest } from '../packages/workflows/pilot-reply.ts'

if (role !== 'dispatcher') throw Error('Expected isolated Sent worker')
const delays = [10, 60, 300, 1800]
async function tick() {
  const {
    rows: [job],
  } = await pool.query(`
    UPDATE sent_copies SET attempts=attempts+1,next_attempt=now()+interval '3 minutes'
    WHERE id=(SELECT id FROM sent_copies WHERE state IN ('pending','retry') AND next_attempt<=now()
      ORDER BY next_attempt LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id,account,sent_at,mime,attempts,verify_only`)
  if (!job) return
  const claim = [job.id, job.attempts]
  let client: ImapFlow | undefined
  try {
    const raw = Buffer.from(open(job.mime, 'sent:' + job.id), 'base64')
    const c = await sendingAccount(job.account)
    client = localTest
      ? new ImapFlow({
          host: 'imap',
          port: 3143,
          auth: { user: 'desk', pass: 'fixture' },
          secure: false,
          doSTARTTLS: false,
          disableAutoIdle: true,
          logger: false,
          socketTimeout: 20000,
        })
      : c
        ? (await mailAccess(c)).imap()
        : hostingerIMAP(20000)
    const current = client
    client.on('error', () => current.close())
    await client.connect()
    await fileSentCopy(
      client,
      { id: job.id, date: job.sent_at, raw, verifyOnly: job.verify_only },
      async () => {
        const { rowCount } = await pool.query(
          'UPDATE sent_copies SET verify_only=true WHERE id=$1 AND attempts=$2 AND NOT verify_only',
          claim,
        )
        return rowCount === 1
      },
      localTest,
    )
    await pool.query(
      "UPDATE sent_copies SET state='saved',saved_at=now(),mime=NULL WHERE id=$1 AND attempts=$2",
      claim,
    )
  } catch (error) {
    const delay = delays[job.attempts - 1]
    const blocked = (error as { authenticationFailed?: boolean }).authenticationFailed
    const state = delay && !blocked ? 'retry' : 'attention'
    await pool.query(
      "UPDATE sent_copies SET state=$3,next_attempt=now()+$4*interval '1 second' WHERE id=$1 AND attempts=$2",
      [...claim, state, delay ?? 0],
    )
    console.warn('sent-copy.' + state)
  } finally {
    if (client?.usable) await client.logout().catch(() => client?.close())
    else client?.close()
  }
}
for (;;) {
  try {
    await tick()
    writeFileSync('/tmp/alive', '')
  } catch {
    console.error('sent-copy.storage_unavailable')
  }
  await wait(2500)
}
