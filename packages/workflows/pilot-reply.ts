import { createHash } from 'node:crypto'
import { z } from 'zod'
import { mailbox, type ShadowContent } from '../contracts/shadow.ts'
import { customerAddress } from './quote-mail.ts'
import { draftSchema } from '../contracts/review.ts'

export const localTest = /^terra-test-[a-z0-9-]+$/.test(process.env.PILOT_TEST_PROJECT ?? '')
const hash = (fields: unknown[]) =>
  createHash('sha256').update(JSON.stringify(fields)).digest('hex')
export const targetSchema = z.strictObject({
  enquiry: z.uuid(),
  to: z.email(),
  subject: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[^\r\n\0]+$/),
  thread: z
    .string()
    .max(500)
    .regex(/^<[^<>\s@]+@[^<>\s@]+>$/)
    .nullable(),
})
type Target = z.infer<typeof targetSchema>
function permitted(to: string, test: boolean) {
  return test ? /@[^@]+\.test$/i.test(to) : !/\.(test|invalid)$/i.test(to)
}
export function replyTarget(enquiry: string, c: ShadowContent, test = localTest, from = mailbox) {
  if (c.route !== 'lead') return null
  if (c.quoteForm) {
    const to = c.customer?.email
    if (!to || !customerAddress(to) || !permitted(to, test)) return null
    return {
      enquiry,
      to,
      subject: from === mailbox ? 'Your quote request with Example Studio' : 'Your quote request',
      thread: null,
    }
  }
  if (c.source.flags.length) return null
  const t = targetSchema.safeParse({
    enquiry,
    to: c.source.email,
    subject: c.source.subject,
    thread: c.source.messageId,
  })
  return t.success && permitted(t.data.to, test) ? t.data : null
}
export function buildReply(target: Target, body: string, test = localTest, from = mailbox) {
  const t = targetSchema.parse(target)
  if (!permitted(t.to, test)) throw Error('Invalid destination for this transport')
  if (t.thread === null) {
    if (!customerAddress(t.to)) throw Error('Invalid customer address')
    const { message } = buildEmail(t.enquiry, { to: t.to, subject: t.subject, body }, test, from)
    return { message, digest: hash(['quote-response.v1', t.enquiry, message]) }
  }
  const draft = draftSchema.parse({ to: t.to, subject: 'Re: ' + t.subject, body })
  const message = {
    from,
    to: draft.to,
    subject: draft.subject,
    text: draft.body,
    inReplyTo: t.thread,
    references: [t.thread],
  }
  return { message, digest: hash(['pilot-message.v1', t.enquiry, message]) }
}
export function buildEmail(id: string, input: unknown, test = localTest, from = mailbox) {
  const draft = draftSchema.parse(input)
  if (!permitted(draft.to, test)) throw Error('Invalid destination for this transport')
  const message = { from, to: draft.to, subject: draft.subject, text: draft.body }
  return { message, digest: hash(['dashboard-mail.v1', id, message]) }
}
