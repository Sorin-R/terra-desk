import { mailbox } from '../contracts/shadow.ts'
import type { Transporter } from 'nodemailer'
import { renderMail, submitMail, type DashboardMail } from '../workflows/dashboard-mail.ts'
import { pool } from './runtime.ts'
import { seal } from './shadow.ts'

export async function deliverClaim(
  source: 'pilot_reply' | 'delivery_check',
  id: string,
  mail: DashboardMail,
  smtp: Transporter,
  account = 'email',
  expected = mailbox,
) {
  const date = new Date()
  const raw = await renderMail(id, mail, date, expected)
  const encrypted = seal(raw.toString('base64'), 'sent:' + id)
  const result = await submitMail(smtp, mail, raw)
  // Persist acceptance and the filing job atomically. IMAP never owns an SMTP claim.
  const column = source === 'pilot_reply' ? 'reply_id' : 'check_id'
  await pool.query(
    `WITH receipt AS (
      UPDATE ${source} SET state=$2,finished=now(),smtp_code=$3 WHERE id=$1 AND state='sending'
      RETURNING id,state
    )
    INSERT INTO sent_copies(id,${column},sent_at,mime,account)
    SELECT id,id,$4,$5,$6 FROM receipt WHERE state='accepted'`,
    [id, result.state, result.code, date, encrypted, account],
  )
  return result
}
