import { setupProgress } from '../../packages/contracts/setup.ts'
import { businessOf, reserveBusinessName } from './business.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { FastifyInstance } from 'fastify'
import { pool, transaction } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import { accountInput, mailProviders, type Credentials } from '../../packages/contracts/accounts.ts'
import { mailbox } from '../../packages/contracts/shadow.ts'
import { initial } from '../../packages/contracts/library.ts'
import { checkMailbox } from '../../packages/workflows/mail-account.ts'
import { checkMessengerToken } from '../../packages/workflows/messenger-token.ts'
import { instagramAccount } from '../../packages/workflows/instagram-account.ts'
import { readSettings } from '../../packages/workflows/connection-env.ts'
import { localTest } from '../../packages/workflows/pilot-reply.ts'

function fail(message: string, statusCode = 422): never {
  throw Object.assign(Error(message), { review: true, statusCode })
}
export function primaryIds() {
  const m = readSettings('/connections/meta')
  return {
    email: mailbox,
    messenger: m.META_PAGE_ID,
    instagram: m.INSTAGRAM_ID,
    whatsapp: readSettings('/connections/whatsapp').WHATSAPP_PHONE_ID,
  }
}
async function verify(c: Credentials, mail: boolean) {
  if (localTest) {
    if (c.token !== 'fixture-credentials-only' || (mail && !c.address.endsWith('.test')))
      throw Error()
    return mail ? { folder: 'INBOX', validity: '1', baseline: 0 } : undefined
  }
  if (mail) return checkMailbox(c)
  const secret = readSettings('/connections/meta').META_APP_SECRET
  if (c.provider === 'whatsapp') {
    if (!readSettings('/connections/whatsapp').WHATSAPP_APP_SECRET || !c.waba) throw Error()
    const resp = await fetch(
      'https://graph.facebook.com/v27.0/' + c.waba + '/phone_numbers?fields=id&limit=100',
      {
        headers: { Authorization: 'Bearer ' + c.token },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      },
    )
    if (
      !resp.ok ||
      !z
        .object({ data: z.array(z.object({ id: z.string() })) })
        .parse(await resp.json())
        .data.some((p) => p.id === c.address)
    )
      throw Error()
  } else {
    if (!secret) throw Error()
    const profile =
      c.provider === 'messenger'
        ? await checkMessengerToken(c.token, secret, fetch, c.address)
        : await instagramAccount(c.token, c.unified ? 'unified' : 'direct', c.address)
    if ('error' in profile || profile.id !== c.address) throw Error()
  }
}
export function accountRoutes(app: FastifyInstance) {
  const path = '/v1/agent/accounts'
  app.get(path, async (req) => {
    const business = businessOf(req)
    const { rows: businesses } = await pool.query(
      "SELECT id,name,CASE WHEN id<>$1 THEN false WHEN id='main' THEN (SELECT consent FROM agent_config) ELSE consent END consent FROM businesses ORDER BY (id='main') DESC,name",
      [business],
    )
    const { rows } = await pool.query(
      `SELECT a.*,coalesce(r.n,0) received FROM desk_accounts a LEFT JOIN
 (SELECT account,count(*)::int n FROM (SELECT account FROM shadow_enquiries UNION ALL SELECT account FROM filter_pending WHERE expires>now()) m GROUP BY account) r ON a.id=r.account WHERE a.business=$1 ORDER BY a.provider,a.label`,
      [business],
    )
    const ids = primaryIds()
    const accounts = rows.map((a) => ({
      ...a,
      address: a.address || ids[a.id as keyof typeof ids] || '',
      qualified: 0,
      won: 0,
      revenue: 0,
    }))
    const byId = new Map(accounts.map((account) => [account.id, account]))
    const { rows: deals } = await pool.query(
      "SELECT e.account,e.id,d.payload,t.feedback FROM shadow_enquiries e JOIN agent_tasks t USING(id) LEFT JOIN sales_deals d USING(id) WHERE t.category IN ('lead','product') AND e.account IN (SELECT id FROM desk_accounts WHERE business=$1)",
      [business],
    )
    for (const d of deals) {
      const a = byId.get(d.account)
      if (!a) continue
      a.qualified++
      const deal = d.payload ? open(d.payload, 'sale:' + d.id) : null
      const f = d.feedback ? open(d.feedback, 'feedback:' + d.id) : null
      if ((deal?.stage ?? f?.outcome) === 'won') {
        a.won++
        a.revenue += deal ? (deal.value ?? 0) : (f?.value ?? 0)
      }
    }
    const {rows:[profile]} = await pool.query<{payload:Buffer}>('SELECT payload FROM desk_setup WHERE business=$1',[business])
    if(!profile) return { businesses, accounts }
    const saved = setupProgress.parse(open(profile.payload,'setup:'+business))
    return { businesses, accounts, setup: { logo:saved.card.logo, finished:saved.finished } }
  })
  app.post(path + '/business', async (req) => {
    const { name } =
      z.strictObject({ name: z.string().trim().min(1).max(72) }).safeParse(req.body).data ??
      fail('Choose a business name.')
    const id = randomUUID()
    const settings = { ...initial, business: name, consent: false, products: [], skills: [] }
    return transaction(async (db) => {
      await reserveBusinessName(db, id, name)
      const created = await db.query(
        'WITH created AS (INSERT INTO businesses(id,name,payload,modes) VALUES($1,$2,$3,$4) RETURNING id) INSERT INTO business_filter(business,channel) SELECT id,channel FROM created CROSS JOIN inbox_filter',
        [id, name, seal(settings, 'agent-settings:' + id), settings.modes],
      )
      if (!created.rowCount) fail('Inbox filters unavailable. Try again later.', 503)
      return { id }
    })
  })
  app.post(path + '/state', async (req) => {
    const { id, active } =
      z.strictObject({ id: z.uuid(), active: z.boolean() }).safeParse(req.body).data ??
      fail('Choose an additional account.')
    const r = await pool.query(
      'UPDATE desk_accounts SET active=$2,checked=NULL,status=NULL WHERE id=$1 AND business=$3',
      [id, active, businessOf(req)],
    )
    if (!r.rowCount) fail('Unknown account.')
    return { ok: true }
  })
  app.post(path, { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (req) => {
    const c = accountInput.safeParse(req.body).data ?? fail('Check all fields and credentials.')
    if (/\p{Cc}/u.test(c.label)) fail('Choose a single-line account label.')
    const mail = mailProviders.some((p) => p === c.provider)
    const channel = mail ? 'email' : c.provider
    if (mail) c.address = c.address.toLowerCase()
    if (mail ? !z.email().safeParse(c.address).success : !/^\d{1,32}$/.test(c.address))
      fail('Enter the mailbox address or numeric account ID.')
    if (!mail && (!/^\S{16,}$/.test(c.token) || (c.provider === 'whatsapp' && !c.waba)))
      fail('Check the token and account IDs.')
    if (!mail && !localTest && !primaryIds()[channel as keyof ReturnType<typeof primaryIds>])
      fail('Configure the primary connection for this channel first.')
    if (Object.entries(primaryIds()).some(([k, v]) => channel === k && v === c.address))
      fail('This is already your primary account.')
    const start = await verify(c, mail).catch(() =>
      fail(
        mail
          ? 'Sign-in failed. Check IMAP and SMTP access and credentials.'
          : 'Could not confirm this account and token. Check the primary app and permissions.',
      ),
    )
    return transaction(async (db) => {
      const {
        rows: [org],
      } = await db.query('SELECT id FROM businesses WHERE id=$1 FOR UPDATE', [c.business])
      if (!org) fail('Unknown business.')
      const {
        rows: [old],
      } = await db.query(
        'SELECT a.*,k.payload FROM desk_accounts a JOIN account_keys k ON k.account=a.id WHERE channel=$1 AND address=$2 FOR UPDATE',
        [channel, c.address],
      )
      if (old?.id !== c.id) fail('Use Update on the existing account to change credentials.', 409)
      if (old && (old.business !== c.business || old.provider !== c.provider))
        fail('Account belongs to a different business or provider.', 409)
      const id = old?.id ?? randomUUID()
      if (old) {
        const last = open(old.payload, 'account:' + id)
        if (c.waba !== last.waba || start?.validity !== last.start?.validity)
          fail('Account identity or folder changed. Check it before reconnecting.')
        await db.query(
          'UPDATE desk_accounts SET label=$2,active=true,status=NULL,checked=NULL WHERE id=$1',
          [id, c.label],
        )
      } else {
        const inserted = await db.query(
          'INSERT INTO desk_accounts(id,business,channel,provider,address,label) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (channel,address) DO NOTHING',
          [id, c.business, channel, c.provider, c.address, c.label],
        )
        if (!inserted.rowCount) fail('Account already exists. Refresh your accounts.', 409)
      }
      const saved = { ...c, start: old ? open(old.payload, 'account:' + id).start : start }
      await db.query(
        'INSERT INTO account_keys(account,mail,payload) VALUES($1,$2,$3) ON CONFLICT(account) DO UPDATE SET payload=EXCLUDED.payload',
        [id, mail, seal(saved, 'account:' + id)],
      )
      return { id }
    })
  })
}
