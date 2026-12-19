import { createHash } from 'node:crypto'
import { mailbox } from '../contracts/shadow.ts'
const tests = {
  dashboard: {
    pinned: 'b6e901178fd7e0da7d0ed47fb3fa61a4408fa5b41e3650c01d25c48cbcdf43f6',
    subject: 'Example Studio dashboard test',
    text: 'Hello, this is a one-time test of the Example Studio dashboard. Please reply to confirm receipt. Thank you, Example Studio.',
  },
  'sent-copy': {
    pinned: '81005022552d4b8d3d6eee7fc10c85866b8297c5174df76b954e02aa3f33d264',
    subject: 'Example Studio Sent folder test',
    text: 'Hello, this is a one-time test to check that the Example Studio dashboard saves a copy in the Hostinger Sent folder. No action is needed. Thank you, Example Studio.',
  },
} as const
export function deliveryCheck(to: string, purpose: keyof typeof tests = 'dashboard') {
  const { pinned, subject, text } = tests[purpose]
  const message = { from: mailbox, to, subject, text }
  const digest = createHash('sha256')
    .update(JSON.stringify(['smtp-test.v1', message.from, to, message.subject, message.text]))
    .digest('hex')
  if (digest !== pinned) throw Error('Outside approved test scope')
  return { message, digest }
}
export const messageId = (id: string) => '<' + id + '@studio.test>'
