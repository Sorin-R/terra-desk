// Deliberately interrupt only a new, disposable Compose project.
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const project = 'terra-test-' + randomUUID().slice(0, 8)
const env = {
  ...process.env,
  COMPOSE_PROJECT_NAME: project,
  // Confine test recipients and mailbox checks to the disposable provider fixtures.
  PILOT_TEST_PROJECT: project,
  DESK_PORT: '14311',
  MAILPIT_PORT: '18311',
  DB_PORT: '15433',
}
const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    // A first run downloads dependencies and builds the image before waiting for health.
    timeout: args[0] === 'up' ? 900000 : 360000,
  }).trim()
const sql = (query) =>
  compose(
    'exec',
    '-T',
    'db',
    'psql',
    '-U',
    'postgres',
    '-d',
    'desk',
    '-At',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    query,
  )
async function until(query, target, seconds = 90) {
  const end = Date.now() + seconds * 1000
  while (Date.now() < end) {
    if (sql(query) === target) return
    await wait(1500)
  }
  throw Error('Timed out waiting for ' + query + ' = ' + target + ' (got ' + sql(query) + ')')
}
let blocker
assert.equal(compose('ps', '-aq'), '')
try {
  compose('up', '-d', '--build', '--wait', '--wait-timeout', '100')
  console.log(compose('exec', '-T', 'qualifier', 'node', '--import', 'tsx', 'scripts/check-sdk.ts'))
  const url = 'http://127.0.0.1:' + env.DESK_PORT
  assert.equal((await fetch(url + '/v1/cases')).status, 401)
  assert.equal((await fetch(url + '/v1/login', { method: 'POST' })).status, 403)
  // Hold inserts inside a real worker transaction until it is killed.
  blocker = spawn(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'db',
      'psql',
      '-U',
      'postgres',
      '-d',
      'desk',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { env, stdio: ['pipe', 'ignore', 'inherit'] },
  )
  blocker.stdin.write('BEGIN; LOCK TABLE cases IN ACCESS EXCLUSIVE MODE;\n')
  await until(
    "SELECT count(*) FROM pg_locks WHERE relation='cases'::regclass AND mode='AccessExclusiveLock' AND granted",
    '1',
    20,
  )
  console.log(compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'scripts/check-capture.ts'))
  await until(
    "SELECT count(*) FROM pg_locks WHERE relation='cases'::regclass AND NOT granted",
    '1',
    25,
  )
  assert.equal(sql("SELECT count(*) FROM pgboss.job WHERE name='capture' AND state='active'"), '1')
  compose('kill', '-s', 'SIGKILL', 'worker')
  blocker.stdin.end('ROLLBACK;\n')
  await until(
    "SELECT count(*) FROM pg_locks WHERE relation='cases'::regclass AND mode='AccessExclusiveLock'",
    '0',
    15,
  )
  assert.equal(sql('SELECT count(*) FROM cases'), '0')
  compose('start', 'worker')
  await until(
    "SELECT count(*) FROM pgboss.job WHERE name='capture' AND state='completed'",
    '2',
    155,
  )
  assert.equal(sql('SELECT count(*) FROM cases'), '2')
  assert.equal(sql('SELECT count(DISTINCT source) FROM inbox_events'), '2')
  assert.equal(sql("SELECT count(*) FROM pgboss.job WHERE name='capture' AND retry_count>0"), '1')
  console.log('PASS forced mid-transaction worker restart and durable retry')
  compose('restart', 'intake')
  await wait(9000)
  assert.equal(sql('SELECT count(*) FROM inbox_events'), '2')
  await until("SELECT count(*) FROM lead_reviews WHERE state='ready'", '2', 25)
  assert.equal(sql('SELECT count(*) FROM lead_drafts'), '2')
  assert.equal(sql("SELECT count(*) FROM usage_events WHERE provider='local' AND cost_usd=0"), '2')
  assert.equal(sql("SELECT count(*) FROM pgboss.job WHERE name='intake-dead'"), '0')
  console.log('PASS IMAP cursor and form deduplication')
  const require = createRequire(import.meta.url)
  // Mailbox review has a dedicated GreenMail project in verify-sent.mjs --inbox.
  // Keep its high-volume fixture and request counters independent of the core flow.
  execFileSync(
    process.execPath,
    [
      require.resolve('@playwright/test/cli'),
      'test',
      'tests/dashboard.spec.ts',
      'tests/review.spec.ts',
      'tests/shadow.spec.ts',
      'tests/zz-setup.spec.ts',
      '--output=test-results/core',
    ],
    { env, stdio: 'inherit' },
  )
  compose(
    'exec',
    '-T',
    'api',
    'node',
    '--import',
    'tsx',
    '--input-type=module',
    '-e',
    "import {boss} from './packages/database/runtime.ts'; await boss.start(); await boss.send('capture',{id:'invalid'},{retryLimit:0}); await boss.stop()",
  )
  await until(
    "SELECT count(*) FROM pgboss.job WHERE name='intake-dead' AND state='created'",
    '1',
    25,
  )
  console.log('PASS exhausted job routed to the dead-letter queue')
} catch (e) {
  console.error(
    compose('logs', '--tail=10', 'api', 'worker', 'intake', 'migrate', 'qualifier', 'dispatcher'),
  )
  throw e
} finally {
  blocker?.stdin.end()
  compose('down', '--volumes')
}
