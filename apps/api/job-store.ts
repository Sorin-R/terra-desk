import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { seal } from '../../packages/database/shadow.ts'
import { template, type Input, type Job } from '../../packages/contracts/jobs.ts'
import { reminderDate } from '../../packages/contracts/sales.ts'
export const jobKey = (b: string, id: string) => 'job:' + b + ':' + id
export async function addJob(
  db: PoolClient,
  b: string,
  source: string | null,
  details: Input | string,
) {
  const id = randomUUID()
  const input: Input =
    typeof details === 'string'
      ? {
          title: details,
          tasks: template,
          due: reminderDate(new Date().toISOString(), 7),
          site: null,
          member: 'owner',
          access: '',
          asset: '',
        }
      : details
  const job: Job = {
    ...input,
    id,
    version: 1,
    origin: source,
    closed: null,
    done: input.tasks.map(() => false),
    files: [],
    notes: '',
    report: null,
    reviewed: false,
    approved: false,
  }
  const saved = await db.query(
    'INSERT INTO field_jobs(business,id,origin,member,site,payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(business,origin) DO NOTHING',
    [b, id, source, input.member, input.site, seal(job, jobKey(b, id))],
  )
  return saved.rowCount ? id : null
}
