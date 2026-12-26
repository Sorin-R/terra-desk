import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const inbox = process.argv.includes('--inbox')
const project = 'terra-test-pilot-' + randomUUID().slice(0, 8)
const env = {
  ...process.env,
  COMPOSE_PROJECT_NAME: project,
  PILOT_TEST_PROJECT: project,
  COMPOSE_PROFILES: 'reply-test',
  DESK_PORT: '14310',
  MAILPIT_PORT: '18310',
  DB_PORT: '15432',
}
const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()
assert.equal(compose('ps', '-aq'), '')
try {
  compose('up', '-d', '--build', '--wait', 'api', ...(inbox ? ['imap'] : ['reply-test', 'mailpit']))
  const require = createRequire(import.meta.url)
  execFileSync(
    process.execPath,
    [
      require.resolve('@playwright/test/cli'),
      'test',
      ...(inbox
        ? [
            'tests/hostinger-overview.spec.ts',
            'tests/message-cards.spec.ts',
            'tests/upwork.spec.ts',
            'tests/zz-hostinger.spec.ts',
          ]
        : ['tests/pilot-reply.spec.ts', 'tests/session.spec.ts']),
    ],
    { env, stdio: 'inherit' },
  )
} finally {
  compose('down', '--volumes')
}
