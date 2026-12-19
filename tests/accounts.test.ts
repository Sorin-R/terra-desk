import { it, expect, vi, afterEach } from 'vitest'
import { mailAccess } from '../packages/workflows/mail-account.ts'
import { buildReply, buildEmail } from '../packages/workflows/pilot-reply.ts'
import { renderMail } from '../packages/workflows/dashboard-mail.ts'
import { randomUUID } from 'node:crypto'
import { accountInput } from '../packages/contracts/accounts.ts'
import { simpleParser } from 'mailparser'
const c = accountInput.parse({
  business: 'main',
  address: 'buyer@gmail.com',
  label: 'Gmail',
  token: 'aaa bbb ccc',
  provider: 'gmail',
})
afterEach(() => vi.unstubAllGlobals())
it('Gmail binds both transports to the selected mailbox and TLS', async () => {
  const access = await mailAccess(c)
  expect(access.imap()).toMatchObject({
    options: {
      host: 'imap.gmail.com',
      port: 993,
      secure: true,
      auth: { user: c.address, pass: 'aaabbbccc' },
    },
  })
  expect(access.smtp()).toMatchObject({
    options: {
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: c.address, pass: 'aaabbbccc' },
    },
  })
})
it.each([
  ['account@outlook.com', 'smtp-mail.outlook.com'],
  ['work@studio.test', 'smtp.office365.com'],
])('Microsoft delegated OAuth for %s', async (address, host) => {
  const client = randomUUID()
  const token = 'synthetic-access-for-tests'
  const request = vi.fn(async () => Response.json({ access_token: token }))
  vi.stubGlobal('fetch', request)
  const access = await mailAccess({ ...c, provider: 'outlook', client, address })
  expect(request).toHaveBeenCalledWith(
    'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    expect.objectContaining({ redirect: 'error', method: 'POST' }),
  )
  expect(access.imap()).toMatchObject({
    options: { host: 'outlook.office365.com', auth: { user: address, accessToken: token } },
  })
  expect(access.smtp()).toMatchObject({
    options: {
      host,
      port: 587,
      requireTLS: true,
      auth: { type: 'OAuth2', user: address, accessToken: token },
    },
  })
})
it('does not revert to a primary connection on OAuth failure', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 401 }))
  await expect(mailAccess({ ...c, provider: 'outlook', client: randomUUID() })).rejects.toThrow(
    'Refresh failed',
  )
})
it('binds compose, the preview digest and the resulting MIME to one sender', async () => {
  const id = randomUUID()
  const target = {
    enquiry: id,
    subject: 'Website',
    to: 'client@example.test',
    thread: '<first@example.test>',
  }
  const a = buildReply(target, 'Thanks for your enquiry.', true, c.address)
  const b = buildReply(target, 'Thanks for your enquiry.', true)
  expect(a.digest).not.toEqual(b.digest)
  await expect(renderMail(id, a.message, new Date())).rejects.toThrow('Unexpected sender')
  const mime = await renderMail(id, a.message, new Date(), c.address)
  expect((await simpleParser(mime)).from?.value[0]?.address).toBe(c.address)
  const compose = { to: target.to, subject: target.subject, body: a.message.text }
  expect(buildEmail(id, compose, true, c.address).digest).not.toBe(
    buildEmail(id, compose, true).digest,
  )
})
