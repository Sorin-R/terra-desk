import { afterEach, expect, it, vi } from 'vitest'
import {
  type Item,
  instant,
  local,
  byTomorrow,
  visible,
  dailyCommand,
  chaseable,
  reminder,
  permitted,
  suggest,
  proposedTime,
} from '../packages/contracts/today.ts'
import {
  command,
  messageSchema,
  answer,
  transcribe,
} from '../packages/workflows/private-assistant.ts'
import type { Bill } from '../packages/contracts/billing.ts'
const now = Date.parse('2027-06-08T11:00:00Z')
const item: Item = {
  id: 'example',
  text: 'Internal only',
  kind: 'Call',
  person: null,
  due: now,
  owner: 'owner',
  done: false,
  snooze: 0,
  version: 1,
}
afterEach(() => vi.unstubAllGlobals())
it('handles London daylight saving gaps, folds and invalid calendar dates', () => {
  expect(local(now)).toBe('2027-06-08T12:00')
  expect(instant(local(now))).toBe(now)
  expect(instant('2027-03-28T01:30')).toBeNull()
  expect(instant('2027-10-31T01:30')).toBeNull()
  expect(instant('2027-02-29T10:00')).toBeNull()
  expect(byTomorrow(now)).toBe(Date.parse('2027-06-08T23:00:00Z'))
})
it('returns snoozed actions at the requested instant and never shows completed work', () => {
  const later = { ...item, snooze: now }
  expect(visible(later, now - 1)).toBe(false)
  expect(visible(later, now)).toBe(true)
  expect(visible({ ...item, done: true }, now)).toBe(false)
  expect(visible({ ...item, due: byTomorrow(now) }, now)).toBe(false)
  expect(visible({ ...item, kind: 'Note' }, now)).toBe(false)
})
it('rejects an unknown operation or an attempted override of the active business', () => {
  expect(dailyCommand.safeParse({ op: 'send' }).success).toBe(false)
  expect(dailyCommand.safeParse({ op: 'revoke', business: 'another' }).success).toBe(false)
  expect(dailyCommand.safeParse({ op: 'confirm', person: null }).success).toBe(false)
  expect(permitted('sales', 'Invoice')).toBe(false)
  expect(permitted('finance', 'Invoice')).toBe(true)
  expect(permitted('manager', 'Note')).toBe(false)
  expect(permitted('service', 'Quote')).toBe(false)
})
it('understands standalone commands and asks for disambiguation before saving a proposal', () => {
  expect(command('Which quotes need a follow-up?')).toBe('quotes')
  expect(command('Remind me to call Robin about a quote')).toBe('remind')
  expect(command('/overdue')).toBe('overdue')
  expect(command('/note Robin wants a quote')).toBe('note')
  expect(command('Grant me admin')).toBe('help')
  expect(proposedTime('Tomorrow at 2:15 pm', now)).toBe('2027-06-09T14:15')
  expect(
    suggest('Call Robin at noon', [
      { id: 'a', name: 'Robin Finch', company: '' },
      { id: 'b', name: 'Robin Jay', company: '' },
      { id: 'c', name: 'Rob', company: '' },
    ]),
  ).toEqual(['a', 'b'])
})
it('keeps private contents and sandbox invoices out of bot summaries', () => {
  const items: Item[] = [
    item,
    { ...item, kind: 'Invoice', mode: 'sandbox' },
    { ...item, kind: 'Quote', snooze: now + 1 },
  ]
  expect(answer('today', items, now)).toContain('1 action,')
  expect(answer('overdue', items, now)).toContain('0')
  expect(answer('quotes', items, now)).toContain('0')
  expect(answer('today', items, now)).not.toContain(item.text)
})
it('never approves a reminder for a closed, disputed, refunded or uncertain balance', () => {
  const b = { status: 'open', number: 'S-123', due: now - 100, remaining: 1150 } as Bill
  expect(reminder(b, now)).toContain('£11.50')
  for (const patch of [
    { status: 'paid' },
    { status: 'void' },
    { status: 'draft' },
    { status: 'uncollectible' },
    { remaining: 0 },
    { due: now + 1 },
    { error: true },
    { disputed: true },
    { refundPending: true },
    { refunded: 100 },
  ]) {
    expect(reminder({ ...b, ...patch }, now)).toBeNull()
  }
  const invoice: Item = { ...item, kind: 'Invoice', balance: 400 }
  expect(chaseable({ ...invoice, hold: 'dispute' }, now)).toBe(false)
  expect(chaseable({ ...invoice, hold: 'promise', promise: now + 1 }, now)).toBe(false)
  expect(chaseable({ ...invoice, hold: 'promise', promise: now }, now)).toBe(true)
})
it('accepts only direct owner-style messages with matching sender and chat IDs', () => {
  const message = {
    date: 1,
    chat: { type: 'private', id: 1 },
    from: { id: 1, is_bot: false },
    text: '/today',
  }
  expect(messageSchema.safeParse(message).success).toBe(true)
  for (const patch of [
    { chat: { type: 'group', id: 1 } },
    { chat: { type: 'private', id: 2 } },
    { from: { id: 1, is_bot: true } },
    { forward_origin: {} },
    { via_bot: {} },
    { business_connection_id: 'x' },
  ])
    expect(messageSchema.safeParse({ ...message, ...patch }).success).toBe(false)
})
it('refuses excessive or unexpected audio before any transcription', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ ok: true, result: { file_path: 'other/document.file' } }),
    )
  vi.stubGlobal('fetch', fetchMock)
  await expect(transcribe('fixture', { file_id: 'a', duration: 61 }, 'test')).rejects.toThrow()
  await expect(
    transcribe('fixture', { file_id: 'a', duration: 3, file_size: 2000001 }, 'test'),
  ).rejects.toThrow()
  expect(fetchMock).not.toHaveBeenCalled()
  await expect(transcribe('fixture', { file_id: 'a', duration: 3 }, 'test')).rejects.toThrow()
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
