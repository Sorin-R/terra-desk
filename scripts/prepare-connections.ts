import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fromMeta, writeSettings } from '../packages/workflows/connection-env.ts'
import { metaConfig } from '../packages/workflows/meta.ts'

if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) throw Error('Run from Windows')
const base = join(process.env.LOCALAPPDATA, 'TerraDeskCommunity', 'EnquiryDesk')
const root = join(base, 'Connections', 'terra-desk-community')
mkdirSync(root, { recursive: true })
const owner = execFileSync('whoami.exe', [], { encoding: 'utf8' }).trim()
execFileSync(
  'icacls.exe',
  [root, '/inheritance:r', '/grant:r', owner + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'],
  { stdio: 'ignore' },
)
for (const name of ['meta', 'hostinger', 'whatsapp']) mkdirSync(join(root, name), { recursive: true })
const ca = join(base, 'Hostinger', 'imap-ca.pem')
if (existsSync(ca)) copyFileSync(ca, join(root, 'hostinger', 'imap-ca.pem'))
// Mark prior settings without copying either password or API key to the dashboard.
for (const [name, path] of [
  ['hostinger', join(base, 'Hostinger', 'imap-password')],
  ['anthropic', join(base, '.env')],
] as const) {
  if (existsSync(path)) writeFileSync(join(root, name + '.legacy'), '')
}
const legacy = join(base, 'Meta', 'config.json')
if (existsSync(legacy) && !existsSync(join(root, 'meta', '.env'))) {
  try {
    const config = metaConfig.parse({
      ...JSON.parse(readFileSync(legacy, 'utf8').replace(/^\uFEFF/, '')),
      verifyToken: readFileSync(join(base, 'Meta', 'verify-token'), 'utf8').trim(),
    })
    writeSettings(join(root, 'meta'), fromMeta(config))
  } catch {
    throw Error('Existing Meta settings could not be imported. Check the private configuration.')
  }
}
console.log('Private dashboard settings folder prepared.')
