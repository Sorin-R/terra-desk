import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const project = 'terra-test-meta-' + randomUUID().slice(0, 8)
const root = mkdtempSync(join(tmpdir(), 'terra-meta-fixture-'))
mkdirSync(join(root, project, 'meta'), { recursive: true })
mkdirSync(join(root, project, 'whatsapp'), { recursive: true })
const env = {
  ...process.env,
  DESK_CONNECTIONS_HOME: root,
  COMPOSE_FILE: ['compose.yaml', 'compose.verify-meta.yaml'].join(delimiter),
  COMPOSE_PROJECT_NAME: project,
  COMPOSE_PROFILES: 'meta-test',
  DESK_PORT: '14310',
  DB_PORT: '15432',
}
const compose = (...args) =>
  execFileSync('docker', ['compose', ...args], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim()
assert.equal(compose('ps', '-aq'), '')
try {
  compose('up', '-d', '--build', '--wait', 'api', 'meta-test')
  execFileSync(
    process.execPath,
    [
      createRequire(import.meta.url).resolve('@playwright/test/cli'),
      'test',
      'tests/connections.spec.ts',
      'tests/meta.spec.ts',
    ],
    { env, stdio: 'inherit' },
  )
} finally {
  compose('down', '--volumes')
  rmSync(root, { recursive: true, force: true })
}
