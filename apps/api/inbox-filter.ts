import { businessOf } from './business.ts'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import {
  lockFilters,
  matchContact,
  phoneKey,
  mailKey,
  senderFor,
} from '../../packages/database/inbox-filter.ts'
import { internationalNumber } from '../../packages/workflows/inbox-filter.ts'
import {
  filterNames,
  type FilterChannel,
  type ChannelFilter,
  type ChannelReview,
  type ContactDecision,
} from '../../packages/contracts/inbox-filter.ts'

const revision = z.number().int().nonnegative()
const decision = z.enum(['approve', 'exclude'])
const settings = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('mode'), revision, automatic: z.boolean() }),
  z.strictObject({
    action: z.literal('add'),
    account: z.string().max(40).optional(),
    revision,
    address: z.string().trim().max(254),
    label: z.string().trim().max(60),
    decision,
  }),
  z.strictObject({ action: z.literal('update'), revision, id: z.uuid(), decision }),
  z.strictObject({ action: z.literal('remove'), revision, id: z.uuid() }),
  z.strictObject({ action: z.literal('sender'), revision, id: z.uuid(), decision }),
])
const review = z.strictObject({
  id: z.uuid(),
  action: z.enum(['admit', 'discard', 'approve', 'exclude']),
})
function fail(error: string, statusCode = 409): never {
  throw Object.assign(Error(error), { statusCode, review: true })
}
function channelOf(params: unknown) {
  return (
    z.object({ channel: z.enum(Object.keys(filterNames) as FilterChannel[]) }).safeParse(params)
      .data?.channel ?? fail('Unknown inbox channel.', 404)
  )
}
async function applyRule(
  db: PoolClient,
  channel: FilterChannel,
  keys: string[],
  rule: ContactDecision,
  business: string,
) {
  if (rule === 'exclude' && channel !== 'whatsapp') return
  const { rows } = await db.query(
    'SELECT id,identities FROM filter_pending WHERE channel=$2 AND identities && $1::text[] AND expires>now() AND account IN (SELECT id FROM desk_accounts WHERE business=$3)',
    [keys, channel, business],
  )
  for (const item of rows) {
    if (rule === 'exclude') await db.query('DELETE FROM filter_pending WHERE id=$1', [item.id])
    else if ((await matchContact(db, item.identities, business))?.decision !== 'exclude')
      await db.query('SELECT filter_admit($1)', [item.id])
  }
}
async function addContact(
  db: PoolClient,
  channel: FilterChannel,
  keys: string[],
  display: string,
  label: string,
  rule: ContactDecision,
  business: string,
) {
  if (!keys.length) fail('No reliable contact address. Review just this message.', 422)
  const pending = await db.query(
    'SELECT identities FROM filter_pending WHERE channel=$2 AND identities && $1::text[] AND expires>now() AND account IN (SELECT id FROM desk_accounts WHERE business=$3)',
    [keys, channel, business],
  )
  const identities = [
    ...new Set([...keys, ...pending.rows.flatMap((p) => p.identities as string[])]),
  ]
  if (await matchContact(db, identities, business))
    fail('This contact already has a rule. Change it in Filtering settings.')
  const id = randomUUID()
  await db.query(
    'INSERT INTO filter_contacts(id,channel,identities,decision,payload,business) VALUES($1,$2,$3,$4,$5,$6)',
    [
      id,
      channel,
      identities,
      rule,
      seal({ address: display, label }, 'filter-contact:' + id),
      business,
    ],
  )
  await applyRule(db, channel, identities, rule, business)
}

export function inboxFilterRoutes(app: FastifyInstance) {
  const path = '/v1/inbox-filter/:channel'
  app.get(path + '/filters', async (req): Promise<ChannelFilter> => {
    const channel = channelOf(req.params)
    const business = businessOf(req)
    const { rows } = await pool.query(
      "SELECT f.revision,f.automatic,c.id,c.decision,c.payload FROM (SELECT revision,automatic,channel FROM inbox_filter WHERE $2='main' UNION ALL SELECT revision,automatic,channel FROM business_filter WHERE business=$2) f LEFT JOIN filter_contacts c ON c.channel=f.channel AND c.business=$2 WHERE f.channel=$1 ORDER BY c.id",
      [channel, business],
    )
    return {
      revision: rows[0].revision,
      automatic: rows[0].automatic,
      contacts: rows
        .filter((r) => r.id)
        .map((r) => ({
          id: r.id,
          decision: r.decision,
          ...open(r.payload, 'filter-contact:' + r.id),
        })),
    }
  })
  app.post(path + '/filters', async (req) => {
    const channel = channelOf(req.params)
    const business = businessOf(req)
    const input = settings.safeParse(req.body).data ?? fail('Check the filter settings.', 400)
    return transaction(async (db) => {
      await lockFilters(db)
      const result =
        business !== 'main'
          ? await db.query(
              'UPDATE business_filter SET revision=revision+1 WHERE revision=$1 AND channel=$2 AND business=$3',
              [input.revision, channel, business],
            )
          : await db.query(
              'UPDATE inbox_filter SET revision=revision+1 WHERE revision=$1 AND channel=$2',
              [input.revision, channel],
            )
      if (!result.rowCount) fail('Settings changed. Review the latest list and try again.')
      if (input.action === 'mode') {
        if (business !== 'main')
          await db.query(
            'UPDATE business_filter SET automatic=$1 WHERE channel=$2 AND business=$3',
            [input.automatic, channel, business],
          )
        else
          await db.query('UPDATE inbox_filter SET automatic=$1 WHERE channel=$2', [
            input.automatic,
            channel,
          ])
      } else if (input.action === 'add') {
        const source = channel === 'quote' ? 'email' : channel
        const account = input.account ?? source
        if (
          !(
            await db.query(
              'SELECT 1 FROM desk_accounts WHERE business=$1 AND id=$2 AND channel=$3',
              [business, account, source],
            )
          ).rowCount
        )
          fail('Choose an account for this business.', 404)
        if (channel === 'whatsapp') {
          const number =
            internationalNumber(input.address) ??
            fail('Include the country code, for example +44 7700 900123.', 422)
          await addContact(
            db,
            channel,
            [phoneKey(number, account)],
            '+' + number,
            input.label,
            input.decision,
            business,
          )
        } else if (channel === 'email' || channel === 'quote') {
          const email =
            z.email().safeParse(input.address.toLowerCase()).data ??
            fail('Enter a valid email address.', 422)
          await addContact(
            db,
            channel,
            [mailKey(channel, email, account)],
            email,
            input.label,
            input.decision,
            business,
          )
        } else fail('Add this contact from a conversation.', 422)
      } else if (input.action === 'sender') {
        const {
          rows: [row],
        } = await db.query(
          'SELECT account,payload FROM shadow_enquiries WHERE channel=$2 AND id=$1',
          [input.id, channel],
        )
        if (!row) fail('Conversation unavailable.', 404)
        const sender = senderFor(open(row.payload, input.id), row.account)
        await addContact(db, channel, sender.keys, sender.address, '', input.decision, business)
      } else if (input.action === 'remove') {
        if (
          !(
            await db.query(
              'DELETE FROM filter_contacts WHERE id=$1 AND channel=$2 AND business=$3',
              [input.id, channel, business],
            )
          ).rowCount
        )
          fail('Contact unavailable.')
      } else {
        const {
          rows: [row],
        } = await db.query(
          'UPDATE filter_contacts SET decision=$2 WHERE id=$1 AND channel=$3 AND business=$4 RETURNING identities',
          [input.id, input.decision, channel, business],
        )
        if (!row) fail('Contact unavailable.')
        await applyRule(db, channel, row.identities, input.decision, business)
      }
      return { ok: true }
    })
  })
  app.get(path + '/review', async (req): Promise<ChannelReview> => {
    const channel = channelOf(req.params)
    const business = businessOf(req)
    const { page, scope, ordinary } =
      z
        .strictObject({
          scope: z.string().max(40).default(business),
          ordinary: z.literal('1').optional(),
          page: z.coerce.number().int().min(1).max(100000).default(1),
        })
        .safeParse(req.query).data ?? fail('Invalid review page.', 400)
    const { rows } = await pool.query(
      `SELECT (SELECT label FROM desk_accounts WHERE id=filter_pending.account) AS label,id,payload,reason,received,expires,count(*) OVER() AS total FROM filter_pending WHERE channel=$2 AND expires>now() AND (NOT $4::boolean OR NOT is_upwork) AND (account IN (SELECT id FROM desk_accounts WHERE id=$3 OR business=$3)) ORDER BY captured DESC,id LIMIT 20 OFFSET $1`,
      [(page - 1) * 20, channel, scope, channel === 'email' && ordinary === '1'],
    )
    return {
      total: Number(rows[0]?.total ?? 0),
      items: rows.map((row) => {
        const content = open(row.payload, row.id)
        const sender = senderFor(content)
        return {
          id: row.id,
          received: row.received,
          expires: row.expires,
          address: (sender.address || 'Unconfirmed contact') + ' · ' + row.label,
          canSetRule: !!sender.keys.length,
          text: (content.social ? '' : content.source.subject + '\n') + content.source.details,
          reason: row.reason,
        }
      }),
    }
  })
  app.post(path + '/review', async (req) => {
    const channel = channelOf(req.params)
    const business = businessOf(req)
    const input = review.safeParse(req.body).data ?? fail('Check the review decision.', 400)
    return transaction(async (db) => {
      await lockFilters(db)
      const {
        rows: [row],
      } = await db.query(
        'SELECT identities,payload FROM filter_pending WHERE id=$1 AND channel=$2 AND expires>now()',
        [input.id, channel],
      )
      if (!row) fail('Already reviewed or expired. Refresh the list.')
      if (input.action === 'discard') {
        await db.query('DELETE FROM filter_pending WHERE id=$1', [input.id])
      } else if (input.action === 'admit') {
        if (
          channel === 'whatsapp' &&
          (await matchContact(db, row.identities, business))?.decision === 'exclude'
        )
          fail('This contact is excluded.')
        const {
          rows: [result],
        } = await db.query('SELECT filter_admit($1) AS moved', [input.id])
        if (!result.moved) fail('Already reviewed or expired.')
      } else {
        await addContact(
          db,
          channel,
          row.identities,
          senderFor(open(row.payload, input.id)).address,
          '',
          input.action,
          business,
        )
        if (business !== 'main')
          await db.query(
            'UPDATE business_filter SET revision=revision+1 WHERE channel=$1 AND business=$2',
            [channel, business],
          )
        else
          await db.query('UPDATE inbox_filter SET revision=revision+1 WHERE channel=$1', [channel])
      }
      return { ok: true }
    })
  })
}
