import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sample, postFixture, sendFixture } from './fixtures.ts'
import { pool, boss, transaction } from '../packages/database/runtime.ts'
import { capture, hash } from '../packages/database/capture.ts'

await boss.start()
const rolledBack = randomUUID()
let jobEvent = ''
await assert.rejects(
  transaction(async (db) => {
    jobEvent = (
      await capture(
        db,
        'form',
        rolledBack,
        { name: 'Rollback', email: sample.email, subject: 'Test', details: 'No commit', flags: [] },
        hash('test'),
      )
    ).receipt
    assert.equal(
      (await db.query("SELECT FROM pgboss.job WHERE data->>'id'=$1", [jobEvent])).rowCount,
      1,
    )
    throw Error('rollback')
  }),
  /rollback/,
)
assert.equal((await pool.query('SELECT FROM inbox_events WHERE id=$1', [jobEvent])).rowCount, 0)
assert.equal(
  (await pool.query("SELECT FROM pgboss.job WHERE data->>'id'=$1", [jobEvent])).rowCount,
  0,
)
const nonce = randomUUID()
assert.equal((await postFixture(sample, nonce, undefined, false)).status, 401)
assert.equal((await postFixture(sample, nonce, '1600000000')).status, 401)
assert.equal((await postFixture({ ...sample, email: 'bad' })).status, 422)
const first = await postFixture(sample, nonce)
assert.equal(first.status, 202)
const result = await first.json()
assert.equal(result.duplicate, false)
assert.equal((await postFixture(sample, nonce)).status, 409)
assert.equal((await postFixture({ ...sample, details: 'Conflicting content' })).status, 409)
const replays = await Promise.all(
  Array.from({ length: 4 }, async () => (await postFixture()).json()),
)
for (const other of replays) assert.deepEqual(other, { receipt: result.receipt, duplicate: true })
assert.equal((await pool.query('SELECT FROM inbox_events WHERE source=$1', ['form'])).rowCount, 1)
assert.equal((await pool.query("SELECT FROM pgboss.job WHERE name='capture'")).rowCount, 1)
await sendFixture()
await boss.stop()
await pool.end()
console.log(
  'PASS atomic rollback, HMAC, schema, replay, conflict, concurrent retries and local SMTP submission',
)
