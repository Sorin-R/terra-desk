import type { FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { join } from 'node:path'
import { z } from 'zod'

function unavailable(): never {
  throw Object.assign(Error('Unavailable in this business.'), { statusCode: 404, review: true })
}

// One installation owner can switch workspaces. Keep the choice local to each
// request, so a second tab cannot redirect a draft or save into another business.
export function businessOf(req: FastifyRequest): string {
  const id = req.headers['x-desk-business'] ?? 'main'
  if (typeof id !== 'string' || (id !== 'main' && !z.uuid().safeParse(id).success)) unavailable()
  return id
}

// Creation and renaming must take the same lock. Run the lookup in a separate
// statement so a competing transaction's commit is visible after the wait.
export async function reserveBusinessName(db: Pick<PoolClient, 'query'>, id: string, name: string) {
  if (/\p{Cc}/u.test(name))
    throw Object.assign(Error('Choose a single-line business name.'), {
      statusCode: 400,
      review: true,
    })
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtext('desk:business-name'),hashtext(lower($1)))",
    [name],
  )
  const existing = await db.query(
    'SELECT 1 FROM businesses WHERE lower(name)=lower($1) AND id<>$2 LIMIT 1',
    [name, id],
  )
  if (existing.rowCount)
    throw Object.assign(Error('That business already exists.'), { statusCode: 409, review: true })
}
export function connectionRoot(root: string, business: string) {
  return business === 'main' ? root : join(root, 'businesses', z.uuid().parse(business))
}
export async function guardBusiness(req: FastifyRequest) {
  const path = req.routeOptions.url ?? ''
  if (
    !path.startsWith('/v1/') ||
    [
      '/v1/login',
      '/v1/login/team',
      '/v1/logout',
      '/v1/session/remember',
      '/v1/intake/quote',
    ].includes(path)
  )
    return
  const business = businessOf(req)
  const { pool } = await import('../../packages/database/runtime.ts')
  if (business !== 'main') {
    if (
      !/^\/v1\/(?:connections|agent|shadow|mail|inbox-filter)(?:\/|$)/.test(path) &&
      path !== '/v1/cases'
    )
      unavailable()
    if (!(await pool.query('SELECT 1 FROM businesses WHERE id=$1', [business])).rowCount)
      unavailable()
  }
  const query = req.query as Record<string, unknown>
  const body = req.body as Record<string, unknown> | undefined
  const params = req.params as Record<string, unknown>
  if (query.business !== undefined && query.business !== business) unavailable()
  if (path === '/v1/agent/accounts' && req.method === 'POST' && body?.business !== business)
    unavailable()
  async function account(id: unknown) {
    if (
      typeof id !== 'string' ||
      !(await pool.query('SELECT 1 FROM desk_accounts WHERE business=$1 AND id=$2', [business, id]))
        .rowCount
    )
      unavailable()
  }
  if (path.startsWith('/v1/mail/')) await account(query.account ?? 'email')
  if (path === '/v1/agent/accounts/state' || (path === '/v1/agent/accounts' && body?.id))
    await account(body?.id)
  if (
    path === '/v1/shadow' ||
    (path === '/v1/inbox-filter/:channel/review' && req.method === 'GET')
  ) {
    if (query.scope === undefined || query.scope === 'all') query.scope = business
    else if (query.scope !== business) await account(query.scope)
  }
  const pending = path === '/v1/inbox-filter/:channel/review' && req.method === 'POST'
  const sender = path === '/v1/inbox-filter/:channel/filters' && body?.action === 'sender'
  if (pending || sender || /^\/v1\/(?:shadow|agent\/(?:sales|messages))\/:id/.test(path)) {
    const id = pending || sender ? body?.id : params.id
    if (!z.uuid().safeParse(id).success) unavailable()
    // The same UUID moves from review to the inbox on admission. Check
    // ownership first, then let each endpoint enforce its own lifecycle.
    if (
      !(
        await pool.query(
          `SELECT 1 FROM desk_accounts a WHERE a.business=$2 AND a.id IN
        (SELECT account FROM shadow_enquiries WHERE id=$1
         UNION ALL SELECT account FROM filter_pending WHERE id=$1)`,
          [id, business],
        )
      ).rowCount
    )
      unavailable()
  }
}
