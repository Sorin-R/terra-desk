import type { PoolClient } from 'pg'
import { open, seal } from '../../packages/database/shadow.ts'
import { pool } from '../../packages/database/runtime.ts'
import { closed, type Opportunity } from '../../packages/contracts/sales.ts'
import {
  defaults,
  validateSale,
  type Purchase,
  type Shared,
  type Settings,
  type Sale,
} from '../../packages/contracts/shared.ts'
import { deny, logAction } from './audit.ts'

export async function sharedSettings(
  business: string,
  db: Pick<PoolClient, 'query'> = pool,
): Promise<Settings> {
  const r = (await db.query('SELECT * FROM shared_settings WHERE business=$1', [business])).rows[0]
  return r ? { ...open(r.payload, 'settings:' + business), revision: r.revision } : defaults
}
export async function purchases(
  business: string,
  db: Pick<PoolClient, 'query'> = pool,
): Promise<Sale[]> {
  const rows = await db.query(
    `SELECT p.*,(SELECT json_agg(json_build_object('network',s.network,'post',s.post,'remote',x.remote)) FROM social_entries x JOIN social_posts s ON s.id=x.source WHERE x.business=p.business AND x.purchase=p.id) social,array(SELECT m.message FROM purchase_messages m JOIN shadow_enquiries e ON e.id=m.message WHERE m.business=p.business AND m.purchase=p.id ORDER BY e.received,m.message) messages FROM purchases p WHERE business=$1 ORDER BY created DESC`,
    [business],
  )
  return rows.rows.map((r) => ({
    ...open(r.payload, 'purchase:' + business + ':' + r.id),
    id: r.id,
    version: r.revision,
    created: r.created.toISOString(),
    messages: r.messages,
    social: r.social ?? [],
  }))
}
export async function storeSale(
  db: PoolClient,
  business: string,
  actor: string,
  settings: Settings,
  id: string,
  version: number,
  data: Purchase,
) {
  if (version > 0) {
    const row = (
      await db.query('SELECT payload FROM purchases WHERE business=$1 AND id=$2 FOR UPDATE', [
        business,
        id,
      ])
    ).rows[0]
    if (
      !row ||
      (open(row.payload, 'purchase:' + business + ':' + id).currency ?? 'GBP') !==
        (data.currency ?? 'GBP')
    )
      deny('Deal currency is fixed when created.', 409)
  }
  const linked =
    version > 0 &&
    !!(
      await db.query('SELECT 1 FROM social_entries WHERE business=$1 AND purchase=$2', [
        business,
        id,
      ])
    ).rowCount
  if (linked && data.messages.length) {
    const { rows } = await db.query(
      'SELECT message FROM purchase_messages WHERE business=$1 AND purchase=$2',
      [business, id],
    )
    if (data.messages.some((m) => !rows.some((r) => r.message === m)))
      deny('Verify private follow-ups in Social Inbox first.', 409)
  }
  const issue = validateSale(data, settings.pipeline, linked)
  if (issue) deny(issue, 422)
  if (
    data.person &&
    !(
      await db.query(
        'SELECT 1 FROM people WHERE business=$1 AND id=$2 AND joined_to IS NULL FOR SHARE',
        [business, data.person],
      )
    ).rowCount
  )
    deny()
  if (data.messages.length) {
    const valid = await db.query(
      `SELECT e.id FROM shadow_enquiries e JOIN desk_accounts a ON a.id=e.account
 WHERE a.business=$1 AND e.id=ANY($2::uuid[]) AND NOT EXISTS(SELECT FROM purchase_messages m WHERE m.business=$1 AND m.message=e.id AND m.purchase<>$3) FOR SHARE OF e`,
      [business, data.messages, id],
    )
    if (valid.rowCount !== data.messages.length)
      deny('Check the selected messages. One is missing or linked to another purchase.', 409)
  }
  const label = settings.pipeline.labels[data.stage]
  const payload = seal(
    {
      ...data,
      reason: data.stage === 'lost' ? data.reason : '',
      remind: closed(data.stage) ? null : data.remind,
      label,
    },
    'purchase:' + business + ':' + id,
  )
  const written =
    version === 0
      ? await db.query(
          'INSERT INTO purchases(business,id,person,payload) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
          [business, id, data.person, payload],
        )
      : await db.query(
          'UPDATE purchases SET person=$3,payload=$4,revision=revision+1 WHERE business=$1 AND id=$2 AND revision=$5',
          [business, id, data.person, payload, version],
        )
  if (!written.rowCount) deny('Opportunity changed. Refresh before saving.', 409)
  await db.query('DELETE FROM purchase_messages WHERE business=$1 AND purchase=$2', [business, id])
  await db.query(
    'INSERT INTO purchase_messages(business,purchase,message) SELECT $1,$2,unnest($3::uuid[])',
    [business, id, data.messages],
  )
  await logAction(db, business, actor, 'Opportunity · ' + label, id)
}
export async function customerList(
  db: Pick<PoolClient, 'query'>,
  business: string,
): Promise<Shared['people']> {
  return (
    await db.query(
      'SELECT id,profile FROM people WHERE business=$1 AND joined_to IS NULL ORDER BY created',
      [business],
    )
  ).rows.map((r) => ({ id: r.id, ...open(r.profile, 'person:' + business + ':' + r.id) }))
}
export function grouped(
  sales: Sale[],
  rows: Opportunity[],
  people: Shared['people'],
  business: string,
): Opportunity[] {
  const attached = new Set(sales.flatMap((s) => s.messages))
  const messages = new Map(rows.map((o) => [o.id, o]))
  const customers = new Map(people.map((p) => [p.id, p]))
  const orders = sales.map((s): Opportunity => {
    const first = s.messages
      .map((id) => messages.get(id))
      .filter((o): o is Opportunity => !!o)
      .sort((a, b) => a.received.localeCompare(b.received))[0]
    const customer = s.person ? customers.get(s.person) : undefined
    return {
      managed: true,
      manual: !first && !s.social?.length,
      social: !!s.social?.length,
      id: s.id,
      revision: s.version,
      assessment: 0,
      settings: 0,
      business,
      account: first?.account ?? business,
      accountLabel:
        s.social?.[0]?.network ??
        (s.messages.length
          ? s.messages.length + ' linked message' + (s.messages.length === 1 ? '' : 's')
          : 'Manual opportunity'),
      days: 0,
      customer: s.person ?? first?.customer ?? s.id,
      name: customer?.name || first?.name || s.title,
      address: customer?.email || first?.address || '',
      company: customer?.company || first?.company || '',
      channel: first?.channel ?? 'email',
      ...(first?.source ? { source: first.source } : {}),
      price: '',
      product: s.title,
      subject: s.title,
      received: s.created,
      score: 0,
      archived: false,
      eligible: false,
      deal: { currency: s.currency, stage: s.stage, value: s.value, remind: s.remind, note: '' },
      lastReply: first?.lastReply ?? null,
      quote: first?.quote ?? null,
      stageLabel: s.label,
    }
  })
  return [...orders, ...rows.filter((o) => !attached.has(o.id))]
}
