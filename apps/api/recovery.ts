import type { FastifyInstance } from 'fastify'
import { transaction } from '../../packages/database/runtime.ts'
import { enrolment, recovery, issueRecoveryCode, resetPassword } from './browser-login.ts'

export function recoveryRoutes(app: FastifyInstance) {
  const limits = { bodyLimit: 4096, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }
  app.post('/v1/session/recovery-code', limits, async (req, res) => {
    const parsed = enrolment.safeParse(req.body)
    const code = parsed.success && (await transaction((db) => issueRecoveryCode(db, parsed.data)))
    if (!code)
      return res
        .code(401)
        .send({ error: 'Check your sign-in details and use a fresh authenticator code.' })
    return { code }
  })
  app.post('/v1/password-reset', limits, async (req, res) => {
    const parsed = recovery.safeParse(req.body)
    if (!parsed.success || !(await transaction((db) => resetPassword(db, parsed.data))))
      return res
        .code(401)
        .send({ error: 'Check your recovery details and use a fresh authenticator code.' })
    req.session.delete()
    return { ok: true }
  })
}
