import { randomUUID } from 'node:crypto'
import nodemailer from 'nodemailer'
import { key } from '../packages/database/runtime.ts'
import { signature } from '../packages/workflows/signature.ts'
import type { Quote } from '../packages/contracts/index.ts'
export const sample: Quote = {
  submissionId: 'b6a13454-a884-4aca-bf76-3bc9c05ad78b',
  firstName: 'Amelia',
  lastName: 'Reed',
  email: 'amelia@studio.example',
  company: 'Orchard Studio',
  service: 'Mobile app development',
  budget: '£8,000',
  timeline: 'Spring launch',
  details:
    'We run a pottery studio with three locations. Can you build an Android app for booking classes and managing cancellations? We already use Stripe for payments.',
}
export async function postFixture(
  payload: unknown = sample,
  nonce = randomUUID(),
  time = String(Math.floor(Date.now() / 1000)),
  valid = true,
) {
  const raw = Buffer.from(JSON.stringify(payload))
  const mac = signature(key('webhook'), time, nonce, raw)
  return fetch('http://127.0.0.1:3000/v1/intake/quote', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-timestamp': time,
      'x-nonce': nonce,
      'x-signature': valid ? mac : '0'.repeat(64),
    },
    body: raw,
  })
}
export async function sendFixture(subject = 'Website redesign for a London practice') {
  const smtp = nodemailer.createTransport({
    host: 'imap',
    port: 3025,
    secure: false,
    ignoreTLS: true,
    connectionTimeout: 5000,
  })
  await smtp.sendMail({
    from: 'James Patel <james@practice.example>',
    to: 'desk@terra.test',
    subject,
    text: 'We need a new website for our architecture practice. Could we arrange a call to discuss our project gallery and enquiry form?',
  })
}
