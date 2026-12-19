import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { createHmac } from 'node:crypto'
import { transaction, pool, key } from '../../packages/database/runtime.ts'
import { decrypt, encrypt, hash } from '../../packages/database/capture.ts'
import { insertDraft } from '../../packages/database/draft.ts'
import { decisions, draftSchema } from '../../packages/contracts/review.ts'
import type { Enquiry } from '../../packages/contracts/index.ts'
import { canReply, controlled } from '../../packages/contracts/pilot.ts'
import { pilotDetails } from './pilot.ts'
const invalid = (message: string, statusCode = 409) => {
  throw Object.assign(Error(message), { statusCode, review: true })
}
const ids = z.object({ id: z.uuid() })
const idOf = (params: unknown) => ids.safeParse(params).data?.id ?? invalid('Invalid case', 400)
const owner = 'Local owner'
export function reviewRoutes(app: FastifyInstance) {
  app.get('/v1/review-summary', async () => {
    const { rows: opportunities } = await pool.query(
      'SELECT o.case_id id,stage,next_task,follow_up,o.created,c.identity_key,c.profile FROM opportunities o JOIN crm_contacts c ON o.contact_id=c.id ORDER BY o.created DESC',
    )
    const crm = opportunities.map(({ identity_key, profile, ...row }) => ({
      ...row,
      email: JSON.parse(decrypt(profile, identity_key)).email,
    }))
    const { rows: usage } = await pool.query(
      'SELECT * FROM usage_events ORDER BY started DESC LIMIT 200',
    )
    const { rows } = await pool.query(
      "SELECT service FROM heartbeats WHERE checked>now()-interval '20 seconds'",
    )
    const alive = (name: string) => rows.some((r) => r.service === name)
    return { usage, crm, qualifier: alive('qualifier'), dispatcher: alive('dispatcher') }
  })
  app.get('/v1/cases/:id', async (req) => {
    const id = idOf(req.params)
    return transaction(async (db) => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
      const {
        rows: [row],
      } = await db.query(
        `SELECT r.*,o.state delivery, p.case_id IS NOT NULL crm
 FROM lead_reviews r LEFT JOIN mail_outbox o USING(case_id) LEFT JOIN opportunities p USING(case_id) WHERE r.case_id=$1`,
        [id],
      )
      if (!row) return invalid('Unknown case', 404)
      const { rows: drafts } = await db.query(
        'SELECT * FROM lead_drafts WHERE case_id=$1 ORDER BY revision DESC',
        [id],
      )
      const {
        rows: [rejection],
      } = await db.query(
        "SELECT * FROM review_actions WHERE case_id=$1 AND action='reject' ORDER BY decided DESC LIMIT 1",
        [id],
      )
      const { rows: usage } = await db.query(
        'SELECT * FROM usage_events WHERE case_id=$1 ORDER BY started DESC',
        [id],
      )
      return {
        id,
        state: row.state,
        pilot: await pilotDetails(db, id),
        error: row.error,
        qualification: row.scope ? JSON.parse(decrypt(row.scope, id)) : null,
        usage,
        delivery: row.delivery,
        crm: row.crm,
        reason: rejection?.reason ? decrypt(rejection.reason, rejection.request_id) : null,
        drafts: drafts.map(({ revision, digest, actor, created, payload }) => ({
          revision,
          digest,
          actor,
          created,
          ...JSON.parse(decrypt(payload, digest)),
        })),
      }
    })
  })
  for (const edit of [true, false]) {
    app.post(edit ? '/v1/cases/:id/revisions' : '/v1/approvals/:id/decision', async (req) => {
      const id = idOf(req.params)
      const request =
        z.uuid().safeParse(req.headers['idempotency-key']).data ??
        invalid('Idempotency key required', 400)
      const draft = edit ? draftSchema.safeParse(req.body).data : null
      const decision = edit ? null : decisions.safeParse(req.body).data
      if (!draft && !decision) return invalid('Check recipient, subject and content', 422)
      const expected = edit
        ? String(req.headers['if-match'] ?? '').replace(/^"|"$/g, '')
        : decision!.hash
      const action = decision?.action ?? 'edit'
      const proof = hash(JSON.stringify([id, expected, decision ?? draft]))
      return transaction(async (db) => {
        await db.query('SELECT pg_advisory_xact_lock(43101)')
        const {
          rows: [row],
        } = await db.query('SELECT * FROM lead_reviews WHERE case_id=$1 FOR UPDATE', [id])
        if (!row) return invalid('Unknown case', 404)
        const {
          rows: [prior],
        } = await db.query('SELECT request_hash FROM review_actions WHERE request_id=$1', [request])
        if (prior)
          return prior.request_hash === proof
            ? { ok: true, replay: true }
            : invalid('Conflicting decision')
        if (!expected || expected !== row.revision_hash)
          return invalid('Draft changed. Refresh before deciding.', 412)
        if (
          row.state !== 'ready' &&
          !(edit && row.state === 'rejected') &&
          !(action === 'crm' && row.state === 'approved')
        )
          return invalid('This revision is locked')
        const {
          rows: [latest],
        } = await db.query('SELECT payload FROM lead_drafts WHERE digest=$1', [expected])
        const current = draftSchema.parse(JSON.parse(decrypt(latest.payload, expected)))
        const {
          rows: [pilot],
        } = await db.query('SELECT * FROM pilot_status WHERE case_id=$1', [id])
        if (pilot) {
          if (pilot.manual) return invalid('A manual reply is already recorded')
          if (draft && draft.to !== controlled) return invalid('Pilot recipient is fixed', 422)
          if (
            action === 'approve' &&
            (!canReply(pilot) || current.to !== controlled || decision?.policy !== pilot.version)
          )
            return invalid('Pilot policy or thread blocks this reply')
        } else if (decision?.policy !== undefined) return invalid('Unexpected policy version')
        if (
          draft &&
          draft.to !== current.to &&
          (await db.query('SELECT 1 FROM opportunities WHERE case_id=$1', [id])).rowCount
        )
          return invalid('This CRM contact is already linked')
        if (action === 'reject' && !decision?.reason)
          return invalid('Enter a reason to reject', 422)
        if ((action === 'approve' || action === 'crm') && decision?.recipient !== current.to)
          return invalid('Confirm the current recipient', 422)
        if (draft && JSON.stringify(current) === JSON.stringify(draft) && row.state !== 'rejected')
          return invalid('No changes to save')
        const value = draft ? await insertDraft(db, id, row.revision + 1, draft, owner) : expected
        await db.query(
          `INSERT INTO review_actions(request_id,case_id,action,digest,actor,reason,request_hash)
 VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [
            request,
            id,
            action,
            value,
            owner,
            decision?.reason ? encrypt(decision.reason, request) : null,
            proof,
          ],
        )
        if (action === 'reject')
          await db.query("UPDATE lead_reviews SET state='rejected' WHERE case_id=$1", [id])
        if (action === 'approve') {
          await db.query("UPDATE lead_reviews SET state='approved' WHERE case_id=$1", [id])
          await db.query(
            `INSERT INTO mail_outbox(case_id,request_id,digest,expires,message_id,policy_version) VALUES($1,$2,$3,now()+interval '24 hours',$4,$5)`,
            [id, request, value, '<' + request + '@terra.test>', pilot?.version],
          )
        }
        if (action === 'crm') {
          const {
            rows: [event],
          } = await db.query('SELECT * FROM inbox_events WHERE id=$1', [id])
          const info: Enquiry = JSON.parse(
            decrypt(event.payload, event.source + ':' + event.source_key),
          )
          const identity = createHmac('sha256', key('session'))
            .update(current.to.toLowerCase())
            .digest('hex')
          await db.query(
            'INSERT INTO crm_contacts(identity_key,profile) VALUES($1,$2) ON CONFLICT DO NOTHING',
            [
              identity,
              encrypt(
                JSON.stringify({ name: info.name, email: current.to, company: info.company }),
                identity,
              ),
            ],
          )
          const inserted = await db.query(
            `INSERT INTO opportunities(case_id,contact_id,request_id,next_task,follow_up)
 SELECT $1,crm_contacts.id,$2,'Arrange discovery call',c.due FROM crm_contacts CROSS JOIN cases c WHERE identity_key=$3 AND c.id=$1
 ON CONFLICT DO NOTHING`,
            [id, request, identity],
          )
          if (!inserted.rowCount) return invalid('Already accepted into CRM')
        }
        return { ok: true, replay: false }
      })
    })
  }
}
