import { it, expect, vi } from 'vitest'
import { simpleParser } from 'mailparser'
import { fileSentCopy } from '../packages/workflows/sent-copy.ts'
import { submitMail, renderMail } from '../packages/workflows/dashboard-mail.ts'
import { mailbox } from '../packages/contracts/shadow.ts'
import { messageId } from '../packages/workflows/delivery-check.ts'
const mail = {
  from: mailbox,
  to: 'pilot@example.test',
  subject: 'Estimate',
  text: 'Résumé £200\n\nThanks.',
}
const copy = {
  id: '10eb0000-0000-4000-8000-000000000111',
  raw: Buffer.from('copy'),
  date: new Date(),
  verifyOnly: false,
}
const id = messageId(copy.id)
function mock() {
  let saved = false
  const imap = {
    list: async () => [
      {
        path: 'INBOX.Sent',
        listed: true,
        flags: new Set(),
        specialUse: '\\Sent',
        specialUseSource: 'extension',
      },
    ],
    mailboxOpen: async () => ({ path: 'INBOX.Sent', readOnly: true }),
    search: vi.fn(async (): Promise<number[] | false> => (saved ? [22] : [])),
    append: vi.fn(async () => {
      saved = true
    }),
    noop: async () => {},
    fetchOne: async () => ({ headers: Buffer.from('Message-ID: ' + id + '\r\n\r\n') }),
  }
  const reserve = vi.fn(async () => true)
  const run = (verifyOnly = false) =>
    fileSentCopy(
      imap as unknown as Parameters<typeof fileSentCopy>[0],
      { ...copy, verifyOnly },
      reserve,
    )
  return { imap, reserve, run }
}
it('uses the server Sent designation and avoids duplicate filing on replay', async () => {
  const { imap, run, reserve } = mock()
  await run()
  await run()
  expect(imap.search).toHaveBeenCalledWith({ header: { 'Message-ID': id } }, { uid: true })
  expect(imap.append).toHaveBeenCalledWith('INBOX.Sent', copy.raw, ['\\Seen'], copy.date)
  expect(imap.append).toHaveBeenCalledTimes(1)
  expect(reserve).toHaveBeenCalledTimes(1)
})
it('only verifies after a lost APPEND acknowledgement', async () => {
  const { imap, run } = mock()
  imap.append.mockImplementationOnce(async () => {
    throw Error('lost')
  })
  await expect(run()).rejects.toThrow('lost')
  await expect(run(true)).rejects.toThrow('verification_pending')
  imap.search.mockResolvedValueOnce([22])
  await run(true)
  expect(imap.append).toHaveBeenCalledTimes(1)
})
it('never appends after a failed search, ambiguous match, incorrect ID, lost claim or missing Sent designation', async () => {
  const { imap, run, reserve } = mock()
  imap.search.mockResolvedValueOnce(false).mockResolvedValueOnce([1, 2]).mockResolvedValueOnce([5])
  await expect(run()).rejects.toThrow('search_unavailable')
  await expect(run()).rejects.toThrow('conflicting_copies')
  imap.fetchOne = async () => ({ headers: Buffer.from('Message-ID: ' + id + '-extra') })
  await expect(run()).rejects.toThrow('message_id_mismatch')
  reserve.mockResolvedValueOnce(false)
  await expect(run()).rejects.toThrow('verification_pending')
  imap.list = async () => []
  await expect(run()).rejects.toThrow('sent_folder_unavailable')
  expect(imap.append).not.toHaveBeenCalled()
})
it('keeps Unicode, date and message ID, and uses the same bytes for SMTP', async () => {
  const raw = await renderMail(copy.id, mail, copy.date)
  const parsed = await simpleParser(raw)
  expect(parsed.messageId).toBe(id)
  expect(parsed.text?.trim()).toEqual(mail.text)
  const sendMail = vi
    .fn()
    .mockResolvedValueOnce({ response: '250 OK', accepted: [mail.to] })
    .mockRejectedValueOnce({ responseCode: 550 })
    .mockRejectedValueOnce(Error('lost'))
    .mockResolvedValueOnce({ response: '250 OK', accepted: ['other@example.test'] })
  const smtp = { sendMail } as unknown as Parameters<typeof submitMail>[0]
  for (const state of ['accepted', 'rejected', 'unknown', 'unknown']) {
    expect((await submitMail(smtp, mail, raw)).state).toBe(state)
  }
  expect(sendMail).toHaveBeenCalledWith({ raw, envelope: { from: mailbox, to: [mail.to] } })
  expect(sendMail).toHaveBeenCalledTimes(4)
})
