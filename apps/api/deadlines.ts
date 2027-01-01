import type { PoolClient } from 'pg'
import { deadline, type Calendar } from '../../packages/contracts/shared.ts'
import { sharedSettings } from './purchases.ts'

// Freeze an open enquiry's first target so a calendar edit or handover
// cannot silently move it. Existing accepted and manual replies retain their history.
export async function pinDeadlines(
  db: Pick<PoolClient, 'query'>,
  business: string,
  calendar?: Calendar,
) {
  const c = calendar ?? (await sharedSettings(business, db)).calendar
  if (!c.enabled) return
  const { rows } = await db.query<{ id: string; received: Date; priority: boolean }>(
    `
 SELECT e.id,e.received,e.priority FROM shadow_enquiries e JOIN desk_accounts a ON e.account=a.id
 WHERE a.business=$1 AND e.eligible AND NOT e.archived
 AND NOT EXISTS(SELECT FROM shared_threads t WHERE t.business=$1 AND t.message=e.id)
 AND NOT EXISTS(SELECT FROM inbox_delivery d WHERE d.enquiry=e.id AND d.state='accepted')
 AND NOT EXISTS(SELECT FROM shadow_reviews r WHERE r.enquiry=e.id AND r.action='manual')
 ORDER BY e.id`,
    [business],
  )
  if (!rows.length) return
  const due: Date[] = [],
    warning: Date[] = []
  for (const row of rows) {
    const start = row.received.getTime(),
      target = row.priority ? c.priority : c.normal
    due.push(new Date(deadline(start, target, c)))
    warning.push(new Date(deadline(start, Math.max(0, target - c.warning), c)))
  }
  await db.query(
    `INSERT INTO shared_threads(business,message,due,warning)
 SELECT $1,t.* FROM unnest($2::uuid[], $3::timestamptz[], $4::timestamptz[]) t(id,due,warning)
 JOIN shadow_enquiries e ON e.id=t.id
 ON CONFLICT DO NOTHING`,
    [business, rows.map((r) => r.id), due, warning],
  )
}
