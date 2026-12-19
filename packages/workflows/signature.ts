import { createHmac, timingSafeEqual } from 'node:crypto'
export function signature(key: string, time: string, nonce: string, raw: Buffer) {
  return createHmac('sha256', key)
    .update(time + '.' + nonce + '.')
    .update(raw)
    .digest('hex')
}
export function verify(
  key: string,
  time: string,
  nonce: string,
  raw: Buffer,
  mac: string,
  now = Date.now(),
) {
  if (
    !/^\d{10}$/.test(time) ||
    Math.abs(now - Number(time) * 1000) > 300000 ||
    !/^[\w-]{16,80}$/.test(nonce) ||
    !/^([a-f0-9]{64})$/.test(mac)
  )
    return false
  return timingSafeEqual(Buffer.from(signature(key, time, nonce, raw)), Buffer.from(mac))
}
