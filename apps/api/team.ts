import { helpPath } from '../../packages/contracts/support.ts'
import { jobsPath } from '../../packages/contracts/visits.ts'
import { deny, logAction } from './audit.ts'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { TOTP, Secret } from 'otpauth'
import { z } from 'zod'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { PoolClient } from 'pg'
import { transaction, pool } from '../../packages/database/runtime.ts'
import { seal, open, fingerprint } from '../../packages/database/shadow.ts'
import { encrypt, decrypt, hash } from '../../packages/database/capture.ts'
import { credentials, derive } from './browser-login.ts'
import { root, mail, type Staff, type change } from '../../packages/contracts/people.ts'
import { businessOf } from './business.ts'

type Action = z.infer<typeof change>
const sessions = new WeakMap<FastifyRequest, Staff>()
export const staffFor = (req: FastifyRequest) => sessions.get(req)
export { deny, logAction } from './audit.ts'

// A separate session store keeps older owner-only application builds from accepting staff.
export async function authoriseStaff(req: FastifyRequest, sid: string) {
  const result = await pool.query(
    `SELECT u.id AS member,u.profile,b.id,b.name,g.role
 FROM team_sessions s JOIN team_users u ON u.id=s.member
 JOIN team_grants g ON g.member=s.member JOIN businesses b ON b.id=g.business
 WHERE s.id=$1 AND s.expires>now() ORDER BY b.name,b.id`,
    [sid],
  )
  const u = result.rows[0]
  if (!u) return false
  const path = req.routeOptions.url
  const staff: Staff = {
    member: u.member,
    name: open(u.profile, 'team:' + u.member).name,
    businesses: result.rows.map((r) => ({ id: r.id, name: r.name, role: r.role })),
  }
  if (
    path === helpPath ||
    path === jobsPath ||
    path === root ||
    path === '/v1/agent/shared' ||
    path === '/v1/agent/today'
  ) {
    if (!staff.businesses.some((b) => b.id === businessOf(req))) deny()
  } else if (!(path === '/v1/cases' && req.method === 'GET') && path !== '/v1/logout') deny()
  sessions.set(req, staff)
  return true
}

const keyFor = (email: string) => fingerprint('staff:' + email)
export async function changeTeam(
  db: PoolClient,
  business: string,
  input: Extract<Action, { op: 'invite' | 'access' }>,
) {
  if (input.op === 'access') {
    const existing = await db.query('SELECT id FROM team_users WHERE id=$1 FOR UPDATE', [input.id])
    if (!existing.rowCount) deny()
    const result = input.role
      ? await db.query('UPDATE team_grants SET role=$3 WHERE member=$1 AND business=$2', [
          input.id,
          business,
          input.role,
        ])
      : await db.query('DELETE FROM team_grants WHERE member=$1 AND business=$2', [
          input.id,
          business,
        ])
    if (!result.rowCount) deny()
    await db.query('DELETE FROM team_sessions WHERE member=$1', [input.id])
    await logAction(
      db,
      business,
      'owner',
      input.role ? 'Role changed to ' + input.role : 'Access revoked',
      input.id,
    )
    await db.query(
      'DELETE FROM team_users WHERE id=$1 AND NOT EXISTS(SELECT FROM team_grants WHERE member=$1)',
      [input.id],
    )
    return {}
  }
  const identity = keyFor(input.email)
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [identity])
  const existing = (
    await db.query('SELECT id,login FROM team_users WHERE identity_key=$1 FOR UPDATE', [identity])
  ).rows[0]
  if (existing && !existing.login)
    deny('Finish enrolment or revoke the pending invitation first.', 409)
  const id: string = existing?.id ?? randomUUID()
  let invite: string | undefined
  if (!existing) {
    invite = randomBytes(32).toString('base64url')
    await db.query(
      `INSERT INTO team_users(id,identity_key,profile,secret,invite,expires)
    VALUES($1,$2,$3,$4,$5,now()+interval '24 hours')`,
      [
        id,
        identity,
        seal({ email: input.email, name: input.name }, 'team:' + id),
        encrypt(new Secret({ size: 20 }).base32, 'staff-mfa:' + id),
        hash(invite),
      ],
    )
  }
  const grant = await db.query(
    'INSERT INTO team_grants(member,business,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
    [id, business, input.role],
  )
  if (!grant.rowCount) deny('This account already has access. Change its role instead.', 409)
  await logAction(
    db,
    business,
    'owner',
    existing ? 'Granted ' + input.role : 'Invited ' + input.role,
    id,
  )
  return { invite }
}

const ticket = z.strictObject({ email: mail, invite: z.string().regex(/^[\w-]{43}$/) })
const entry = z.union([ticket, credentials.extend({ invite: ticket.shape.invite.optional() })])
let busy = false
export function teamLogin(app: FastifyInstance) {
  app.post(
    '/v1/login/team',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, res) => {
      const input = entry.safeParse(req.body).data
      const invalid = () =>
        res.code(401).send({
          error: 'Check your invitation or sign-in details and enter a fresh authenticator code.',
        })
      if (!input || busy) return invalid()
      busy = true
      try {
        const id = randomUUID()
        const outcome = await transaction(async (db) => {
          const u = (
            await db.query('SELECT * FROM team_users WHERE identity_key=$1 FOR UPDATE', [
              keyFor(input.email),
            ])
          ).rows[0]
          const enrol = !!input.invite
          if (
            enrol &&
            (!u || u.login || hash(input.invite!) !== u.invite || u.expires <= new Date())
          )
            return false
          if (!('password' in input)) return { secret: decrypt(u.secret, 'staff-mfa:' + u.id) }
          const prior: { salt: string; digest: string } | null = u?.login
            ? JSON.parse(decrypt(u.login, 'staff-login:' + u.id))
            : null
          const salt = prior?.salt ?? randomBytes(24).toString('hex')
          const digest = await derive(input.password, salt)
          if (
            !u ||
            (!enrol && (!prior || !timingSafeEqual(digest, Buffer.from(prior.digest, 'hex'))))
          )
            return false
          const now = Date.now()
          const delta = new TOTP({ secret: decrypt(u.secret, 'staff-mfa:' + u.id) }).validate({
            token: input.otp,
            window: 1,
            timestamp: now,
          })
          if (delta === null) return false
          const counter = Math.floor(now / 30000) + delta
          if (counter <= Number(u.counter)) return false
          const grants = await db.query('SELECT business FROM team_grants WHERE member=$1', [u.id])
          if (!grants.rowCount) return false
          await db.query(
            'UPDATE team_users SET login=$2,counter=$3,invite=NULL,expires=NULL WHERE id=$1',
            [
              u.id,
              prior
                ? u.login
                : encrypt(
                    JSON.stringify({ salt, digest: digest.toString('hex') }),
                    'staff-login:' + u.id,
                  ),
              counter,
            ],
          )
          const old = req.session.get('sid') ?? null
          await db.query('DELETE FROM team_sessions WHERE expires<=now() OR id=$1', [old])
          await db.query('DELETE FROM sessions WHERE id=$1', [old])
          await db.query("INSERT INTO team_sessions VALUES($1,$2,now()+interval '1 hour')", [
            id,
            u.id,
          ])
          for (const grant of grants.rows)
            await logAction(
              db,
              grant.business,
              u.id,
              enrol ? 'Invitation accepted' : 'Staff login',
              u.id,
            )
          return true
        })
        if (!outcome) return invalid()
        if (outcome !== true) return outcome
        req.session.set('sid', id)
        req.session.options({ maxAge: 3600 })
        return { ok: true }
      } finally {
        busy = false
      }
    },
  )
}
