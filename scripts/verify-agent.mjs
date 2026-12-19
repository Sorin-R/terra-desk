import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { delimiter, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
const project = 'terra-test-agent-' + randomUUID().slice(0, 8)
const root = mkdtempSync(resolve(tmpdir(), 'terra-skills-'))
const env = {
  ...process.env,
  COMPOSE_PROJECT_NAME: project,
  DESK_CONNECTIONS_HOME: root,
  COMPOSE_FILE: ['compose.yaml', 'tests/compose-agent.yaml'].join(delimiter),
  PILOT_TEST_PROJECT: project,
  COMPOSE_PROFILES: 'reply-test',
  DESK_PORT: '14312',
  DB_PORT: '15434',
  MAILPIT_PORT: '18312',
}
const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()
assert.equal(compose('ps', '-aq'), '')
try {
  compose('up', '-d', '--build', '--wait', 'api', 'reply-test', 'mailpit')
  execFileSync(
    process.execPath,
    [
      createRequire(import.meta.url).resolve('@playwright/test/cli'),
      'test',
      'tests/agent.spec.ts',
      '--output=test-results/phase-g',
    ],
    { env, stdio: 'inherit' },
  )
} finally {
  compose('down', '--volumes')
  rmSync(root, { recursive: true, force: true })
}
