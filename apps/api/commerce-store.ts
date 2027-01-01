import type { PoolClient } from 'pg'
import { fingerprint, open, seal } from '../../packages/database/shadow.ts'
import { deny } from './audit.ts'
import { dailyBilling } from './billing.ts'
import type { Action, Fee, Result } from '../../packages/contracts/commerce.ts'
import { ledger, reconcile } from '../../packages/workflows/ledger.ts'

const key = (b: string, k: string, id: string) => JSON.stringify(['commerce', b, k, id])
export async function list<T>(db: PoolClient, b: string, k: string): Promise<T[]> {
  return (
    await db.query('SELECT id,payload FROM commerce_store WHERE business=$1 AND kind=$2', [b, k])
  ).rows.map((r) => open(r.payload, key(b, k, r.id)))
}
export async function load<T>(
  db: PoolClient,
  b: string,
  k: string,
  id = 'main',
): Promise<T | null> {
  const row = (
    await db.query('SELECT payload FROM commerce_store WHERE business=$1 AND kind=$2 AND id=$3', [
      b,
      k,
      id,
    ])
  ).rows[0]
  return row ? open(row.payload, key(b, k, id)) : null
}
export async function put(db: PoolClient, b: string, k: string, data: unknown, id = 'main') {
  await db.query(
    'INSERT INTO commerce_store VALUES($1,$2,$3,$4) ON CONFLICT(business,kind,id) DO UPDATE SET payload=excluded.payload',
    [b, k, id, seal(data, key(b, k, id))],
  )
}
export async function books(
  db: PoolClient,
  b: string,
  a: Extract<Action, { op: 'ledger' | 'import' }>,
): Promise<Result> {
  const mode = a.op === 'ledger' ? a.period.mode : a.mode
  const data = await dailyBilling(db, b, mode)
  const k = 'fees:' + mode
  if (a.op === 'ledger') return { books: ledger(data, await list<Fee>(db, b, k), a.period) }
  let statement
  try {
    statement = reconcile(data, a.csv)
  } catch (e) {
    return deny((e as Error).message, 422)
  }
  let added = 0
  for (const f of statement.fees) {
    const id = fingerprint(f.reference)
    const prior = await load<Fee>(db, b, k, id)
    if (prior) {
      if (JSON.stringify(f) !== JSON.stringify(prior))
        deny('Fee reference already exists with different details. Import cancelled.', 409)
      continue
    }
    await put(db, b, k, f, id)
    added++
  }
  return { added, matched: statement.matched }
}
