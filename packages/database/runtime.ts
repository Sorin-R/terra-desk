import { readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { PgBoss } from 'pg-boss'
import pino from 'pino'
export const role = process.env.ROLE
if (!role || !['api', 'intake', 'worker', 'qualifier', 'dispatcher', 'shadow', 'meta'].includes(role))
  throw Error('Expected local Compose service')
export const log = pino({ base: { role } })
export const key = (name: string) => readFileSync('/keys/' + name, 'utf8')
const config = {
  host: 'db',
  database: 'desk',
  user: role,
  password: key('password'),
  max: 5,
  connectionTimeoutMillis: 5000,
}
export const pool = new pg.Pool(config)
export const boss = new PgBoss({
  ...config,
  registerInstance: false,
  migrate: false,
  schedule: false,
  supervise: role === 'worker',
  superviseIntervalSeconds: 5,
  maintenanceIntervalSeconds: 10,
})
pool.on('error', () => log.error('db.connection_failed'))
boss.on('error', (e) => log.error({ code: (e as NodeJS.ErrnoException).code }, 'queue.failed'))
export async function transaction<T>(fn: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await fn(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}
export async function heartbeat() {
  await pool.query(
    'INSERT INTO heartbeats VALUES($1,now()) ON CONFLICT(service) DO UPDATE SET checked=now()',
    [role],
  )
  writeFileSync('/tmp/alive', '')
}
