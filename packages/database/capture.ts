import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { PoolClient } from 'pg'
import type { Enquiry } from '../contracts/index.ts'
import { boss } from './runtime.ts'
const dataKey = Buffer.from(readFileSync('/data/key', 'utf8'), 'hex')
export const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
export function encrypt(value: string, aad: string) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', dataKey, iv)
  c.setAAD(Buffer.from(aad))
  return Buffer.concat([iv, c.update(value, 'utf8'), c.final(), c.getAuthTag()])
}
export function decrypt(value: Buffer, aad: string) {
  const c = createDecipheriv('aes-256-gcm', dataKey, value.subarray(0, 12))
  c.setAAD(Buffer.from(aad))
  c.setAuthTag(value.subarray(-16))
  return Buffer.concat([c.update(value.subarray(12, -16)), c.final()]).toString('utf8')
}
export class Conflict extends Error {}
export async function capture(
  db: PoolClient,
  source: 'imap' | 'form',
  sourceKey: string,
  info: Enquiry,
  digest: string,
  received = new Date(),
) {
  const record = await db.query<{ id: string }>(
    `INSERT INTO inbox_events(source,source_key,digest,payload,received) VALUES($1,$2,$3,$4,$5)
 ON CONFLICT DO NOTHING RETURNING id`,
    [source, sourceKey, digest, encrypt(JSON.stringify(info), source + ':' + sourceKey), received],
  )
  const id = record.rows[0]?.id
  if (!id) {
    const existing = (
      await db.query('SELECT id,digest FROM inbox_events WHERE source=$1 AND source_key=$2', [
        source,
        sourceKey,
      ])
    ).rows[0]
    if (existing.digest !== digest) throw new Conflict()
    return { receipt: existing.id as string, duplicate: true }
  }
  // The job and event must be visible together or not at all.
  const job = await boss.send(
    'capture',
    { id },
    { db: { executeSql: (sql, params) => db.query(sql, params) } },
  )
  if (!job) throw Error('queue_rejected')
  return { receipt: id, duplicate: false }
}
