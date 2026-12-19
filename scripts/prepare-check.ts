import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pool } from '../packages/database/runtime.ts'
import { seal } from '../packages/database/shadow.ts'
import { deliveryCheck } from '../packages/workflows/delivery-check.ts'
const purpose = process.argv.includes('--sent-copy') ? 'sent-copy' : 'dashboard'
const { message, digest } = deliveryCheck(readFileSync(0, 'utf8').trim(), purpose)
const id = randomUUID()
try {
  const result = await pool.query(
    'INSERT INTO delivery_check(id,digest,preview,purpose) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [id, digest, seal(message, id), purpose],
  )
  console.log(result.rowCount ? 'Test preview prepared' : 'Test already registered. No change.')
} finally {
  await pool.end()
}
