import { readFileSync } from 'node:fs'
import { createCipheriv, createDecipheriv, randomBytes, createHmac } from 'node:crypto'
const key = Buffer.from(readFileSync('/shadowdata/key', 'utf8'), 'hex')
export const fingerprint = (value: string) => createHmac('sha256', key).update(value).digest('hex')
export function seal(value: unknown, id: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from('hostinger:' + id))
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ])
}
export function open(payload: Buffer, id: string) {
  const cipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12))
  cipher.setAAD(Buffer.from('hostinger:' + id))
  cipher.setAuthTag(payload.subarray(-16))
  return JSON.parse(
    Buffer.concat([cipher.update(payload.subarray(12, -16)), cipher.final()]).toString(),
  )
}
