import type { PoolClient } from 'pg'
import type { Enquiry } from '../../packages/contracts/index.ts'
import { controlled } from '../../packages/contracts/pilot.ts'
import { capture, encrypt } from '../../packages/database/capture.ts'

export async function ingestPilot(
  db: PoolClient,
  key: string,
  info: Enquiry,
  digest: string,
  received: Date,
) {
  await db.query('SELECT pg_advisory_xact_lock(43101)')
  let id =
    info.messageId && /^<[\w.+-]+@[\w.-]+>$/.test(info.messageId)
      ? info.messageId
      : '<' + digest + '@unidentified.test>'
  const {
    rows: [duplicate],
  } = await db.query('SELECT case_id,fingerprint FROM pilot_messages WHERE message_id=$1', [id])
  if (duplicate?.fingerprint === digest) return
  const refs = info.references ?? []
  const { rows: parents } = await db.query(
    'SELECT case_id FROM pilot_messages WHERE message_id=ANY($1) UNION SELECT case_id FROM mail_outbox WHERE message_id=ANY($1) AND policy_version IS NOT NULL',
    [refs],
  )
  let kind: string, caseId: string
  if (duplicate) {
    id = '<' + digest + '@conflict.test>'
    caseId = duplicate.case_id
    kind = 'conflict'
  } else if (parents.length === 1) {
    caseId = parents[0].case_id
    const text = info.subject + ' ' + info.details
    kind = /undeliverable|delivery (?:failure|status notification)|mailer-daemon/i.test(
      text + ' ' + info.email,
    )
      ? 'bounce'
      : /do not contact|unsubscribe|stop emailing/i.test(text)
        ? 'opt-out'
        : info.email === 'desk@terra.test'
          ? 'manual'
          : 'follow-up'
  } else {
    const requested =
      !info.flags.length &&
      !refs.length &&
      info.email === controlled &&
      id.endsWith('@studio.example>') &&
      /\bplease reply\b/i.test(info.details)
    kind = requested ? 'request' : 'triage'
    if (!requested) info.flags.push('Outside the controlled reply policy')
    caseId = (await capture(db, 'imap', key, info, digest, received)).receipt
  }
  await db.query(
    'INSERT INTO pilot_messages(message_id,case_id,kind,received,payload,fingerprint) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(message_id) DO NOTHING',
    [id, caseId, kind, received, encrypt(info.subject + '\n' + info.details, id), digest],
  )
}
