import { expect, it } from 'vitest'
import { simpleParser } from 'mailparser'
import { renderMail } from '../packages/workflows/dashboard-mail.ts'

const id = '40e92516-2ce3-4b67-9093-f5695d313677'
const date = new Date('2026-01-10T10:00:00Z')
const message = {
  from: 'studio@example.test',
  to: 'alex+quote@example.test',
  subject: 'Quotation · pottery classes',
  text: 'One group of six at £30 per person.',
}
it('keeps recipient, subject, date and text intact across mail composition and parsing', async () => {
  const raw = await renderMail(id, message, date, message.from)
  const mail = await simpleParser(raw)
  expect(mail.from?.value[0]?.address).toBe(message.from)
  expect(mail.to).toMatchObject({ value: [{ address: message.to }] })
  expect(mail.subject).toBe(message.subject)
  expect(mail.text?.trim()).toBe(message.text)
  expect(mail.date).toEqual(date)
})
it('rejects a mismatched sender before composing any message', async () => {
  await expect(renderMail(id, message, date, 'other@example.test')).rejects.toThrow('Unexpected sender')
})
