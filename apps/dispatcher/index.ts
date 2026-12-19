import { setTimeout as wait } from 'node:timers/promises'
import nodemailer from 'nodemailer'
import { heartbeat, log, transaction, pool } from '../../packages/database/runtime.ts'
import { decrypt } from '../../packages/database/capture.ts'
import { digest } from '../../packages/database/draft.ts'
import { draftSchema, sender } from '../../packages/contracts/review.ts'
import { canReply, controlled } from '../../packages/contracts/pilot.ts'

// Deliberately fixed. No user-provided host, SMTP credentials or external transport.
const smtp = nodemailer.createTransport({
  host: 'mailpit',
  port: 1025,
  secure: false,
  ignoreTLS: true,
  connectionTimeout: 4000,
  greetingTimeout: 4000,
  socketTimeout: 8000,
  disableFileAccess: true,
  disableUrlAccess: true,
})
async function dispatch() {
  const mail = await transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(43101)')
    await db.query(
      "UPDATE mail_outbox SET state='unknown' WHERE state='sending' AND started<now()-interval '1 minute'",
    )
    const {
      rows: [record],
    } =
      await db.query(`SELECT o.*,o.expires>now() fresh,r.revision_hash,r.revision,r.state review_state,
 d.payload,a.action,a.digest approval_hash,a.case_id approved_case FROM mail_outbox o JOIN lead_reviews r USING(case_id)
 JOIN lead_drafts d ON d.case_id=o.case_id AND d.digest=o.digest JOIN review_actions a ON a.request_id=o.request_id
 WHERE o.state='queued' AND (
 o.policy_version IS NULL OR a.decided < now()-interval '20 seconds'
 OR EXISTS(SELECT FROM heartbeats WHERE service='pilot' AND checked>a.decided)
 ) ORDER BY a.decided LIMIT 1 FOR UPDATE OF o SKIP LOCKED`)
    if (!record) return
    try {
      const draft = draftSchema.parse(JSON.parse(decrypt(record.payload, record.digest)))
      const {
        rows: [pilot],
      } = await db.query(
        "SELECT *,EXISTS(SELECT FROM heartbeats WHERE service='pilot' AND checked>now()-interval '15 seconds') online FROM pilot_status WHERE case_id=$1",
        [record.case_id],
      )
      if (
        pilot
          ? !pilot.online ||
            !canReply(pilot) ||
            pilot.version !== record.policy_version ||
            draft.to !== controlled
          : record.policy_version !== null
      )
        throw Error('policy_changed')
      if (
        !record.fresh ||
        record.action !== 'approve' ||
        record.review_state !== 'approved' ||
        record.approved_case !== record.case_id ||
        record.approval_hash !== record.digest ||
        record.revision_hash !== record.digest ||
        digest(record.case_id, record.revision, draft) !== record.digest
      )
        throw Error('invalid_approval')
      await db.query("UPDATE mail_outbox SET state='sending',started=now() WHERE case_id=$1", [
        record.case_id,
      ])
      return { draft, id: record.case_id, messageId: record.message_id, thread: pilot?.message_id }
    } catch {
      await db.query("UPDATE mail_outbox SET state='blocked' WHERE case_id=$1", [record.case_id])
    }
  })
  if (!mail) return false
  try {
    const result = await smtp.sendMail({
      messageId: mail.messageId,
      ...(mail.thread ? { inReplyTo: mail.thread, references: [mail.thread] } : {}),
      from: sender,
      to: mail.draft.to,
      subject: mail.draft.subject,
      text: mail.draft.body,
    })
    if (!result.accepted.length) throw Error('not_accepted')
    await pool.query("UPDATE mail_outbox SET state='accepted',accepted=now() WHERE case_id=$1", [
      mail.id,
    ])
    log.info({ id: mail.id }, 'mailpit.accepted')
  } catch {
    await pool.query(
      "UPDATE mail_outbox SET state='unknown' WHERE case_id=$1 AND state='sending'",
      [mail.id],
    )
    log.warn({ id: mail.id }, 'mailpit.unknown')
  }
  return true
}
for (;;) {
  try {
    const busy = await dispatch()
    await heartbeat()
    if (!busy) await wait(1000)
  } catch {
    log.error('dispatcher.unavailable')
    await wait(4000)
  }
}
