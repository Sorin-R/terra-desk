import { expect, it } from 'vitest'
import { canReply, type PilotStatus } from '../packages/contracts/pilot.ts'
import { parseMail } from '../apps/intake/parse.ts'
import { urgency } from '../apps/dashboard/activity.ts'
const chosen: PilotStatus = {
  case_id: 'example',
  message_id: '<request@studio.example>',
  mode: 'controlled',
  version: 2,
  selected: true,
  grade: 'checked',
  requested: true,
  pause: null,
  manual: null,
}
it('requires the checked version of a specifically requested controlled reply', () => {
  expect(canReply(chosen)).toBe(true)
  expect(canReply({ ...chosen, grade: 'corrected' })).toBe(true)
  const blocks: Partial<PilotStatus>[] = [
    { mode: 'shadow' },
    { mode: 'off' },
    { grade: null },
    { selected: false },
    { selected: null },
    { requested: false },
    { manual: '2026-12-14T11:00Z' },
    ...['bounce', 'follow-up', 'opt-out', 'conflict', 'manual'].map((pause) => ({ pause })),
  ]
  for (const patch of blocks) expect(canReply({ ...chosen, ...patch })).toBe(false)
})
it('preserves thread identifiers and flags related mail before qualification', async () => {
  const msg = await parseMail(
    Buffer.from(
      [
        'From: Sam <pilot@studio.example>',
        'Message-ID: <second@studio.example>',
        'References: <first@studio.example>',
        'In-Reply-To: <response@terra.test>',
        'Subject: Updated brief',
        '',
        'Need changes',
      ].join('\r\n'),
    ),
  )
  expect(msg.messageId).toBe('<second@studio.example>')
  expect(msg.references).toEqual(['<response@terra.test>', '<first@studio.example>'])
  expect(msg.flags).toContain('Verify existing thread before replying')
})
it('counts a manual response or verified capture and leaves an uncertain submission outstanding', () => {
  const item = {
    id: 'one',
    source: 'imap' as const,
    info: { name: 'Sam', email: 'sam@example.test', subject: 'Test', details: 'Hello', flags: [] },
    received: '2026-12-10T09:00Z',
    due: '2026-12-11T09:00Z',
    warning: '2026-12-10T15:00Z',
    review: 'approved',
  }
  const now = Date.parse('2026-12-14T09:00Z')
  for (const delivery of ['queued', 'sending', 'unknown', 'blocked'])
    expect(urgency({ ...item, delivery }, now)).toBe('Overdue')
  expect(urgency({ ...item, manual: '2026-12-14T08:00Z' }, now)).toBe('Replied')
  expect(urgency({ ...item, delivery: 'accepted' }, now)).toBe('Captured')
})
