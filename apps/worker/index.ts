import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { boss, heartbeat, log, transaction } from '../../packages/database/runtime.ts'
import { deadline } from '../../packages/workflows/deadline.ts'
await boss.start()
await boss.work('capture', { pollingIntervalSeconds: 1 }, async (jobs) => {
  for (const job of jobs) {
    try {
      const { id } = z.strictObject({ id: z.uuid() }).parse(job.data)
      await transaction(async (db) => {
        const event = await db.query<{ received: Date }>(
          'SELECT received FROM inbox_events WHERE id=$1',
          [id],
        )
        if (!event.rows[0]) throw Error('missing_event')
        const { due, warning } = deadline(event.rows[0].received)
        await db.query(
          'INSERT INTO cases(id,due,warning) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
          [id, due, warning],
        )
      })
      log.info({ id, job: job.id }, 'case.ready')
    } catch {
      log.error({ job: job.id }, 'case.failed')
      throw Error('case_creation_failed')
    }
  }
})
await heartbeat()
for (;;) {
  await wait(4000)
  await heartbeat().catch(() => log.warn('heartbeat.failed'))
}
