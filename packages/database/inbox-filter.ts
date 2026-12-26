import { isUpwork } from '../workflows/upwork.ts'
import type { Pool, PoolClient } from 'pg'
import { socialRecipient, type ShadowContent, type SocialMessage } from '../contracts/shadow.ts'
import type { ContactDecision, FilterChannel } from '../contracts/inbox-filter.ts'
import { fingerprint, seal } from './shadow.ts'
import { classifyMessage } from '../workflows/inbox-filter.ts'
import { chatLead, websiteChat } from '../workflows/quote-mail.ts'

type DB = Pick<PoolClient | Pool, 'query'>
export const phoneKey = (phone: string, account = 'whatsapp') => {
  const k = fingerprint('wa:phone:' + phone)
  return account === 'whatsapp' ? k : fingerprint(account + ':' + k)
}
export function identitiesFor(s: SocialMessage, account: string = s.channel) {
  if (s.channel !== 'whatsapp')
    return [fingerprint(JSON.stringify([s.channel, s.account, s.sender]))]
  if (!s.whatsapp) throw Error('Expected WhatsApp sender')
  const keys = [
    s.sender.includes('.')
      ? fingerprint('wa:user:' + s.whatsapp.business + ':' + s.sender)
      : phoneKey(s.sender),
  ]
  if (s.whatsapp.phone) keys.push(phoneKey(s.whatsapp.phone))
  return [...new Set(keys)].map((k) =>
    account === 'whatsapp' ? k : fingerprint(account + ':' + k),
  )
}
export const mailKey = (channel: FilterChannel, email: string, account = 'email') =>
  fingerprint((account === 'email' ? '' : account + ':') + channel + ':mail:' + email.toLowerCase())
export function senderFor(content: ShadowContent, account?: string) {
  if (content.social) {
    const s = content.social
    const value = socialRecipient(s)
    return {
      keys: identitiesFor(s, account),
      address: s.channel === 'whatsapp' && !value.includes('.') ? '+' + value : value,
    }
  }
  // Form relays serve many customers. An unmatched form cannot create a sender rule.
  const email = content.quoteForm ? content.customer?.email : content.source.email
  return {
    keys: email ? [mailKey(content.quoteForm ? 'quote' : 'email', email, account)] : [],
    address: email ?? '',
  }
}
export function lockFilters(db: PoolClient) {
  return db.query("SELECT pg_advisory_xact_lock(hashtext('inbox:filter-settings'))")
}
export async function matchContact(db: DB, keys: string[], business: string) {
  const result = await db.query<{ id: string; decision: ContactDecision; identities: string[] }>(
    "SELECT id,decision,identities FROM filter_contacts WHERE business=$2 AND identities && $1::text[] ORDER BY (decision='exclude') DESC,id LIMIT 1",
    [keys, business],
  )
  return result.rows[0]
}

// The caller holds the filter lock for the whole signed batch. No message text is passed to SQL.
export async function routeMessage(
  db: PoolClient,
  channel: FilterChannel,
  keys: string[],
  text: string,
  key: string,
  manual = false,
  account: string = channel === 'quote' ? 'email' : channel,
) {
  const {
    rows: [{ business }],
  } = await db.query('SELECT business FROM desk_accounts WHERE id=$1', [account])
  const contact = keys.length ? await matchContact(db, keys, business) : undefined
  if (
    channel === 'whatsapp' &&
    contact &&
    keys.length > 1 &&
    keys.some((k) => !contact.identities.includes(k))
  ) {
    await db.query('UPDATE filter_contacts SET identities=$2 WHERE id=$1', [
      contact.id,
      [...new Set([...contact.identities, ...keys])],
    ])
  }
  const {
    rows: [policy],
  } =
    business === 'main'
      ? await db.query('SELECT automatic FROM inbox_filter WHERE channel=$1', [channel])
      : await db.query('SELECT automatic FROM business_filter WHERE channel=$1 AND business=$2', [
          channel,
          business,
        ])
  const result = classifyMessage(text, contact?.decision, policy.automatic)
  if (result === 'discard' && channel === 'whatsapp') return null
  const reason =
    contact?.decision === 'exclude'
      ? 'Sender on review list'
      : !policy.automatic && !contact
        ? 'Unlisted contact'
        : result === 'discard'
          ? 'Possible personal message or promotion'
          : manual && !contact
            ? 'Check the original message'
            : result === 'review'
              ? 'Unclear topic'
              : ''
  const seen = await db.query(
    `INSERT INTO filter_seen(fingerprint)
    SELECT $1 WHERE NOT EXISTS(SELECT FROM shadow_enquiries WHERE fingerprint=$1)
      AND NOT EXISTS(SELECT FROM filter_pending WHERE fingerprint=$1)
    ON CONFLICT DO NOTHING`,
    [key],
  )
  return seen.rowCount ? { reason, keys, channel } : null
}
export async function saveIncoming(
  db: PoolClient,
  plan: { reason: string; keys: string[]; channel: FilterChannel },
  row: {
    id: string
    key: string
    folder: string
    validity: string
    uid: number
    received: Date
    due: Date
    content: ShadowContent
    thread?: string
    account?: string
  },
) {
  const { id, key, folder, validity, uid, received, due, content, thread } = row
  const upwork = plan.channel === 'email' && isUpwork(row.account ?? 'email', content.source.email)
  const values = [
    id,
    key,
    folder,
    validity,
    uid,
    received,
    due,
    !upwork && (content.route === 'lead' || content.route === 'social'),
    seal(content, id),
    plan.channel,
    !!content.draft,
    thread ?? null,
    row.account ?? content.social?.channel ?? 'email',
  ]
  const chat =
    plan.channel === 'quote' && websiteChat(content.source.subject, row.account ?? 'email')
  if (plan.reason && !chat) {
    await db.query(
      `INSERT INTO filter_pending(id,fingerprint,folder,validity,uid,received,due,eligible,payload,channel,has_draft,conversation,account,identities,reason,is_upwork,expires)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,now()+CASE WHEN $10='whatsapp' THEN interval '7 days' ELSE interval '12 months' END)`,
      [...values, plan.keys, plan.reason, upwork],
    )
  } else {
    await db.query(
      `INSERT INTO shadow_enquiries(id,fingerprint,folder,validity,uid,received,due,eligible,payload,channel,has_draft,conversation,account,captured,chat_result,is_upwork)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,clock_timestamp(),$14,$15) ON CONFLICT DO NOTHING`,
      [...values, chat ? seal(chatLead(), 'agent:' + id) : null, upwork],
    )
  }
}
export async function cleanFilters(db: DB) {
  await db.query('DELETE FROM filter_pending WHERE expires<=now()')
  await db.query('DELETE FROM filter_seen WHERE expires<=now()')
}
export async function socialFilterHold(db: DB, s: SocialMessage, id: string, account: string) {
  const keys = identitiesFor(s, account)
  const {
    rows: [{ business }],
  } = await db.query('SELECT business FROM desk_accounts WHERE id=$1', [account])
  if (s.channel === 'whatsapp' && (await matchContact(db, keys, business))?.decision === 'exclude')
    return 'This WhatsApp contact is excluded.'
  const newer = await db.query(
    `SELECT 1 FROM filter_pending p JOIN shadow_enquiries e ON e.id=$1
    WHERE p.account=e.account AND p.conversation=e.conversation AND p.expires>now() AND (p.received,p.captured)>=(e.received,e.captured) LIMIT 1`,
    [id],
  )
  return newer.rowCount ? 'Check the newer message in Needs review before replying.' : ''
}
