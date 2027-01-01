import { phoneRoutes } from './phone.ts'
import { voicePath } from '../../packages/contracts/phone.ts'
import { commerceRoutes } from './commerce.ts'
import { feedPath } from '../../packages/contracts/commerce.ts'
import { automationRoutes } from './automation.ts'
import { supportRoutes } from './support.ts'
import { portalPath } from '../../packages/contracts/support.ts'
import { visitRoutes } from './visits.ts'
import { jobRoutes } from './jobs.ts'
import { bookingPath } from '../../packages/contracts/visits.ts'
import { performanceRoutes } from './performance.ts'
import { quoteRoutes } from './quotes.ts'
import { responsePath } from '../../packages/contracts/quotes.ts'
import { socialRoutes } from './social.ts'
import { authoriseStaff, staffFor, teamLogin } from './team.ts'
import { sharedRoutes } from './shared.ts'
import { dailyRoutes } from './today.ts'
import { peopleRoutes } from './people.ts'
import { updateRoutes } from './updates.ts'
import { billingRoutes, hookPath } from './billing.ts'
import { recoveryRoutes } from './recovery.ts'
import {
  browserEnabled,
  browserHost,
  credentials,
  lockOwner,
  verifyOwner,
} from './browser-login.ts'
import { live, preparing, requireOwner, trial, vps } from './deployment.ts'
import { businessOf, guardBusiness } from './business.ts'
import { formRoutes } from './forms.ts'
import { upworkRoutes } from './upwork.ts'
import { healthRoutes } from './health.ts'
import { setupRoutes } from './setup.ts'
import { accountRoutes } from './accounts.ts'
import { salesRoutes } from './sales.ts'
import { agentRoutes, startAgent } from './agent.ts'
import { inboxFilterRoutes } from './inbox-filter.ts'
import { connectionRoutes } from './connections.ts'
import { fingerprint } from '../../packages/database/shadow.ts'
import Fastify from 'fastify'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import session from '@fastify/secure-session'
import serve from '@fastify/static'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { TOTP } from 'otpauth'
import { z } from 'zod'
import { boss, key, pool, transaction, log } from '../../packages/database/runtime.ts'
import { capture, hash, Conflict, decrypt } from '../../packages/database/capture.ts'
import { quote, type Enquiry } from '../../packages/contracts/index.ts'
import { verify } from '../../packages/workflows/signature.ts'
import { postFixture, sendFixture, sample } from '../../scripts/fixtures.ts'
import { reviewRoutes } from './review.ts'
import { pilotRoutes } from './pilot.ts'
import { shadowRoutes } from './shadow.ts'
import { deliveryRoutes } from './delivery-check.ts'

declare module '@fastify/secure-session' {
  interface SessionData {
    sid: string
  }
}
const shortSeconds = 3600
const rememberedSeconds = 30 * 86400
const app = Fastify({ bodyLimit: 65536 })
const port = process.env.DESK_PORT
const browser = vps && (await browserEnabled(pool))
if (requireOwner && !browser) throw Error('Set up the owner before publishing.')
const origins = ['http://127.0.0.1:' + port, 'http://localhost:' + port]
if (!preparing && !live) await boss.start()
await app.register(helmet, {
  contentSecurityPolicy: {
    directives: {
      upgradeInsecureRequests: null,
      connectSrc: ["'self'", 'https://api.github.com/repos/Sorin-R/terra-desk/releases/latest'],
      defaultSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  strictTransportSecurity: browser ? { maxAge: 86400, includeSubDomains: false } : false,
})
await app.register(rateLimit, { max: 180, timeWindow: '1 minute' })
await app.register(session, {
  ...(browser ? { cookieName: '__Host-terra-desk' } : trial ? { cookieName: 'terra-trial' } : {}),
  key: Buffer.from(key('session'), 'hex'),
  expiry: rememberedSeconds,
  cookie: {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: browser,
    maxAge: shortSeconds,
  },
})
app.setErrorHandler((error, request, reply) => {
  const code = (error as { statusCode?: unknown } | null)?.statusCode
  const status =
    typeof code === 'number' && Number.isInteger(code) && code >= 400 && code <= 599 ? code : 500
  if (error instanceof Error && 'review' in error)
    return reply.code(status).send({ error: error.message })
  if (status >= 500)
    log.error(
      {
        code: (error as NodeJS.ErrnoException | null)?.code,
        request: request.id,
      },
      'api.failed',
    )
  reply.code(status).send({
    error: status === 429 ? 'Too many requests. Try again shortly.' : 'Request failed',
  })
})
app.addHook('onRequest', async (req, res) => {
  const path = req.routeOptions.url ?? req.url.split('?')[0]
  if (path === '/health') return
  const host = (browser ? 'https://' : 'http://') + req.headers.host
  const internal =
    req.headers.host === '127.0.0.1:3000' && path === '/v1/intake/quote' && req.ip === '127.0.0.1'
  if (
    !internal &&
    (browser
      ? req.headers.host !== browserHost ||
        req.headers['x-forwarded-proto'] !== 'https' ||
        path === '/v1/intake/quote'
      : !origins.includes(host))
  )
    return res.code(403).send({ error: 'Unknown host' })
  if (!path?.startsWith('/v1/')) return
  res.header('Cache-Control', 'no-store')
  if (trial && path === '/v1/cases') res.header('X-Desk-Trial', '1')
  if (preparing && path === '/v1/cases') res.header('X-Desk-Stage', 'prepare')
  if (live && path === '/v1/cases') res.header('X-Desk-Stage', 'live')
  if (path === voicePath && live && requireOwner && req.method === 'POST') return
  if (path === feedPath && req.method === 'POST' && !trial && !preparing) return
  if (path === '/v1/intake/quote' || (live && req.method === 'POST' && path === hookPath)) return
  if (req.method !== 'GET' && (req.headers.origin !== host || req.headers['x-desk'] !== '1'))
    return res.code(403).send({ error: 'Origin check failed' })
  if (
    ((path === portalPath || path === responsePath || path === bookingPath) &&
      req.method === 'POST' &&
      !preparing &&
      !trial) ||
    (live && path === '/v1/login/team') ||
    path === '/v1/login' ||
    (browser && path === '/v1/password-reset')
  )
    return
  const sid = req.session.get('sid')
  if (
    !sid ||
    (!(await pool.query('SELECT 1 FROM sessions WHERE id=$1 AND expires>now()', [sid])).rowCount &&
      !(live && (await authoriseStaff(req, sid))))
  )
    return res.code(401).send({ error: 'Sign in required' })
})
if (preparing)
  app.addHook('preHandler', async (req, res) => {
    // Only session management can write, even if a new feature adds a route.
    if (req.method === 'GET' || req.method === 'HEAD') return
    if (
      req.method === 'POST' &&
      ['/v1/login', '/v1/logout', '/v1/session/remember'].includes(req.routeOptions.url ?? '')
    )
      return
    return res.code(403).send({ error: 'VPS preparation is read-only. Changes are paused.' })
  })
if (live)
  app.addHook('preHandler', async (req, res) => {
    const path = req.routeOptions.url ?? ''
    if ((path === feedPath || (requireOwner && path === voicePath)) && req.method === 'POST') return
    if (path === '/f/:id' && (req.method === 'POST' || req.method === 'OPTIONS')) return
    if (
      req.method !== 'GET' &&
      !/^\/v1\/(login$|login\/team$|logout$|password-reset$|session\/(remember|recovery-code)$|agent\/|mail\/|connections\/|inbox-filter\/|shadow\/)/.test(
        path,
      )
    )
      return res.code(403).send({
        error: 'Sample and pilot actions are disabled on the live desk.',
      })
  })
app.addHook('preHandler', guardBusiness)
if (trial)
  app.addHook('preHandler', async (req, res) => {
    const route = req.routeOptions.url ?? ''
    if (
      req.method === 'POST' &&
      (route.startsWith('/v1/connections/') ||
        route.startsWith('/v1/mail/') ||
        route.startsWith('/v1/delivery-check/') ||
        route === '/v1/agent/accounts' ||
        route === '/v1/agent/accounts/state' ||
        route === '/v1/agent/test' ||
        route.endsWith('/analyse') ||
        route.endsWith('/draft') ||
        (route.startsWith('/v1/shadow/') &&
          (route.endsWith('/preview') || route.endsWith('/send'))))
    )
      return res.code(403).send({
        error: 'Live connections, paid AI and delivery are disabled in the VPS trial.',
      })
  })
if (live) teamLogin(app)
peopleRoutes(app, live)
dailyRoutes(app, live)
sharedRoutes(app)
socialRoutes(app, live && requireOwner)
if (browser) recoveryRoutes(app)
reviewRoutes(app)
pilotRoutes(app)
shadowRoutes(app)
inboxFilterRoutes(app)
agentRoutes(app)
salesRoutes(app)
billingRoutes(app)
quoteRoutes(app)
visitRoutes(app)
jobRoutes(app)
supportRoutes(app)
phoneRoutes(app, live && requireOwner)
commerceRoutes(app, !preparing && !trial, live && requireOwner)
automationRoutes(app, !preparing && !trial)
performanceRoutes(app)
updateRoutes(app, live && requireOwner)
accountRoutes(app)
setupRoutes(app)
healthRoutes(app)
upworkRoutes(app)
formRoutes(app)
deliveryRoutes(app)
connectionRoutes(app, fingerprint)
app.get('/health', async () => {
  await pool.query('SELECT 1')
  return { ok: true }
})
app.post(
  '/v1/login',
  { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
  async (req, res) => {
    if (browser) {
      const parsed = credentials.safeParse(req.body)
      const invalid = () =>
        res.code(401).send({
          error: 'Check your email and password, then enter a fresh authenticator code.',
        })
      if (!parsed.success) return invalid()
      const remember = parsed.data.remember === true
      const maxAge = remember ? rememberedSeconds : shortSeconds
      const sid = randomUUID()
      const ok = await transaction(async (db) => {
        if (!(await verifyOwner(db, parsed.data))) return false
        await db.query('DELETE FROM team_sessions WHERE id=$1', [req.session.get('sid') ?? null])
        await db.query('DELETE FROM sessions WHERE expires<=now() OR id=$1', [
          req.session.get('sid') ?? null,
        ])
        await db.query(
          "INSERT INTO sessions(id,expires,remembered) VALUES($1,now()+$2*interval '1 second',$3)",
          [sid, maxAge, remember],
        )
        return true
      })
      if (!ok) return invalid()
      req.session.set('sid', sid)
      req.session.options({ maxAge })
      return { ok: true }
    }
    const parsed = z
      .strictObject({
        code: z.string().trim().length(16),
        otp: z.union([z.literal(''), z.string().regex(/^\d{6}$/)]).optional(),
        remember: z.boolean().optional(),
      })
      .safeParse(req.body)
    const invalid = () => res.code(401).send({ error: 'Invalid or expired code' })
    if (!parsed.success) return invalid()
    const { code, otp } = parsed.data
    const sid = randomUUID()
    const ok = await transaction(async (db) => {
      const digest = hash(code)
      if (
        !(
          await db.query(
            'SELECT 1 FROM access_codes WHERE digest=$1 AND expires>now() FOR UPDATE',
            [digest],
          )
        ).rowCount
      )
        return false
      const mfa = (await db.query('SELECT * FROM owner_mfa FOR UPDATE')).rows[0]
      if (mfa?.browser_login) return false
      if (mfa) {
        if (!otp) return 'otp'
        const now = Date.now()
        const delta = new TOTP({ secret: decrypt(mfa.secret, 'mfa') }).validate({
          token: otp,
          window: 1,
          timestamp: now,
        })
        if (delta === null || Math.floor(now / 30000) + delta <= Number(mfa.last_counter))
          return false
        await db.query('UPDATE owner_mfa SET last_counter=$1', [Math.floor(now / 30000) + delta])
      }
      await db.query('DELETE FROM access_codes WHERE digest=$1', [digest])
      await db.query('DELETE FROM sessions WHERE expires<=now()')
      const previousSid = req.session.get('sid')
      if (previousSid) await db.query('DELETE FROM sessions WHERE id=$1', [previousSid])
      const remember = parsed.data.remember ?? false
      const maxAge = remember ? rememberedSeconds : shortSeconds
      await db.query(
        "INSERT INTO sessions(id,expires,remembered) VALUES($1,now()+$2*interval '1 second',$3)",
        [sid, maxAge, remember],
      )
      return { maxAge }
    })
    if (ok === 'otp')
      return res.code(401).send({ error: 'Enter your authenticator code', otp: true })
    if (!ok) return invalid()
    req.session.set('sid', sid)
    req.session.options({ maxAge: ok.maxAge })
    return { ok: true }
  },
)
app.post('/v1/session/remember', async (req, res) => {
  const sid = randomUUID()
  // Rotate the cookie while preserving the original sign-in time.
  const result = await transaction(async (db) => {
    if (browser) await lockOwner(db)
    return db.query(
      `WITH previous AS (
       DELETE FROM sessions WHERE id=$1 AND expires>now() AND NOT remembered
       RETURNING authenticated_at
     )
     INSERT INTO sessions(id,expires,authenticated_at,remembered)
     SELECT $2,now()+$3*interval '1 second',authenticated_at,true FROM previous`,
      [req.session.get('sid'), sid, rememberedSeconds],
    )
  })
  if (!result.rowCount) return res.code(409).send({ error: 'Session changed. Refresh the desk.' })
  req.session.set('sid', sid)
  req.session.options({ maxAge: rememberedSeconds })
  return { ok: true }
})
app.post('/v1/logout', async (req) => {
  await pool.query('DELETE FROM sessions WHERE id=$1', [req.session.get('sid')])
  await pool.query('DELETE FROM team_sessions WHERE id=$1', [req.session.get('sid')])
  req.session.delete()
  return { ok: true }
})
await app.register(async (scope) => {
  scope.removeContentTypeParser('application/json')
  scope.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) =>
    done(null, body),
  )
  scope.post(
    '/v1/intake/quote',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, res) => {
      const raw = req.body
      const h = (name: string) => String(req.headers[name] ?? '')
      const nonce = h('x-nonce')
      if (
        !Buffer.isBuffer(raw) ||
        !verify(key('webhook'), h('x-timestamp'), nonce, raw, h('x-signature'))
      )
        return res.code(401).send({ error: 'Invalid signature' })
      let json: unknown
      try {
        json = JSON.parse(raw.toString('utf8'))
      } catch {
        return res.code(400).send({ error: 'Invalid JSON' })
      }
      const result = quote.safeParse(json)
      if (!result.success) return res.code(422).send({ error: 'Invalid quote' })
      const q = result.data
      const info: Enquiry = {
        name: q.firstName + ' ' + q.lastName,
        email: q.email,
        subject: q.service ?? 'Project enquiry',
        details: q.details,
        flags: [],
      }
      for (const prop of ['budget', 'timeline', 'company', 'phone'] as const)
        if (q[prop]) info[prop] = q[prop]
      try {
        const receipt = await transaction(async (db) => {
          await db.query("DELETE FROM nonces WHERE created<now()-interval '11 minutes'")
          if (
            !(await db.query('INSERT INTO nonces(id) VALUES($1) ON CONFLICT DO NOTHING', [nonce]))
              .rowCount
          )
            throw new Conflict()
          return capture(db, 'form', q.submissionId, info, hash(JSON.stringify(q)))
        })
        log.info(receipt, 'quote.accepted')
        return res.code(202).send(receipt)
      } catch (e) {
        if (e instanceof Conflict)
          return res.code(409).send({ error: 'Replay or conflicting submission' })
        throw e
      }
    },
  )
})
app.post(
  '/v1/fixtures',
  { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
  async (req, res) => {
    const parsed = z.strictObject({ source: z.enum(['form', 'imap']) }).safeParse(req.body)
    if (!parsed.success) return res.code(400).send({ error: 'Select a sample' })
    if (parsed.data.source === 'imap') await sendFixture()
    else if (!(await postFixture({ ...sample, submissionId: randomUUID() })).ok)
      throw Error('fixture_failed')
    return res.code(202).send({ ok: true })
  },
)
app.get('/v1/cases', async (req) => {
  const staff = staffFor(req)
  if (staff) return { staff }
  if (businessOf(req) !== 'main') {
    const {
      rows: [session],
    } = await pool.query(
      'SELECT expires AS "rememberedUntil" FROM sessions WHERE id=$1 AND remembered',
      [req.session.get('sid')],
    )
    return {
      ...session,
      owner: live ? 'Owner' : 'Local owner',
      cases: [],
      pending: 0,
      dead: 0,
      mail: true,
      worker: true,
      shadow: true,
    }
  }
  const cases = await pool.query(
    `SELECT e.id,e.source,e.source_key,e.payload,e.received,c.due,c.warning,r.state review, o.state delivery, p.case_id IS NOT NULL crm,s.case_id IS NOT NULL pilot,s.manual
    FROM cases c JOIN inbox_events e USING(id) LEFT JOIN lead_reviews r ON r.case_id=c.id
    LEFT JOIN pilot_status s ON s.case_id=c.id LEFT JOIN opportunities p ON p.case_id=c.id LEFT JOIN mail_outbox o ON o.case_id=c.id ORDER BY c.due,e.received,e.id`,
  )
  const {
    rows: [stats],
  } = await pool.query(
    `SELECT
 (SELECT expires FROM sessions WHERE id=$1 AND remembered) AS "rememberedUntil",
 (EXISTS(SELECT FROM shadow_watch) OR EXISTS(SELECT FROM meta_watch)) shadow,
 (SELECT count(*)::int FROM inbox_events e LEFT JOIN cases c USING(id) WHERE c.id IS NULL) pending,
 (SELECT count(*)::int FROM pgboss.job WHERE name='intake-dead' AND state='created') dead,
 EXISTS(SELECT FROM heartbeats WHERE service='intake' AND checked>now()-interval '12 seconds') mail,
 EXISTS(SELECT FROM heartbeats WHERE service='worker' AND checked>now()-interval '12 seconds') worker`,
    [req.session.get('sid')],
  )
  return {
    ...stats,
    shadow: vps || stats.shadow,
    ...(live
      ? {
          mail:
            (
              await pool.query(
                "SELECT 1 FROM shadow_watch WHERE status='online' AND checked>now()-interval '3 minutes'",
              )
            ).rowCount === 1,
          worker:
            (
              await pool.query(
                "SELECT 1 FROM heartbeats WHERE service='pilot-reply' AND checked>now()-interval '1 minute'",
              )
            ).rowCount === 1,
        }
      : {}),
    owner: live ? 'Owner' : 'Local owner',
    cases: cases.rows.map(
      ({
        id,
        source,
        source_key,
        payload,
        received,
        due,
        warning,
        review,
        delivery,
        crm,
        pilot,
        manual,
      }) => ({
        pilot,
        manual,
        review,
        delivery,
        crm,
        id,
        source,
        received,
        due,
        warning,
        info: JSON.parse(decrypt(payload, source + ':' + source_key)),
      }),
    ),
  }
})
await app.register(serve, { root: resolve('apps/dashboard/dist') })
await app.listen({ host: '0.0.0.0', port: 3000 })
if (!vps || live) startAgent()
log.info('desk.ready')
