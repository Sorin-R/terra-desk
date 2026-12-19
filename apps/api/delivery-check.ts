import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool } from '../../packages/database/runtime.ts'
import { open } from '../../packages/database/shadow.ts'
import { deliveryCheck, messageId } from '../../packages/workflows/delivery-check.ts'

export function deliveryRoutes(app: FastifyInstance) {
  app.get('/v1/delivery-check', async () => {
    const {
      rows: [r],
    } = await pool.query(
      'SELECT d.*,s.state sent_copy FROM delivery_check d LEFT JOIN sent_copies s ON s.id=d.id ORDER BY d.purpose DESC LIMIT 1',
    )
    if (!r) return null
    const { message, digest } = deliveryCheck(open(r.preview, r.id).to, r.purpose)
    if (digest !== r.digest) throw Error('Unexpected preview')
    return {
      id: r.id,
      messageId: messageId(r.id),
      message,
      digest,
      state: r.state,
      finished: r.finished,
      smtpCode: r.smtp_code,
      sentCopy: r.sent_copy,
    }
  })
  app.post('/v1/delivery-check/approve', async (req, res) => {
    const input = z
      .strictObject({
        id: z.uuid(),
        digest: z.string().length(64),
        recipient: z.email(),
        confirm: z.literal(true),
      })
      .safeParse(req.body).data
    if (!input || req.headers['idempotency-key'] !== input.id)
      return res.code(422).send({ error: 'Confirm the exact test first.' })
    const {
      rows: [r],
    } = await pool.query('SELECT * FROM delivery_check WHERE id=$1', [input.id])
    if (
      !r ||
      r.digest !== input.digest ||
      open(r.preview, r.id).to !== input.recipient ||
      deliveryCheck(input.recipient, r.purpose).digest !== r.digest
    )
      return res.code(409).send({ error: 'Preview changed.' })
    if (r.state !== 'ready') return { state: r.state }
    const { rowCount } = await pool.query(
      "UPDATE delivery_check SET state='approved',approved=now(),actor='Local owner' WHERE id=$1 AND state='ready' AND EXISTS(SELECT 1 FROM sessions WHERE id=$2 AND expires>now())",
      [r.id, req.session.get('sid')],
    )
    if (!rowCount)
      return res.code(409).send({ error: 'Session or test status changed. Refresh the dashboard.' })
    return { state: 'approved' }
  })
}
