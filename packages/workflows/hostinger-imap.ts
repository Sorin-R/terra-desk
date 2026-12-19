import { readSettings } from './connection-env.ts'
import { ImapFlow } from 'imapflow'
import { readFileSync } from 'node:fs'
import { rootCertificates } from 'node:tls'
import { mailbox } from '../contracts/shadow.ts'

export const passwordFile = '/private/imap-password'
export function hostingerPassword() {
  return (
    readSettings('/settings').HOSTINGER_PASSWORD ??
    readFileSync(passwordFile, 'utf8').replace(/[\r\n]+$/, '')
  )
}
export function hostingerIMAP(
  socketTimeout: number,
  pass = hostingerPassword(),
  ca = '/private/imap-ca.pem',
  user = mailbox,
) {
  const host = 'imap.hostinger.com'
  if (!pass) throw Error('Mailbox password missing')
  return new ImapFlow({
    host,
    port: 993,
    secure: true,
    auth: { user, pass },
    tls: {
      servername: host,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
      ca: [...rootCertificates, readFileSync(ca, 'utf8')],
    },
    logger: false,
    logRaw: false,
    disableAutoIdle: true,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout,
  })
}
