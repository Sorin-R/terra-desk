import { pool } from './runtime.ts'
import { fingerprint, open } from './shadow.ts'
import { sendingAccount, fromAddress } from './accounts.ts'
import { mailAccess } from '../workflows/mail-account.ts'
import { hostingerTransport } from '../workflows/hostinger-smtp.ts'
import type { Transporter } from 'nodemailer'

function signature(account: string, id: string) {
  return fingerprint('notice:' + account + ':' + id).slice(0, 32)
}
export function ownNotification(raw: Buffer, account: string) {
  const headers = raw
    .toString('latin1', 0, 32768)
    .split(/\r?\n\r?\n/, 1)[0]!
    .replace(/\r?\n[ \t]+/g, ' ')
  const m = headers.match(/^X-Terra-Forms:\s*([a-f0-9-]{36})\.([a-f0-9]{32})[ \t]*\r?$/im)
  return !!m && signature(account, m[1]!) === m[2]
}
// Only owner notifications to the linked mailbox. An uncertain SMTP outcome needs manual inspection.
export async function deliverNotice(test?: Transporter) {
  await pool.query(
    "UPDATE terra_forms.receipts SET state='attention' WHERE state='sending' AND started<now()-interval '4 minutes'",
  )
  const {
    rows: [r],
  } = await pool.query(`UPDATE terra_forms.receipts SET state='sending',started=now()
 WHERE id=(SELECT id FROM terra_forms.receipts WHERE state='pending' ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING id,notification,account`)
  if (!r) return
  try {
    const job = open(r.notification, 'notice:' + r.id)
    const from = await fromAddress(r.account)
    if (job.account !== r.account || job.address !== from) throw Error()
    const c = await sendingAccount(r.account)
    const smtp = test ?? (c ? (await mailAccess(c)).smtp() : hostingerTransport())
    const result = await smtp.sendMail({
      from,
      to: from,
      subject: '[Terra Forms] ' + job.title,
      ...(job.emailOnly && job.replyTo ? { replyTo: job.replyTo } : {}),
      ...(job.emailOnly && job.attachment
        ? {
            attachments: [
              {
                filename: 'attachment.' + job.ext,
                content: Buffer.from(job.attachment, 'base64'),
              },
            ],
          }
        : {}),
      headers: {
        'X-Terra-Forms': r.id + '.' + signature(r.account, r.id),
        'Auto-Submitted': 'auto-generated',
      },
      text: job.emailOnly
        ? 'New website submission\n\n' +
          job.details +
          '\n\nCheck the supplied contact details before replying.' +
          (job.attachment ? ' This upload is unverified.' : '')
        : 'New submission in Terra Desk\n\n' +
          job.details +
          '\n\nReview customer details and any upload in the Unified Inbox before replying.',
    })
    if (!result.accepted?.length) throw Error()
    await pool.query(
      "UPDATE terra_forms.receipts SET state='accepted',notification=NULL WHERE id=$1",
      [r.id],
    )
  } catch {
    await pool.query("UPDATE terra_forms.receipts SET state='attention' WHERE id=$1", [r.id])
  }
}
