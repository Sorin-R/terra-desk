import type { PoolClient } from 'pg'
export function deny(message = 'Access denied', statusCode = 403): never {
  throw Object.assign(Error(message), { statusCode, review: true })
}
export async function logAction(
  db: PoolClient,
  business: string,
  actor: string,
  event: string,
  subject: string,
) {
  await db.query('INSERT INTO desk_history(business,actor,event,subject) VALUES($1,$2,$3,$4)', [
    business,
    actor,
    event,
    subject,
  ])
}
