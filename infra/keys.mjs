import { randomBytes } from 'node:crypto'
import { writeFileSync, existsSync, chownSync } from 'node:fs'
// Private Docker volumes only. Never copy key material into the synced checkout.
for (const path of [
  'admin/password',
  'api/password',
  'worker/password',
  'qualifier/password',
  'dispatcher/password',
  'shadow/password',
  'meta/password',
  'shadowdata/key',
  'intake/password',
  'api/webhook',
  'api/session',
  'data/key',
]) {
  const file = '/secrets/' + path
  if (!existsSync(file))
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o400 })
  chownSync(file, path.startsWith('admin/') ? 70 : 1000, 0)
}
