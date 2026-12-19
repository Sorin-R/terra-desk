import { ImapFlow } from 'imapflow'
import { randomUUID } from 'node:crypto'
import { controlled, folderName } from '../packages/contracts/pilot.ts'
export const examples = [
  'We need an Android booking app for classes. Our budget is £8,000.',
  'We need an AI assistant for invoices with a £5,000 budget by June.',
  'We want a website redesign with an enquiry form.',
  'Can you build a database for our team?',
  'We need an online shop with Stripe payments.',
]
export async function pilotFixtures(count: number, reference?: string, kind = 'follow-up') {
  const client = new ImapFlow({
    host: 'imap',
    port: 3143,
    secure: false,
    doSTARTTLS: false,
    auth: { user: 'desk', pass: 'fixture' },
    logger: false,
    connectionTimeout: 5000,
  })
  client.on('error', () => client.close())
  await client.connect()
  try {
    if (!(await client.list()).some((box) => box.path === folderName))
      await client.mailboxCreate(folderName)
    for (let i = 0; i < count; i++) {
      const from =
        kind === 'bounce'
          ? 'mailer-daemon@terra.test'
          : kind === 'manual'
            ? 'desk@terra.test'
            : controlled
      const text = reference
        ? kind === 'bounce'
          ? 'Delivery failure'
          : kind === 'opt-out'
            ? 'Please do not contact us.'
            : kind === 'manual'
              ? 'We replied directly.'
              : 'Our project has changed. Please wait for a revised brief.'
        : examples[i % examples.length] + ' Please reply to discuss the next step.'
      const lines = [
        'From: Pilot Studio <' + from + '>',
        'To: desk@terra.test',
        'Subject: ' + (reference ? 'Re: ' : '') + 'Studio enquiry ' + (i + 1),
        'Message-ID: <' + randomUUID() + '@studio.example>',
        ...(reference ? ['In-Reply-To: ' + reference, 'References: ' + reference] : []),
        'Date: ' + new Date().toUTCString(),
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: 8bit',
        '',
        text,
        '',
      ]
      await client.append(folderName, Buffer.from(lines.join('\r\n')))
    }
  } finally {
    await client.logout()
  }
}
