import { pinDeadlines } from './deadlines.ts'
import { checkWriter, checkText } from './shared.ts'
import { businessOf } from './business.ts'
import { vps } from './deployment.ts'
import { fromAddress } from '../../packages/database/accounts.ts'
import { category as agentCategory, type Result } from '../../packages/contracts/agent.ts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { mailKey, socialFilterHold } from '../../packages/database/inbox-filter.ts'
import { buildSocial, windowMs } from '../../packages/workflows/meta.ts'
import type { SocialMessage } from '../../packages/contracts/shadow.ts'
import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { buildEmail, buildReply, replyTarget } from '../../packages/workflows/pilot-reply.ts'
import { messageId } from '../../packages/workflows/delivery-check.ts'
import { draftSchema } from '../../packages/contracts/review.ts'
import {
  mailbox,
  inboxPageSize,
  inboxSources,
  inboxViews,
} from '../../packages/contracts/shadow.ts'
import { open, seal, fingerprint } from '../../packages/database/shadow.ts'

// Measure retained inbound messages before conversation grouping or inbox filters.
async function receivedByChannel(scope: string) {
  const { rows } = await pool.query(
    `
   WITH arrivals AS (
     SELECT CASE WHEN is_upwork THEN 'upwork' WHEN chat_result IS NOT NULL THEN 'chat' ELSE coalesce(channel,'email') END AS channel, received,account FROM shadow_enquiries
     UNION ALL
     SELECT CASE WHEN is_upwork THEN 'upwork' ELSE channel END,received,account FROM filter_pending WHERE expires>now()
   ), local_day AS (SELECT (now() AT TIME ZONE 'Europe/London')::date AS today)
   SELECT channel, count(*)::int AS retained,
     count(*) FILTER(WHERE received >= (today::timestamp AT TIME ZONE 'Europe/London'))::int AS today,
     count(*) FILTER(WHERE received >= ((today-6)::timestamp AT TIME ZONE 'Europe/London'))::int AS week,
     count(*) FILTER(WHERE received >= ((today-29)::timestamp AT TIME ZONE 'Europe/London'))::int AS month
   FROM arrivals CROSS JOIN local_day
   WHERE (account IN (SELECT id FROM desk_accounts WHERE id=$1 OR business=$1)) AND received < ((today+1)::timestamp AT TIME ZONE 'Europe/London')
   GROUP BY channel`,
    [scope],
  )
  return Object.fromEntries(rows.map(({ channel, ...counts }) => [channel, counts]))
}
function fail(message: string, statusCode = 409): never {
  throw Object.assign(Error(message), { statusCode, review: true })
}
const caseId = (params: unknown) =>
  z.object({ id: z.uuid() }).safeParse(params).data?.id ?? fail('Invalid enquiry', 400)
const schema = z.strictObject({
  action: z.enum(['checked', 'corrected', 'manual']),
  note: z.string().trim().min(3).max(500),
  body: z.string().trim().max(5000),
  version: z.number().int().nonnegative(),
})

const previewInput = z.strictObject({
  body: draftSchema.shape.body,
  version: z.number().int().nonnegative(),
})
const sendInput = previewInput.extend({
  to: z.email(),
  from: z.email(),
  subject: draftSchema.shape.subject,
  expires: z.number().int(),
  token: z.string().length(64),
  confirm: z.literal(true),
})
const socialConfirmation = sendInput.extend({
  from: z.string().max(90),
  to: z.string().max(160),
})
async function socialHold(db: Pick<PoolClient, 'query'>, id: string, s: SocialMessage) {
  const {
    rows: [link],
  } = await db.query('SELECT account FROM shadow_enquiries WHERE id=$1', [id])
  const filterHold = await socialFilterHold(db, s, id, link?.account)
  if (filterHold) return filterHold
  if (s.sentAt + windowMs <= Date.now()) return 'The 24-hour reply window has closed.'
  const {
    rows: [status],
  } = await db.query(
    `SELECT
 EXISTS(SELECT 1 FROM meta_watch w JOIN desk_accounts d ON d.id=e.account WHERE w.channel=$1 AND d.active AND ((d.id=w.channel AND w.account_hash=$2 AND w.issue IS NULL) OR (d.channel=w.channel AND d.address=$4 AND d.status IS DISTINCT FROM 'permissions')) AND w.checked>now()-interval '30 seconds') connected,
 e.id=(SELECT id FROM shadow_enquiries WHERE account=e.account AND conversation=e.conversation ORDER BY received DESC,captured DESC,id DESC LIMIT 1) latest
 FROM shadow_enquiries e WHERE e.id=$3`,
    [
      s.channel,
      fingerprint(s.channel + ':' + s.account + (s.whatsapp ? ':' + s.whatsapp.business : '')),
      id,
      s.account,
    ],
  )
  if (!status?.connected) return 'Check the Meta connection before replying.'
  if (!status.latest) return 'A newer message has arrived. Open the latest conversation to reply.'
  return ''
}
async function verifyPreview(
  db: PoolClient,
  sid: string,
  { message, digest }: ReturnType<typeof buildEmail>,
  version: number,
  confirmation: z.infer<typeof socialConfirmation> | null,
  social = false,
) {
  if (
    !social &&
    !(
      await db.query(
        "SELECT 1 FROM heartbeats WHERE service='pilot-reply' AND checked>now()-interval '20 seconds'",
      )
    ).rowCount
  )
    fail('The reply service is offline. No email was queued.', 503)
  if (!(await db.query('SELECT 1 FROM sessions WHERE id=$1 AND expires>now()', [sid])).rowCount)
    fail('Sign in required', 401)
  const expires = confirmation?.expires ?? Date.now() + 300000
  const token = fingerprint(JSON.stringify(['preview', sid, digest, version, expires]))
  if (!confirmation)
    return {
      to: message.to,
      from: message.from,
      subject: message.subject,
      body: message.text,
      expires,
      token,
    }
  if (
    confirmation.token !== token ||
    expires <= Date.now() ||
    confirmation.to !== message.to ||
    confirmation.from !== message.from ||
    confirmation.subject !== message.subject
  )
    fail('Preview expired or changed. Preview again.', 412)
  return null
}

export function shadowRoutes(app: FastifyInstance) {
  app.get('/v1/mail', async (req) => {
    const { rows } = await pool.query(
      `SELECT p.id,p.approved,p.finished,p.payload,p.state,s.state sent_copy
       FROM pilot_reply p LEFT JOIN sent_copies s ON s.id=p.id WHERE p.enquiry IS NULL AND (p.compose_account IS NULL OR p.compose_account IN (SELECT id FROM desk_accounts WHERE business=$1)) ORDER BY p.approved DESC LIMIT 20`,
      [businessOf(req)],
    )
    const { rows: mailboxes } = await pool.query(
      "SELECT id,address,business FROM desk_accounts WHERE channel='email' AND business=$1",
      [businessOf(req)],
    )
    return rows.flatMap((r) => {
      const { to, subject, account = 'email' } = open(r.payload, 'compose:' + r.id)
      if (!mailboxes.some((m) => m.id === account)) return []
      return {
        id: r.id,
        account,
        from: mailboxes.find((m) => m.id === account)?.address,
        business: mailboxes.find((m) => m.id === account)?.business,
        to,
        subject,
        state: r.state,
        submitted: r.approved,
        finished: r.finished,
        sentCopy: r.sent_copy,
        messageId: messageId(r.id),
      }
    })
  })
  for (const operation of ['preview', 'send'] as const) {
    app.post('/v1/mail/:id/' + operation, async (req) => {
      const id = caseId(req.params)
      const confirmation =
        operation === 'send'
          ? (sendInput.safeParse(req.body).data ?? fail('Confirm the exact preview.', 422))
          : null
      const account =
        z
          .object({
            account: z.union([z.uuid(), z.literal('email')]).default('email'),
          })
          .safeParse(req.query).data?.account ?? fail('Invalid account.')
      const from = await fromAddress(account)
      const input = confirmation
        ? {
            to: confirmation.to,
            subject: confirmation.subject,
            body: confirmation.body,
          }
        : req.body
      const draft =
        draftSchema.safeParse(input).data ??
        fail('Enter one valid address, a subject and a message.', 422)
      if (confirmation && confirmation.version !== 0) fail('Invalid preview.', 412)
      return transaction(async (db) => {
        if ((await db.query('SELECT 1 FROM pilot_reply WHERE id=$1', [id])).rowCount)
          fail('Already submitted. Check recent emails.')
        let built: ReturnType<typeof buildEmail>
        try {
          built = buildEmail(id, draft, undefined, from)
        } catch {
          fail('This address is unavailable on this mail server.', 422)
        }
        checkText(draft.body)
        const preview = await verifyPreview(db, req.session.get('sid')!, built, 0, confirmation)
        if (preview) return preview
        const result = await db.query(
          'INSERT INTO pilot_reply(id,enquiry,digest,payload,compose_account) VALUES($1,NULL,$2,$3,$4) ON CONFLICT DO NOTHING',
          [id, built.digest, seal({ ...draft, account }, 'compose:' + id), account],
        )
        if (!result.rowCount) fail('Already submitted. Check recent emails.')
        return { state: 'approved' }
      })
    })
  }
  app.get('/v1/shadow/metrics', async (req) => receivedByChannel(businessOf(req)))
  app.get('/v1/shadow', async (req) => {
    const { page, channel, view, category, scope } =
      z
        .object({
          scope: z.string().max(40).default(businessOf(req)),
          channel: z.enum(inboxSources).default('all'),
          category: z.union([agentCategory, z.enum(['all', 'sorted'])]).default('all'),
          view: z.enum(inboxViews).default('active'),
          page: z.coerce.number().int().min(1).max(1000000).default(1),
        })
        .safeParse(req.query).data ?? fail('Invalid inbox page', 400)
    const {
      rows: [watch],
    } = await pool.query(
      "SELECT *,checked>now()-interval '2 minutes' AND status='online' online FROM shadow_watch",
    )
    const { rows: meta } = await pool.query(
      "SELECT channel,checked>now()-interval '30 seconds' online,account_hash IS NOT NULL configured,verified,received,issue FROM meta_watch",
    )
    const primary = businessOf(req) === 'main'
    if (primary && !vps && !watch && !meta.length) return null
    await pinDeadlines(pool, businessOf(req))
    const independent =
      'NOT EXISTS(SELECT FROM purchase_messages pm JOIN social_entries se ON se.purchase=pm.purchase AND se.business=pm.business WHERE pm.message=e.id AND se.qualified)'
    const inbox = `WITH messages AS (
      SELECT (SELECT label FROM desk_accounts WHERE id=e.account) AS "accountLabel",a.category classification,coalesce(a.sorted,false) sorted,e.is_upwork AS upwork,e.id,e.received,e.captured,coalesce(st.due,e.due) due,e.eligible,e.priority,e.archived,e.read_at IS NULL unread,
      CASE WHEN e.chat_result IS NOT NULL THEN 'chat' ELSE coalesce(e.channel,'email') END channel, r.enquiry IS NOT NULL reviewed,p.state delivery,
      coalesce(r.responded,CASE WHEN p.state='accepted' THEN p.finished END) responded,
      (e.has_draft OR coalesce(r.edited,false)) AND p.state IS NULL AND r.responded IS NULL draft,
      e.eligible AND coalesce(r.responded,CASE WHEN p.state='accepted' THEN p.finished END,now())>coalesce(st.due,e.due) missed
      FROM shadow_enquiries e LEFT JOIN shared_threads st ON st.message=e.id AND st.business=(SELECT business FROM desk_accounts WHERE id=e.account) LEFT JOIN agent_tasks a ON a.id=e.id LEFT JOIN inbox_delivery p ON p.enquiry=e.id
      LEFT JOIN (SELECT enquiry,min(recorded) FILTER (WHERE action='manual') responded,
        bool_or(action='corrected') edited FROM shadow_reviews GROUP BY enquiry) r ON r.enquiry=e.id
      -- Keep an individual qualified DM discoverable after a later follow-up.
      WHERE (account IN (SELECT id FROM desk_accounts WHERE id=$4 OR business=$4)) AND ($3<>'lead' OR ${independent}) AND ($3='lead' OR e.conversation IS NULL OR e.id=(SELECT id FROM shadow_enquiries n WHERE n.account=e.account AND n.conversation=e.conversation ORDER BY received DESC,captured DESC,id DESC LIMIT 1))
    ), filtered AS (
      SELECT *, ($1='all' OR (channel=$1 AND NOT upwork)) matches_channel,
        CASE $2 WHEN 'archived' THEN archived ELSE NOT archived AND
        CASE $2 WHEN 'unread' THEN unread WHEN 'priority' THEN priority WHEN 'awaiting' THEN responded IS NULL AND delivery IS NULL
          WHEN 'drafts' THEN draft WHEN 'responded' THEN responded IS NOT NULL ELSE true END END matches_view
      FROM messages WHERE ($3='all' OR $3=classification OR ($3='sorted' AND sorted))
    )`
    const {
      rows: [stats],
    } = await pool.query(
      inbox +
        ` SELECT
      (SELECT json_object_agg(channel,n) FROM (
        SELECT channel,count(*)::int n FROM filter_pending WHERE expires>now() AND (account IN (SELECT id FROM desk_accounts WHERE id=$4 OR business=$4)) GROUP BY channel
        UNION ALL
        SELECT 'upwork',count(*)::int FROM filter_pending WHERE expires>now() AND is_upwork AND (account IN (SELECT id FROM desk_accounts WHERE id=$4 OR business=$4)) HAVING count(*)>0
      ) pending) AS pending_counts,
      (SELECT count(*)::int FROM agent_tasks a JOIN shadow_enquiries e USING(id)
       WHERE a.category='lead' AND ${independent} AND NOT e.archived AND (account IN (SELECT id FROM desk_accounts WHERE id=$4 OR business=$4))) AS qualified,
      count(*) FILTER(WHERE matches_channel AND matches_view)::int total,
      count(*) FILTER(WHERE eligible AND NOT archived)::int eligible,
      count(*) FILTER(WHERE eligible AND reviewed AND NOT archived)::int reviewed,
      count(*) FILTER(WHERE missed AND NOT archived)::int missed,
      count(*) FILTER(WHERE matches_view)::int "all",
      count(*) FILTER(WHERE matches_view AND channel='email' AND NOT upwork)::int email,
      count(*) FILTER(WHERE matches_view AND channel='quote')::int quote,
      count(*) FILTER(WHERE matches_view AND channel='chat')::int chat,
      count(*) FILTER(WHERE matches_view AND channel='messenger')::int messenger,
      count(*) FILTER(WHERE matches_view AND channel='instagram')::int instagram,
      count(*) FILTER(WHERE matches_view AND channel='whatsapp')::int whatsapp,
      count(*) FILTER(WHERE matches_channel AND NOT archived)::int active,
      count(*) FILTER(WHERE matches_channel AND NOT archived AND unread)::int unread,
      count(*) FILTER(WHERE matches_channel AND NOT archived AND priority)::int priority,
      count(*) FILTER(WHERE matches_channel AND NOT archived AND responded IS NULL AND delivery IS NULL)::int awaiting,
      count(*) FILTER(WHERE matches_channel AND NOT archived AND draft)::int drafts,
      count(*) FILTER(WHERE matches_channel AND NOT archived AND responded IS NOT NULL)::int responded,
      count(*) FILTER(WHERE matches_channel AND archived)::int archived FROM filtered`,
      [channel, view, category, scope],
    )
    const { total, qualified, eligible, reviewed, missed, pending_counts, ...counts } = stats
    const { rows } = await pool.query(
      inbox +
        ` SELECT f.*, e.payload,e.folder,
      CASE WHEN a.feedback IS NULL AND f.classification IS NOT NULL THEN a.result END AS verdict
      FROM (
      SELECT * FROM filtered WHERE matches_channel AND matches_view
      ORDER BY received DESC,captured DESC,id DESC LIMIT $5 OFFSET $6
    ) f JOIN shadow_enquiries e ON f.id=e.id
      LEFT JOIN agent_tasks a ON a.id=f.id
      ORDER BY f.received DESC,f.captured DESC,f.id DESC`,
      [channel, view, category, scope, inboxPageSize, (page - 1) * inboxPageSize],
    )
    const entries = rows.map(
      ({
        payload,
        folder,
        verdict,
        matches_channel: _channel,
        matches_view: _view,
        captured: _captured,
        ...row
      }) => {
        const { source, quoteForm, customer } = open(payload, row.id)
        // Only summarise the current assessment, never a superseded verdict or private feedback.
        const assessment: Result | null = verdict ? open(verdict, 'agent:' + row.id) : null
        return {
          ...row,
          reason: assessment?.reason?.slice(0, 350) ?? null,
          subject: source.subject,
          sender: customer?.email || source.email || source.name,
          legacy: folder.endsWith('Terra Pilot'),
          quoteForm: !!quoteForm,
        }
      },
    )
    const socialQualified =
      scope === businessOf(req)
        ? (
            await pool.query(
              'SELECT count(DISTINCT purchase)::int n FROM social_entries WHERE business=$1 AND qualified',
              [businessOf(req)],
            )
          ).rows[0].n
        : 0
    return {
      ...(primary ? watch : {}),
      meta: primary ? meta : [],
      socialQualified,
      qualified: qualified + socialQualified,
      receivedByChannel: await receivedByChannel(scope),
      pendingByChannel: pending_counts ?? {},
      total,
      eligible,
      reviewed,
      missed,
      counts,
      entries,
    }
  })
  app.post('/v1/shadow/:id/labels', async (req) => {
    const id = caseId(req.params)
    const input =
      z
        .union([
          z.strictObject({ read: z.boolean() }),
          z.strictObject({ priority: z.boolean() }),
          z.strictObject({ archived: z.boolean() }),
        ])
        .safeParse(req.body).data ?? fail('Choose one inbox action.', 422)
    const result =
      'read' in input
        ? await pool.query(
            'UPDATE shadow_enquiries SET read_at=CASE WHEN $2 THEN coalesce(read_at,now()) ELSE NULL END WHERE id=$1',
            [id, input.read],
          )
        : 'priority' in input
          ? await pool.query('UPDATE shadow_enquiries SET priority=$2 WHERE id=$1', [
              id,
              input.priority,
            ])
          : await pool.query('UPDATE shadow_enquiries SET archived=$2 WHERE id=$1', [
              id,
              input.archived,
            ])
    if (!result.rowCount) fail('Enquiry unavailable', 404)
    return { ok: true }
  })
  app.get('/v1/shadow/:id', async (req) => {
    const id = caseId(req.params)
    const {
      rows: [row],
    } = await pool.query(
      'SELECT e.payload,e.account,(SELECT label FROM desk_accounts WHERE id=e.account) AS account_label,e.conversation,e.eligible,e.priority,e.archived,e.read_at IS NULL unread,p.id reply_id,p.state,p.finished,p.rejection_code,s.state sent_copy FROM shadow_enquiries e LEFT JOIN inbox_delivery p ON p.enquiry=e.id LEFT JOIN sent_copies s ON s.id=p.id WHERE e.id=$1',
      [id],
    )
    if (!row) fail('Enquiry unavailable', 404)
    const { rows: notes } = await pool.query(
      'SELECT * FROM shadow_reviews WHERE enquiry=$1 ORDER BY recorded DESC',
      [id],
    )
    const content = open(row.payload, id)
    const social = content.social as SocialMessage | undefined
    const hold = social && !row.state ? await socialHold(pool, id, social) : ''
    const history = social
      ? (
          await pool.query(
            `SELECT e.id,e.received,e.payload,r.id review,r.payload answer FROM shadow_enquiries e
     LEFT JOIN inbox_delivery p ON p.enquiry=e.id AND p.state='accepted'
     LEFT JOIN LATERAL (SELECT id,payload FROM shadow_reviews WHERE enquiry=p.enquiry ORDER BY recorded DESC LIMIT 1) r ON true
     WHERE e.account=$4 AND e.conversation=$1 AND e.id<>$2 AND e.received<=$3 ORDER BY e.received DESC,e.captured DESC LIMIT 20`,
            [row.conversation, id, new Date(social.sentAt), row.account],
          )
        ).rows
          .reverse()
          .map((h) => ({
            id: h.id,
            received: h.received,
            body: open(h.payload, h.id).source.details,
            reply: h.review ? open(h.answer, h.review).body : null,
          }))
      : undefined
    const allowed =
      row.eligible &&
      !notes.some((n) => n.action === 'manual') &&
      (social ? !hold : replyTarget(id, content))
    return {
      ...content,
      account: row.account,
      accountLabel: row.account_label,
      socialHold: hold,
      unread: row.unread,
      history,
      priority: row.priority,
      archived: row.archived,
      reply: allowed
        ? {
            state: row.state ?? 'ready',
            rejectionCode: row.rejection_code,
            finished: row.finished,
            sentCopy: row.sent_copy,
            messageId: row.reply_id && !social ? messageId(row.reply_id) : null,
          }
        : null,
      reviews: notes.map((n) => ({
        action: n.action,
        recorded: n.recorded,
        ...open(n.payload, n.id),
      })),
    }
  })
  for (const operation of ['preview', 'send'] as const) {
    for (const socialRoute of [false, true]) {
      app.post('/v1/shadow/:id/' + (socialRoute ? 'social/' : '') + operation, async (req) => {
        const id = caseId(req.params)
        const sid = req.session.get('sid')!
        const confirmation =
          operation === 'send'
            ? ((socialRoute ? socialConfirmation : sendInput).safeParse(req.body).data ??
              fail('Confirm the exact preview.', 422))
            : null
        const input =
          confirmation ?? previewInput.safeParse(req.body).data ?? fail('Check the reply.', 422)
        return transaction(async (db) => {
          await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id])
          const {
            rows: [row],
          } = await db.query(
            'SELECT account,payload FROM shadow_enquiries WHERE id=$1 AND eligible AND NOT archived FOR UPDATE',
            [id],
          )
          await checkWriter(db, id, sid)
          checkText(input.body)
          const content = row && open(row.payload, id)
          const social = content?.social as SocialMessage | undefined
          if (!content || !!social !== socialRoute) fail('This enquiry is read-only.', 403)
          const account = row.account as string
          const from = social ? mailbox : await fromAddress(account, db)
          const target = social ? null : replyTarget(id, content, undefined, from)
          if (!social && !target) fail('This enquiry is read-only.', 403)
          if ((await db.query('SELECT 1 FROM inbox_delivery WHERE enquiry=$1', [id])).rowCount)
            fail('A reply has already been submitted. Reopen the enquiry.')
          const { rows: reviews } = await db.query(
            'SELECT id,action,payload FROM shadow_reviews WHERE enquiry=$1 ORDER BY recorded DESC',
            [id],
          )
          if (reviews.length !== input.version || reviews.some((r) => r.action === 'manual'))
            fail('Review changed. Reopen the enquiry.', 412)
          if (social) {
            const hold = await socialHold(db, id, social)
            if (hold) fail(hold)
            if (input.body.length > 1000) fail('Keep the message within 1,000 characters.', 422)
          } else if (target) {
            const pending = await db.query(
              `SELECT 1 FROM filter_pending p JOIN shadow_enquiries e ON e.id=$1
              WHERE p.account=e.account AND p.channel IN ('email','quote') AND p.captured>=e.captured AND p.expires>now()
              AND p.identities && $2::text[] LIMIT 1`,
              [id, [mailKey('email', target.to, account), mailKey('quote', target.to, account)]],
            )
            if (pending.rowCount)
              fail('Check the newer message from this sender in Needs review before replying.')
            const { rows: newer } = await db.query(
              'SELECT id,payload FROM shadow_enquiries WHERE account=(SELECT account FROM shadow_enquiries WHERE id=$1) AND conversation IS NULL AND id<>$1 AND captured >= (SELECT captured FROM shadow_enquiries WHERE id=$1)',
              [id],
            )
            if (
              newer.some((n) => {
                const other = open(n.payload, n.id)
                return (
                  (other.customer?.email ?? other.source.email).toLowerCase() ===
                  target.to.toLowerCase()
                )
              })
            )
              fail('Another message from this sender needs manual review.')
          }
          const built = social
            ? buildSocial(id, social, input.body)
            : buildReply(target!, input.body, undefined, from)
          const preview = await verifyPreview(db, sid, built, input.version, confirmation, !!social)
          if (preview) return preview
          const { message, digest } = built
          const key = randomUUID()
          const result = social
            ? await db.query(
                'INSERT INTO meta_reply(id,enquiry,digest,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
                [key, id, digest, seal({ social, body: message.text }, 'social:' + key)],
              )
            : await db.query(
                'INSERT INTO pilot_reply(id,enquiry,digest,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
                [key, id, digest, seal({ target, account, body: message.text }, 'reply:' + key)],
              )
          if (!result.rowCount) fail('A reply has already been submitted.')
          const latest = reviews.length
            ? open(reviews[0].payload, reviews[0].id).body
            : open(row.payload, id).draft
          const review = randomUUID()
          await db.query(
            'INSERT INTO shadow_reviews(id,enquiry,action,payload) VALUES($1,$2,$3,$4)',
            [
              review,
              id,
              latest === message.text ? 'checked' : 'corrected',
              seal(
                {
                  body: message.text,
                  note: 'Approved in the reply preview.',
                },
                review,
              ),
            ],
          )
          return { state: 'approved' }
        })
      })
    }
  }
  app.post('/v1/shadow/:id/review', async (req) => {
    const id = caseId(req.params)
    const input = schema.safeParse(req.body).data ?? fail('Check the review and note', 422)
    const key =
      z.uuid().safeParse(req.headers['idempotency-key']).data ??
      fail('A unique review ID is required', 400)
    return transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [id])
      const {
        rows: [entry],
      } = await db.query('SELECT payload FROM shadow_enquiries WHERE id=$1', [id])
      if (!entry) fail('Enquiry unavailable', 404)
      const { rows: all } = await db.query(
        'SELECT * FROM shadow_reviews WHERE enquiry=$1 ORDER BY recorded DESC',
        [id],
      )
      const prior = all.find((row) => row.id === key)
      const { body, note, action } = input
      await checkWriter(db, id, req.session.get('sid')!)
      if (action === 'corrected') checkText(body)
      if (prior) {
        const saved = open(prior.payload, key)
        if (saved.body === body && saved.note === note && prior.action === action)
          return { ok: true }
        fail('Review ID already used')
      }
      if ((await db.query('SELECT 1 FROM inbox_delivery WHERE enquiry=$1', [id])).rowCount)
        fail('Reply already submitted. Reopen the enquiry.')
      if (input.version !== all.length) fail('Review changed. Reopen the enquiry.', 412)
      if (all.some((r) => r.action === 'manual')) fail('Manual response already recorded')
      const latest = all.length
        ? open(all[0].payload, all[0].id).body
        : open(entry.payload, id).draft
      if (action === 'corrected' ? !body || body === latest : body !== latest)
        fail('Save text changes as a correction first.', 422)
      await db.query('INSERT INTO shadow_reviews(id,enquiry,action,payload) VALUES($1,$2,$3,$4)', [
        key,
        id,
        action,
        seal({ body, note }, key),
      ])
      return { ok: true }
    })
  })
}
