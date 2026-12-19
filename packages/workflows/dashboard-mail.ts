import nodemailer, { type Transporter } from 'nodemailer'
import { messageId } from './delivery-check.ts'
import { mailbox } from '../contracts/shadow.ts'

export type DashboardMail = {
  from: string
  to: string
  subject: string
  text: string
  inReplyTo?: string
  references?: string[]
}
const composer = nodemailer.createTransport({
  streamTransport: true,
  buffer: true,
  newline: 'windows',
  disableFileAccess: true,
  disableUrlAccess: true,
})

// Compose once so Sent has the exact same headers, date, encoding and body as SMTP.
export async function renderMail(id: string, mail: DashboardMail, date: Date, expected = mailbox) {
  if (mail.from !== expected) throw Error('Unexpected sender')
  const { message } = await composer.sendMail({ ...mail, date, messageId: messageId(id) })
  if (!Buffer.isBuffer(message)) throw Error('Could not compose email')
  return message
}

export async function submitMail(smtp: Transporter, mail: DashboardMail, raw: Buffer) {
  let code: number | null = null
  try {
    const result = await smtp.sendMail({ raw, envelope: { from: mail.from, to: [mail.to] } })
    code = Number(result.response?.slice(0, 3)) || null
    if (code === 250 && result.accepted?.length === 1 && result.accepted[0] === mail.to)
      return { state: 'accepted', code } as const
  } catch (error) {
    code = (error as { responseCode?: number }).responseCode ?? null
    if (code && code >= 400 && code <= 599) return { state: 'rejected', code } as const
  }
  return { state: 'unknown', code } as const
}
