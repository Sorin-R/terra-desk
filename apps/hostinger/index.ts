import { releaseReader } from '../../packages/database/session.ts'
import { extraAccounts } from '../../packages/database/accounts.ts'
import { mailAccess } from '../../packages/workflows/mail-account.ts'
import { cleanFilters } from '../../packages/database/inbox-filter.ts'
import { ImapFlow } from 'imapflow'
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { hostingerIMAP, passwordFile } from '../../packages/workflows/hostinger-imap.ts'
import { setTimeout as wait } from 'node:timers/promises'
import { pool, log, role } from '../../packages/database/runtime.ts'
import { liveFolder, shadowConfig } from '../../packages/contracts/shadow.ts'
import { scan, indexLegacyMail } from './scan.ts'

if (role !== 'shadow') throw Error('Expected isolated shadow role')
let client: ImapFlow | undefined
let blocked: string | undefined
let currentVersion = ''
let failureCount = 0
let previous = ''
async function check() {
  const version =
    statSync('/settings/.env', { throwIfNoEntry: false })?.mtimeMs.toString() ??
    'legacy-' + statSync(passwordFile).mtimeMs
  if (version !== currentVersion) {
    client?.close()
    client = undefined
    currentVersion = version
    blocked = undefined
    failureCount = 0
  }
  if (version === blocked) return 'authentication_required'
  const config = shadowConfig.parse(
    JSON.parse(readFileSync('/private/inbox-baseline.json', 'utf8')),
  )
  if (!client?.usable) {
    client = hostingerIMAP(125000)
    const current = client
    current.on('error', () => current.close())
    try {
      await client.connect()
    } catch (e) {
      if ((e as { authenticationFailed?: boolean }).authenticationFailed) {
        blocked = version
        client.close()
        return 'authentication_required'
      }
      throw e
    }
  }
  await client.noop()
  return scan(client, config)
}
async function tick() {
  const lease = await pool.connect()
  let acquired: boolean | undefined
  try {
    const {
      rows: [lock],
    } = await lease.query('SELECT pg_try_advisory_lock(43102) acquired')
    acquired = lock.acquired
    if (!acquired) return
    let status: string
    try {
      await indexLegacyMail()
      status = await check()
      failureCount = 0
    } catch (e) {
      client?.close()
      client = undefined
      const code = (e as { code?: string }).code
      status =
        code === 'ENOENT' || (e instanceof Error && e.name === 'ZodError')
          ? 'configuration_required'
          : 'connection_error'
      failureCount++
    }
    const ok = status === 'online'
    await lease.query(
      "INSERT INTO shadow_watch(status,scope,folder,last_ok) VALUES($1,'inbox',$2,CASE WHEN $3 THEN now() END) ON CONFLICT(singleton) DO UPDATE SET status=EXCLUDED.status,scope=EXCLUDED.scope,folder=EXCLUDED.folder,checked=now(),last_ok=coalesce(EXCLUDED.last_ok,CASE WHEN shadow_watch.folder=EXCLUDED.folder THEN shadow_watch.last_ok END)",
      [status, liveFolder, ok],
    )
    await cleanFilters(lease)
    // A historical Upwork import gets the same retention window as the review queue.
    await lease.query(
      "DELETE FROM shadow_enquiries WHERE received < now()-interval '12 months' AND (NOT is_upwork OR captured < now()-interval '12 months')",
    )
    if (status !== previous) {
      log.info({ status }, 'shadow.status')
      previous = status
    }
    writeFileSync('/tmp/alive', '')
  } finally {
    if (acquired) await releaseReader(lease)
    else lease.release(acquired === undefined)
  }
}
// Keep a slow or unreachable secondary provider off the primary reader loop.
const scanning = new Set<string>()
async function secondary() {
  for (const c of await extraAccounts(true)) {
    if (scanning.has(c.id) || !c.start) continue
    scanning.add(c.id)
    const start = c.start
    void (async () => {
      let imap: ImapFlow | undefined
      let status = 'connection_error'
      try {
        const access = await mailAccess(c)
        const client = (imap = access.imap())
        client.on('error', () => client.close())
        await client.connect()
        status = await scan(client, start, c.id)
      } finally {
        imap?.close()
        await pool.query(
          'UPDATE desk_accounts SET status=$2,checked=now() WHERE id=$1 AND active',
          [c.id, status],
        )
      }
    })()
      .catch(() => log.warn('mail.secondary_unavailable'))
      .finally(() => scanning.delete(c.id))
  }
}
setInterval(() => void secondary().catch(() => log.warn('mail.secondary_check_failed')), 30000)
void secondary().catch(() => log.warn('mail.secondary_check_failed'))
for (;;) {
  try {
    await tick()
  } catch {
    log.warn('shadow.storage_unavailable')
  }
  await wait(failureCount ? 60000 : 30000)
}
