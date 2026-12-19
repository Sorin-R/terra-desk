import { hostingerPassword } from './hostinger-imap.ts'
import nodemailer from 'nodemailer'
import { readFileSync } from 'node:fs'
import { rootCertificates } from 'node:tls'
import { mailbox } from '../contracts/shadow.ts'
export function hostingerTransport(
  pass = hostingerPassword(),
  ca = '/private/imap-ca.pem',
  user = mailbox,
) {
  const host = 'smtp.hostinger.com'
  return nodemailer.createTransport({
    host,
    port: 465,
    secure: true,
    auth: {
      user,
      pass,
    },
    tls: {
      ca: [...rootCertificates, readFileSync(ca, 'utf8')],
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      servername: host,
    },
    logger: false,
    debug: false,
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 30000,
  })
}
