import { simpleParser } from 'mailparser'
import type { Enquiry } from '../../packages/contracts/index.ts'
export async function parseMail(
  raw: Buffer,
  includeReplyTo = false,
): Promise<Enquiry & { replyTo?: string }> {
  const mail = await simpleParser(raw, { skipTextToHtml: true, skipImageLinks: true })
  const sender = mail.from?.value[0]
  const flags: string[] = []
  if (mail.attachments.length) flags.push('Attachments excluded')
  if (mail.inReplyTo || mail.references) flags.push('Verify existing thread before replying')
  if (!sender?.address || mail.from?.value.length !== 1) flags.push('Verify sender')
  if (
    mail.replyTo &&
    (mail.replyTo.value.length !== 1 || mail.replyTo.value[0]?.address !== sender?.address)
  )
    flags.push('Check reply address')
  if (
    mail.headers.has('auto-submitted') ||
    /unsubscribe|out of office|undeliverable|delivery failure/i.test(mail.subject ?? '')
  )
    flags.push('Manual triage')
  if ((mail.text?.length ?? 0) > 12000) flags.push('Message truncated')
  return {
    ...(includeReplyTo && mail.replyTo?.value.length === 1 && mail.replyTo.value[0]?.address
      ? { replyTo: mail.replyTo.value[0].address }
      : {}),
    ...(mail.messageId ? { messageId: mail.messageId } : {}),
    references: [mail.inReplyTo, ...[mail.references ?? []].flat()]
      .filter((x): x is string => !!x)
      .slice(0, 20),
    name: sender?.name || sender?.address || 'Unknown sender',
    email: sender?.address ?? '',
    subject: (mail.subject || 'No subject').slice(0, 200),
    details: (mail.text?.trim() || 'No readable text').slice(0, 12000),
    flags,
  }
}
