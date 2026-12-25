import { ImapFlow } from 'imapflow'
import { setTimeout as wait } from 'node:timers/promises'
import { boss, heartbeat, log, pool, transaction } from '../../packages/database/runtime.ts'
import { capture, hash } from '../../packages/database/capture.ts'
import { fetchedSource, parseMail } from './parse.ts'
import { folderName } from '../../packages/contracts/pilot.ts'
import { ingestPilot } from './pilot.ts'
await boss.start()
async function poll(client: ImapFlow, name: string) {
  const folder = 'desk@terra.test/' + name
  const mailbox = await client.mailboxOpen(name, { readOnly: true })
  if (!mailbox.readOnly || mailbox.path !== name) throw Error('unexpected_mailbox')
  const validity = String(mailbox.uidValidity)
  const last = (await pool.query('SELECT * FROM mailbox_cursors WHERE folder=$1', [folder])).rows[0]
  const uid = last?.validity === validity ? Number(last.uid) : 0
  if (mailbox.exists && mailbox.uidNext > uid + 1) {
    // A UID range ending in * can include the last message even after a gap.
    const range = uid + 1 + ':' + (mailbox.uidNext - 1)
    for await (const mail of client.fetch(
      range,
      { uid: true, size: true, source: true, internalDate: true },
      { uid: true },
    )) {
      if (mail.uid <= uid || mail.uid >= mailbox.uidNext) continue
      const raw = fetchedSource(mail)
      const info = await parseMail(raw).catch(() => ({
        name: 'Unparsed message',
        email: '',
        subject: 'Check original mailbox',
        details: 'MIME parsing failed',
        flags: ['Manual triage'],
      }))
      await transaction(async (db) => {
        if (name === folderName)
          await ingestPilot(
            db,
            folder + ':' + validity + ':' + mail.uid,
            info,
            hash(raw),
            mail.internalDate ? new Date(mail.internalDate) : new Date(),
          )
        else
          await capture(
            db,
            'imap',
            folder + ':' + validity + ':' + mail.uid,
            info,
            hash(raw),
            mail.internalDate ? new Date(mail.internalDate) : new Date(),
          )
        await db.query(
          `INSERT INTO mailbox_cursors VALUES($1,$2,$3) ON CONFLICT(folder) DO UPDATE
 SET validity=$2,uid=CASE WHEN mailbox_cursors.validity=$2 THEN greatest(mailbox_cursors.uid,$3) ELSE $3 END`,
          [folder, validity, mail.uid],
        )
      })
    }
  }
  await heartbeat()
}
for (let attempt = 0; ;) {
  const client = new ImapFlow({
    host: 'imap',
    port: 3143,
    secure: false,
    doSTARTTLS: false,
    auth: { user: 'desk', pass: 'fixture' },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 6000,
  })
  client.on('error', () => client.close())
  try {
    await client.connect()
    while (client.usable) {
      await poll(client, 'INBOX')
      const {
        rows: [policy],
      } = await pool.query('SELECT mode FROM pilot_policy ORDER BY version DESC LIMIT 1')
      if (policy.mode !== 'off' && (await client.list()).some((box) => box.path === folderName)) {
        // Publish the start of the completed scan so dispatch waits for a scan begun after approval.
        const {
          rows: [scan],
        } = await pool.query('SELECT clock_timestamp() started')
        await poll(client, folderName)
        await pool.query(
          "INSERT INTO heartbeats VALUES('pilot',$1) ON CONFLICT(service) DO UPDATE SET checked=EXCLUDED.checked",
          [scan.started],
        )
      }
      attempt = 0
      await wait(4000)
    }
  } catch (error) {
    log.warn({ code: (error as NodeJS.ErrnoException).code }, 'imap.poll_failed')
  } finally {
    client.close()
  }
  await wait(Math.min(30000, 1000 * 2 ** Math.min(attempt++, 5)))
}
