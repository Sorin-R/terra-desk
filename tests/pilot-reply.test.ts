import { it, expect } from 'vitest'
import { buildEmail, buildReply, replyTarget } from '../packages/workflows/pilot-reply.ts'
const target = {
  enquiry: '10000000-0000-4000-8000-000000000001',
  to: 'pilot@example.test',
  subject: 'Site estimate',
  thread: '<fixture@example.test>',
}
it('binds each reply to its original enquiry and keeps test addresses off live transport', () => {
  const value = buildReply(target, 'Test body', true)
  expect(value.message).toMatchObject({
    subject: 'Re: Site estimate',
    inReplyTo: target.thread,
    references: [target.thread],
    to: target.to,
  })
  expect(buildReply(target, 'Edited', true).digest).not.toBe(value.digest)
  expect(() => buildReply(target, 'Test body', false)).toThrow()
  for (const patch of [
    { thread: '<other@example.test>' },
    { subject: 'Other' },
    { to: 'someone@example.test' },
    { enquiry: '10000000-0000-4000-8000-000000000002' },
  ]) {
    expect(buildReply({ ...target, ...patch }, 'Test body', true).digest).not.toBe(value.digest)
  }
  expect(() =>
    buildReply({ ...target, subject: 'Hi\r\nBcc: other@example.test' }, 'Body', true),
  ).toThrow()
  expect(() => buildReply(target, '  ', true)).toThrow()
  const source = {
    name: 'Test',
    email: target.to,
    subject: target.subject,
    details: 'Example',
    messageId: target.thread,
    flags: [],
  }
  const c = { source, brief: 'Test', draft: 'Test', route: 'lead' }
  expect(replyTarget(target.enquiry, c, true)).toEqual(target)
  expect(replyTarget(target.enquiry, { ...c, route: 'manual' }, true)).toBeNull()
  expect(
    replyTarget(
      target.enquiry,
      { ...c, source: { ...source, flags: ['Reply-To mismatch'] } },
      true,
    ),
  ).toBeNull()
})
it('accepts one arbitrary address per preview and binds the full message to the draft', () => {
  const draft = { to: 'reader@example.com', subject: 'Follow up', body: 'Hello' }
  const compose = (d: unknown, id = target.enquiry) => buildEmail(id, d, false)
  const { message, digest } = compose(draft)
  expect(message.to).toBe(draft.to)
  expect(message).not.toHaveProperty('inReplyTo')
  expect(compose(draft, '10000000-0000-4000-8000-000000000099').digest).not.toBe(digest)
  for (const changed of [
    { body: 'Hello again' },
    { to: 'different@example.com' },
    { subject: 'Changed' },
  ])
    expect(compose({ ...draft, ...changed }).digest).not.toBe(digest)
  for (const invalid of [
    { to: 'a@example.com, b@example.com' },
    { subject: 'X\r\nBcc: other@example.org' },
    { bcc: 'other@example.com' },
    { from: 'wrong@example.com' },
  ])
    expect(() => compose({ ...draft, ...invalid })).toThrow()
  expect(() => buildEmail(target.enquiry, draft, true)).toThrow()
})
