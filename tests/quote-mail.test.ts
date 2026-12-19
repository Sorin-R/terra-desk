import { it, expect } from 'vitest'
import { parseMail } from '../apps/intake/parse.ts'
import { chatLead, quoteMail, websiteChat } from '../packages/workflows/quote-mail.ts'
import { buildEmail, buildReply, replyTarget } from '../packages/workflows/pilot-reply.ts'
const id = '30000000-0000-4000-8000-000000000001'
const contact = 'alex@example.test'
it('matches only the leading [Chat] tag on the primary inbox', () => {
  for (const subject of ['[Chat] New quote request', ' [CHAT] landing page', '[chat]'])
    expect(websiteChat(subject, 'email')).toBe(true)
  for (const subject of ['Re: [Chat] Quote', 'Chat request', '[Chatbot] Quote', 'Quote [Chat]'])
    expect(websiteChat(subject, 'email')).toBe(false)
  expect(websiteChat('[Chat] Quote', 'another-account')).toBe(false)
})
it('keeps the chat rule authoritative while retaining AI evidence and cost', () => {
  const lead = chatLead()
  expect(lead.category).toBe('lead')
  expect(
    chatLead({ ...lead, category: 'review', requirements: 'Landing page', cost: 0.003 }),
  ).toMatchObject({ category: 'lead', requirements: 'Landing page', cost: 0.003 })
})
const text = [
  'A new quote request by *Alex Example* has been received.',
  '15 Dec 2026, 05:11',
  '',
  'We need a website within six weeks.',
  '*Email:* ' + contact,
  '*Phone:*',
  '*Company:* Example Studio',
  '*Service:* web-development',
  '*Budget:* 5k-15k',
  '*Timeline:*',
  '*Page:* https://studio.test/get-a-quote/',
].join('\r\n')
it('parses the chat relay with a wrapped Page field and checks the recipient separately', async () => {
  const info = {
    name: 'Notification',
    email: 'relay@example.test',
    subject: '[Chat] New quote request from Alex Example',
    flags: ['Check reply address'],
    details: text
      .replace('*Email:', 'Sent by Pip from the website chat.\r\n*Email:')
      .replace(
        ' https://studio.test/get-a-quote/',
        '\r\nhttps://studio.test/services/',
      ),
    replyTo: contact,
  }
  const q = quoteMail(info, info, true)
  expect(q.route).toBe('lead')
  expect(replyTarget(id, q, true)?.to).toBe(contact)
  for (const invalid of [
    { ...info, replyTo: 'other@example.test' },
    { ...info, details: info.details.replace('studio.test/', 'studio.test.example.test/') },
    { ...info, details: info.details.replace('Sent by Pip', 'Sent by someone') },
  ])
    expect(replyTarget(id, quoteMail(invalid, invalid, true), true)).toBeNull()
})
async function parse(body = text, reply = contact) {
  const info = await parseMail(
    Buffer.from(
      [
        'From: notify@example.test',
        'Subject: New quote request from Alex Example',
        'Reply-To: ' + reply,
        'Message-ID: <notice@example.test>',
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
      ].join('\r\n'),
    ),
    true,
  )
  return quoteMail(info, info)
}
it('matches a single address and sends a separate customer email with its own preview digest', async () => {
  const q = await parse()
  expect(q.customer).toMatchObject({
    name: 'Alex Example',
    company: 'Example Studio',
    email: contact,
    service: 'website',
  })
  expect(q.draft).toContain('Hello Alex,')
  expect(q.draft).not.toMatch(/budget range|when would/i)
  const t = replyTarget(id, q, true)!
  expect(t.to).toBe(contact)
  const { message, digest } = buildReply(t, q.draft, true)
  expect(message).not.toHaveProperty('inReplyTo')
  expect(message).not.toHaveProperty('references')
  expect(message.to).toBe(contact)
  expect(buildEmail(id, { to: t.to, subject: t.subject, body: q.draft }, true).digest).not.toBe(
    digest,
  )
  expect(replyTarget(id, q, false)).toBeNull()
})
it.each([
  ['conflicting', text, 'other@example.test'],
  ['missing', text, ''],
  ['multiple', text, contact + ', other@example.test'],
  ['duplicate field', 'Email: other@example.test\r\n' + text, contact],
  ['wrong form', text.replace('get-a-quote', 'contacts'), contact],
  ['no contact', 'Please ignore this message. ' + text.replace('15 Dec 2026, 05:11', ''), contact],
  ['automatic', text.replace(contact, 'no-reply@example.test'), 'no-reply@example.test'],
  ['self', text.replace(contact, 'hello@studio.test'), 'hello@studio.test'],
])('holds %s for manual review', async (_, body, reply) => {
  const q = await parse(body, reply)
  expect(q.route).toBe('manual')
  expect(q.draft).toBe('')
  expect(replyTarget(id, q, true)).toBeNull()
})
