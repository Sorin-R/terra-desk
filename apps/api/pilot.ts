import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { transaction, pool } from '../../packages/database/runtime.ts'
import { decrypt, encrypt } from '../../packages/database/capture.ts'
import { controlled, eligible } from '../../packages/contracts/pilot.ts'
import { sender, type Draft } from '../../packages/contracts/review.ts'
import { pilotFixtures } from '../../scripts/pilot-fixtures.ts'

function fail(message: string, statusCode = 409): never {
  throw Object.assign(Error(message), { statusCode, review: true })
}
const lock = (db: PoolClient) => db.query('SELECT pg_advisory_xact_lock(43101)')
const policy = async (db: PoolClient) =>
  (
    await db.query(
      "SELECT mode,version,EXISTS(SELECT FROM heartbeats WHERE service='pilot' AND checked>now()-interval '15 seconds') online FROM pilot_policy ORDER BY version DESC LIMIT 1",
    )
  ).rows[0]
export async function pilotDetails(db: PoolClient, id: string) {
  const {
    rows: [p],
  } = await db.query(
    'SELECT s.*,o.message_id outbound,o.accepted FROM pilot_status s LEFT JOIN mail_outbox o USING(case_id) WHERE s.case_id=$1',
    [id],
  )
  if (!p) return null
  const { rows } = await db.query(
    "SELECT kind,received,message_id id,payload FROM pilot_messages WHERE case_id=$1 AND kind NOT IN ('request','triage') UNION ALL SELECT action,recorded,id::text,note FROM pilot_notes WHERE case_id=$1 ORDER BY received",
    [id],
  )
  return {
    ...p,
    events: rows.map(({ kind, received, id, payload }) => ({
      kind,
      received,
      text: decrypt(payload, id),
    })),
  }
}
const idHash = z.string().regex(/^[a-f0-9]{64}$/)
const modeChange = z.strictObject({
  version: z.number().int(),
  mode: z.enum(['shadow', 'off', 'controlled']),
  confirm: z.literal(true),
  selected: z.uuid().optional(),
  hash: idHash.optional(),
})
const grade = z.strictObject({
  digest: idHash.nullable(),
  action: z.enum(['checked', 'corrected', 'manual', 'reconciled']),
  note: z.string().trim().min(3).max(500),
})
const batch = z.strictObject({ count: z.union([z.literal(1), z.literal(20)]) })
// Mailpit evidence must identify one exact copy of this authorised message.
async function evidence(messageId: string, draft: Draft, start: Date) {
  const signal = AbortSignal.timeout(4500)
  const get = async (path: string) => {
    const r = await fetch('http://mailpit:8025/api/v1/' + path, { signal, redirect: 'error' })
    if (!r.ok) fail('Mailpit evidence unavailable. Keep on hold.')
    return r.json()
  }
  const data = await get('messages?limit=500')
  const hits = data.messages.filter(
    (m: { MessageID: string }) => m.MessageID?.replace(/^<|>$/g, '') === messageId.slice(1, -1),
  )
  if (hits.length !== 1) fail('No unique Mailpit match. Keep on hold and do not resend.')
  const mail = await get('message/' + encodeURIComponent(hits[0].ID))
  // The list exposes the server capture time. The detail Date is a sender-controlled header.
  const when = new Date(hits[0].Created)
  if (
    mail.ID !== hits[0].ID ||
    mail.MessageID !== hits[0].MessageID ||
    mail.From?.Address !== sender ||
    mail.To?.length !== 1 ||
    mail.To[0].Address !== draft.to ||
    mail.Cc?.length ||
    mail.Bcc?.length ||
    mail.Subject !== draft.subject ||
    mail.Text?.replaceAll('\r', '').trim() !== draft.body.replaceAll('\r', '').trim() ||
    !Number.isFinite(+when) ||
    +when < +start - 2000 ||
    +when > Date.now() + 2000
  )
    fail('Mailpit content or timing mismatch. Keep on hold.')
  return when
}

export function pilotRoutes(app: FastifyInstance) {
  app.get('/v1/pilot', async () =>
    transaction(async (db) => {
      await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
      const config = await policy(db)
      const { rows } = await db.query(
        'SELECT p.*,r.state,r.revision,e.received,c.due,o.state delivery,coalesce(o.accepted,p.manual) responded,coalesce(o.accepted,p.manual,now())>c.due missed,' +
          "(SELECT count(*)::int FROM lead_drafts d WHERE d.case_id=p.case_id AND actor='Local owner') corrections," +
          '(SELECT CASE WHEN count(cost_usd)=count(*) THEN coalesce(sum(cost_usd),0) END FROM usage_events u WHERE u.case_id=p.case_id) cost ' +
          'FROM pilot_status p JOIN lead_reviews r USING(case_id) JOIN cases c ON c.id=p.case_id JOIN inbox_events e ON e.id=p.case_id LEFT JOIN mail_outbox o ON o.case_id=p.case_id ORDER BY e.received,e.source_key',
      )
      return { ...config, cases: rows }
    }),
  )
  app.post('/v1/pilot/policy', async (req) => {
    const change = modeChange.safeParse(req.body).data ?? fail('Confirm the pilot policy', 422)
    return transaction(async (db) => {
      await lock(db)
      const current = await policy(db)
      if (current.version !== change.version) fail('Policy changed. Refresh the pilot.', 412)
      if (change.mode === 'controlled') {
        const {
          rows: [p],
        } = await db.query(
          'SELECT p.*,r.revision_hash,r.state FROM pilot_status p JOIN lead_reviews r USING(case_id) WHERE p.case_id=$1',
          [change.selected],
        )
        if (
          !current.online ||
          current.mode !== 'shadow' ||
          !p ||
          !eligible(p) ||
          !p.grade ||
          p.state !== 'ready' ||
          p.revision_hash !== change.hash
        )
          fail('Check this exact draft in shadow mode first')
      } else if (change.selected || change.hash || change.mode === current.mode)
        fail('Invalid mode transition')
      if (change.mode === 'shadow') await pilotFixtures(0)
      await db.query(
        "INSERT INTO pilot_policy(mode,actor,selected,approved_digest) VALUES($1,'Local owner',$2,$3)",
        [change.mode, change.selected, change.hash],
      )
      return { ok: true }
    })
  })
  app.post(
    '/v1/pilot/samples',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req) => {
      const input = batch.safeParse(req.body).data ?? fail('Select a sample count', 422)
      if (
        (await pool.query('SELECT mode FROM pilot_policy ORDER BY version DESC LIMIT 1')).rows[0]
          .mode !== 'shadow'
      )
        fail('Start shadow review first')
      await pilotFixtures(input.count)
      return { ok: true }
    },
  )
  app.post('/v1/pilot/:id/notes', async (req) => {
    const id =
      z.object({ id: z.uuid() }).safeParse(req.params).data?.id ?? fail('Invalid case', 400)
    const input = grade.safeParse(req.body).data ?? fail('Add a review note', 422)
    const key =
      z.uuid().safeParse(req.headers['idempotency-key']).data ??
      fail('Idempotency key required', 400)
    return transaction(async (db) => {
      await lock(db)
      const {
        rows: [r],
      } = await db.query(
        'SELECT p.*,r.state,r.revision_hash,r.revision FROM pilot_status p JOIN lead_reviews r USING(case_id) WHERE p.case_id=$1 FOR UPDATE OF r',
        [id],
      )
      if (!r) fail('Pilot case missing', 404)
      const {
        rows: [prior],
      } = await db.query('SELECT * FROM pilot_notes WHERE id=$1', [key])
      if (prior) {
        if (
          prior.case_id === id &&
          prior.action === input.action &&
          prior.digest === input.digest &&
          decrypt(prior.note, key) === input.note
        )
          return { ok: true, replay: true }
        fail('Conflicting review note')
      }
      if (input.digest !== r.revision_hash) fail('Review has changed', 412)
      if (input.action === 'reconciled') {
        const {
          rows: [out],
        } = await db.query(
          "SELECT o.*,d.payload FROM mail_outbox o JOIN lead_drafts d USING(digest) WHERE o.case_id=$1 AND o.state='unknown' AND o.digest=$2 FOR UPDATE OF o",
          [id, input.digest],
        )
        if (!out) fail('No uncertain dispatch')
        const when = await evidence(
          out.message_id,
          JSON.parse(decrypt(out.payload, out.digest)),
          out.started,
        )
        await db.query("UPDATE mail_outbox SET state='accepted',accepted=$2 WHERE case_id=$1", [
          id,
          when,
        ])
      } else if (input.action === 'manual') {
        if (
          r.manual ||
          !['ready', 'held', 'failed', 'rejected'].includes(r.state) ||
          (await db.query('SELECT 1 FROM mail_outbox WHERE case_id=$1', [id])).rowCount
        )
          fail('Reply already recorded or pending')
      } else if (
        r.mode !== 'shadow' ||
        r.grade ||
        !r.requested ||
        r.state !== 'ready' ||
        (r.revision > 1 && input.action !== 'corrected')
      )
        fail('Review the current shadow draft and record any corrections')
      await db.query(
        "INSERT INTO pilot_notes(id,case_id,digest,action,note,actor) VALUES($1,$2,$3,$4,$5,'Local owner')",
        [key, id, input.digest, input.action, encrypt(input.note, key)],
      )
      return { ok: true }
    })
  })
}
