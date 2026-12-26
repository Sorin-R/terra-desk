// Run explicitly once on upgrade. This never moves the normal mailbox cursor.
import { readFileSync } from 'node:fs'
import { pool, role, transaction } from '../packages/database/runtime.ts'
import { lockFilters } from '../packages/database/inbox-filter.ts'
import { open } from '../packages/database/shadow.ts'
import { isUpwork } from '../packages/workflows/upwork.ts'
import { hostingerIMAP } from '../packages/workflows/hostinger-imap.ts'
import { shadowConfig, type ShadowContent } from '../packages/contracts/shadow.ts'
import { importUpwork } from '../apps/hostinger/scan.ts'

async function indexRetained() {
  let marked = 0,
    queued = 0
  for (const table of ['shadow_enquiries', 'filter_pending'] as const) {
    let cursor = '00000000-0000-0000-0000-000000000000'
    for (;;) {
      const { rows } = await pool.query<{ id: string; payload: Buffer }>(
        `SELECT id,payload FROM ${table}
       WHERE account='email' AND channel='email' AND NOT is_upwork AND id>$1
       ${table === 'filter_pending' ? 'AND expires>now()' : ''} ORDER BY id LIMIT 100`,
        [cursor],
      )
      if (!rows.length) break
      for (const row of rows) {
        cursor = row.id
        const mail: ShadowContent = open(row.payload, row.id)
        if (!isUpwork('email', mail.source.email) || mail.source.flags.includes('Verify sender'))
          continue
        await transaction(async (db) => {
          await lockFilters(db)
          const indexed = await db.query(
            `UPDATE ${table} SET is_upwork=true
            WHERE id=$1 AND account='email' AND channel='email' AND NOT is_upwork
            ${table === 'filter_pending' ? 'AND expires>now()' : ''}`,
            [row.id],
          )
          if (!indexed.rowCount) return
          marked++
          const result = await db.query(
            `INSERT INTO agent_tasks(id,channel,mode)
             SELECT $1,'email','shadow' FROM agent_modes WHERE channel='email' AND mode<>'off'
             AND (SELECT consent FROM agent_config)
             ON CONFLICT(id) DO UPDATE SET mode='shadow',category=NULL,result=NULL,
              attempt=0,available=now(),finished=NULL,sorted=false,issue=NULL,lease=NULL,version=agent_tasks.version+1
             WHERE agent_tasks.feedback IS NULL AND agent_tasks.finished IS NOT NULL
             AND NOT EXISTS (SELECT FROM sales_deals WHERE id=$1)`,
            [row.id],
          )
          queued += result.rowCount ?? 0
        })
      }
    }
  }
  return { marked, queued }
}
try {
  if (role === 'api' && process.argv[2] === 'index') console.log(await indexRetained())
  else if (role === 'shadow' && process.argv[2] === 'import') {
    const config = shadowConfig.parse(
      JSON.parse(readFileSync('/private/inbox-baseline.json', 'utf8')),
    )
    const client = hostingerIMAP(65000)
    client.on('error', () => client.close())
    try {
      await client.connect()
      console.log({ imported: await importUpwork(client, config) })
    } finally {
      await client.logout().catch(() => client.close())
    }
  } else throw Error('Use index in the API or import in the primary mailbox reader.')
} catch {
  console.error(
    'Could not finish Upwork history. Check service access and the mailbox baseline before retrying.',
  )
  process.exitCode = 1
} finally {
  await pool.end()
}
