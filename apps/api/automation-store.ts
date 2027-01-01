import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { open, seal } from '../../packages/database/shadow.ts'
import {
  kits,
  ukDay,
  type Run,
  type Settings,
  type Industry,
} from '../../packages/contracts/automation.ts'
import { template } from '../../packages/contracts/jobs.ts'
import { instant } from '../../packages/contracts/today.ts'
import { match, occurrence, dueOccurrence } from '../../packages/workflows/automation.ts'
import { signals } from './automation-signals.ts'
import { addJob } from './job-store.ts'
import { deny } from './audit.ts'

const key = (b: string) => 'automation:' + b
const entry = (b: string, id: string) => key(b) + ':' + id
export async function settings(db: PoolClient, b: string) {
  const r = (await db.query('SELECT * FROM automation_settings WHERE business=$1', [b])).rows[0]
  const data: Settings = r ? open(r.payload, key(b)) : { industries: [], rules: [], schedules: [] }
  return {
    data,
    revision: Number(r?.revision ?? 0),
    last: r?.last_check ? +r.last_check : null,
    issue: !!r?.issue,
  }
}
export async function installed(db: PoolClient, b: string): Promise<Industry[]> {
  return (await settings(db, b)).data.industries
}
export async function commitSettings(
  db: PoolClient,
  b: string,
  data: Settings,
  changed: boolean,
  checked: boolean,
) {
  await db.query(
    `INSERT INTO automation_settings(business,payload,enabled,last_check) VALUES($1,$2,$3,CASE WHEN $4 THEN now() END)
 ON CONFLICT(business) DO UPDATE SET revision=automation_settings.revision+$5,enabled=excluded.enabled,payload=excluded.payload,
 last_check=coalesce(excluded.last_check,automation_settings.last_check),issue=CASE WHEN $4 THEN false ELSE automation_settings.issue END`,
    [
      b,
      seal(data, key(b)),
      !!data.rules.length || data.schedules.some((s) => s.state === 'Active' && s.next),
      checked,
      changed ? 1 : 0,
    ],
  )
}
export async function runs(db: PoolClient, b: string, recent = false): Promise<Run[]> {
  const rows = await db.query(
    `SELECT r.*,d.done FROM automation_runs r LEFT JOIN daily_items d ON d.business=r.business AND d.id='task:'||r.id::text
 WHERE r.business=$1 ${recent ? 'ORDER BY r.created DESC LIMIT 150' : "AND r.state<>'Stopped' AND NOT coalesce(d.done,false) AND r.source NOT LIKE 'repeat:%'"}`,
    [b],
  )
  return rows.rows.map((r) => ({
    ...open(r.payload, entry(b, r.id)),
    state: r.state === 'Created' && r.done ? 'Done' : r.state,
  }))
}
async function save(db: PoolClient, b: string, v: Run) {
  await db.query('UPDATE automation_runs SET state=$3,payload=$4 WHERE business=$1 AND id=$2', [
    b,
    v.id,
    v.state,
    seal(v, entry(b, v.id)),
  ])
}
export async function stop(db: PoolClient, b: string, v: Run, why: string) {
  if (v.state === 'Created')
    await db.query(
      'UPDATE daily_items SET done=true,version=version+1 WHERE business=$1 AND id=$2 AND NOT done',
      [b, 'task:' + v.id],
    )
  v.reason += ' · ' + why
  v.state = 'Stopped'
  await save(db, b, v)
}
async function insert(db: PoolClient, b: string, v: Run) {
  return !!(
    await db.query(
      'INSERT INTO automation_runs(business,id,source,state,payload) VALUES($1,$2,$3,$4,$5) ON CONFLICT(business,source) DO NOTHING',
      [b, v.id, v.key, v.state, seal(v, entry(b, v.id))],
    )
  ).rowCount
}
async function task(db: PoolClient, b: string, v: Run) {
  const id = 'task:' + v.id
  await db.query('INSERT INTO daily_items(business,id,payload,due) VALUES($1,$2,$3,$4)', [
    b,
    id,
    seal({ kind: 'Follow-up', text: v.title, person: null }, 'task:' + b + ':' + id),
    new Date(v.due),
  ])
}
export async function cycle(db: PoolClient, b: string, data: Settings, now: number) {
  const active = await runs(db, b)
  const pending = new Map(active.map((v) => [v.key, v]))
  const today = ukDay(now)
  let created = 0,
    stopped = 0,
    waiting = 0
  const records = await signals(db, b, data.rules)
  // Do not repeatedly attempt an insert for closed or manually completed work.
  const historical = new Set(
    records.length
      ? (
          await db.query(
            'SELECT source FROM automation_runs WHERE business=$1 AND source=ANY($2::text[])',
            [b, records.map((s) => s.key)],
          )
        ).rows.map((r) => r.source)
      : [],
  )
  for (const s of records) {
    const rule = data.rules.find((r) => r.trigger === s.trigger && r.since <= s.at)
    if (!rule) continue
    const preview = match(rule, s)
    if (!preview) continue
    const prior = pending.get(s.key)
    if (!prior && historical.has(s.key)) continue
    pending.delete(s.key)
    if (s.stop) {
      if (prior) {
        await stop(db, b, prior, s.stop)
        stopped++
      }
      continue
    }
    const v: Run = prior ?? { ...preview, key: s.key, state: 'Waiting', id: randomUUID() }
    if (!prior && !(await insert(db, b, v))) continue
    if (v.state !== 'Waiting') continue
    if (v.due > now) {
      waiting++
      continue
    }
    await task(db, b, v)
    v.state = 'Created'
    await save(db, b, v)
    created++
  }
  for (const v of pending.values()) {
    if (
      v.key.startsWith('schedule:') &&
      data.schedules.some((s) => s.id === v.key.split(':')[1] && s.state === 'Active')
    )
      continue
    await stop(db, b, v, 'Source unavailable or sequence stopped')
    stopped++
  }
  for (const s of data.schedules) {
    if (s.state !== 'Active' || !s.next) continue
    if (s.end && today > s.end) {
      s.next = null
      continue
    }
    const day = dueOccurrence(s, today)
    if (!day) continue
    const due = instant(day + 'T09:00')!
    if (due > now) continue
    const kit = s.industry ? kits[s.industry] : null
    const repeat = s.kind === 'Repeat job'
    const title = (kit ? kit.label + ' · ' : '') + s.title
    const v: Run = {
      id: randomUUID(),
      key: (repeat ? 'repeat:' : 'schedule:') + s.id + ':' + day,
      due,
      title: s.kind + ' · ' + title,
      state: 'Created',
      reason:
        (s.months === 1 ? 'Monthly' : 'Every ' + s.months + ' months') +
        ' · ' +
        day +
        (kit ? ' · ' + kit.skill : ''),
    }
    if (await insert(db, b, v)) {
      if (repeat) {
        const job = await addJob(db, b, null, {
          title: title.slice(0, 120),
          member: 'owner',
          due: day,
          site: null,
          tasks: kit?.tasks ?? template,
          asset: '',
          access: '',
        })
        if (!job) deny('Could not record repeat job.', 409)
        v.reason += ' · Job ' + job.slice(0, 8)
        await save(db, b, v)
      } else await task(db, b, v)
      created++
    }
    s.next = occurrence(s, today, true)
  }
  return { created, waiting, stopped }
}
