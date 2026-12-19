import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import type { Credentials } from '../contracts/accounts.ts'
import { hostingerIMAP } from './hostinger-imap.ts'
import { hostingerTransport } from './hostinger-smtp.ts'

export async function mailAccess(c: Credentials, ca = '/private/imap-ca.pem') {
  const user = z.email().parse(c.address)
  if (c.provider === 'hostinger')
    return {
      imap: () => hostingerIMAP(60000, c.token, ca, user),
      smtp: () => hostingerTransport(c.token, ca, user),
    }
  if (c.provider !== 'gmail' && c.provider !== 'outlook') throw Error('Not a mailbox')
  const outlook = c.provider === 'outlook'
  const personal = /@(outlook|live|hotmail|msn)\.[a-z.]+$/i.test(user)
  let accessToken = ''
  if (outlook) {
    if (!c.client) throw Error('Microsoft client ID required')
    const response = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      body: new URLSearchParams({
        client_id: c.client,
        grant_type: 'refresh_token',
        refresh_token: c.token,
        ...(c.clientSecret ? { client_secret: c.clientSecret } : {}),
      }),
    })
    if (!response.ok) throw Error('Refresh failed')
    accessToken = z
      .object({ access_token: z.string().min(20) })
      .parse(await response.json()).access_token
  }
  const pass = c.token.replace(/\s/g, '')
  const tls = { minVersion: 'TLSv1.2' as const, rejectUnauthorized: true }
  return {
    imap: () =>
      new ImapFlow({
        host: outlook ? 'outlook.office365.com' : 'imap.gmail.com',
        port: 993,
        secure: true,
        tls,
        auth: outlook ? { user, accessToken } : { user, pass },
        disableAutoIdle: true,
        logger: false,
        logRaw: false,
        connectionTimeout: 12000,
        socketTimeout: 60000,
      }),
    smtp: () =>
      nodemailer.createTransport({
        host: outlook
          ? personal
            ? 'smtp-mail.outlook.com'
            : 'smtp.office365.com'
          : 'smtp.gmail.com',
        port: outlook ? 587 : 465,
        secure: !outlook,
        requireTLS: true,
        tls,
        auth: outlook ? { type: 'OAuth2' as const, user, accessToken } : { user, pass },
        disableFileAccess: true,
        disableUrlAccess: true,
        logger: false,
        debug: false,
        connectionTimeout: 12000,
        socketTimeout: 30000,
      }),
  }
}
export async function checkMailbox(c: Credentials) {
  const access = await mailAccess(c, '/connections/hostinger/imap-ca.pem')
  const client = access.imap()
  client.on('error', () => client.close())
  try {
    await client.connect()
    const box = await client.mailboxOpen('INBOX', { readOnly: true })
    if (!box.readOnly || box.path !== 'INBOX' || !box.uidNext)
      throw Error('Missing read-only mailbox')
    await access.smtp().verify()
    return {
      folder: 'INBOX' as const,
      validity: String(box.uidValidity),
      baseline: box.uidNext - 1,
    }
  } finally {
    client.close()
  }
}
