import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { spawnSync } from 'node:child_process'
// Pass the one key through stdin only. No shell expansion, build args or Docker environment.
const base = join(process.env.LOCALAPPDATA || process.env.HOME, 'TerraDeskCommunity', 'EnquiryDesk')
const saved = join(base, 'Connections', 'terra-desk-community', 'anthropic', '.env')
const file = process.env.TERRA_ENV_FILE || (existsSync(saved) ? saved : join(base, '.env'))
const value = parseEnv(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).ANTHROPIC_API_KEY?.trim()
if (!value || !/^sk-ant-[\w-]{24,}$/.test(value))
  throw Error('Set ANTHROPIC_API_KEY in the private Example Studio .env')
const result = spawnSync(
  'docker',
  [
    'compose',
    '-f',
    'compose.yaml',
    '-f',
    'compose.probe.yaml',
    'run',
    '--rm',
    '--no-deps',
    '-T',
    'probe',
  ],
  { input: 'ANTHROPIC_API_KEY=' + value + '\n', encoding: 'utf8', timeout: 120000 },
)
if (result.status === 0)
  console.log('Claude test passed. Open the Orchard Studio sample to inspect the draft and usage.')
else {
  const reason = result.stderr.match(
    /Error: (probe_cap|fixture_mismatch|qualification_failed|model_result|tool_policy|unsafe_output|inconsistent_facts|unsupported_evidence|Expected an unreviewed[^\n]*|Seed the form[^\n]*)/,
  )?.[1]
  console.error(
    'Claude test did not complete:',
    reason ?? 'Check Docker and the qualification run ledger.',
  )
  process.exitCode = 1
}
