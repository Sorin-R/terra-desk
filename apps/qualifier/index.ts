import { setTimeout as wait } from 'node:timers/promises'
import { heartbeat, log } from '../../packages/database/runtime.ts'
import { qualify } from '../../packages/workflows/run.ts'
if (process.env.LEAD_PROVIDER !== 'local')
  throw Error('Local qualifier requires the local provider')
for (;;) {
  try {
    const busy = await qualify()
    await heartbeat()
    if (!busy) await wait(1500)
  } catch {
    log.error('qualifier.unavailable')
    await wait(4000)
  }
}
