import { wakeups } from '../../packages/workflows/social.ts'
import { extraAccounts } from '../../packages/database/accounts.ts'
import type { Saved } from '../../packages/database/accounts.ts'
import Fastify from 'fastify'
import rateLimit from '@fastify/rate-limit'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { role, pool, transaction, log } from '../../packages/database/runtime.ts'
import {
  lockFilters,
  routeMessage,
  saveIncoming,
  identitiesFor,
  cleanFilters,
  socialFilterHold,
} from '../../packages/database/inbox-filter.ts'
import { open, fingerprint } from '../../packages/database/shadow.ts'
import {
  equal,
  events,
  incomingSocial,
  signed,
  buildSocial,
  metaAccepted,
  metaRequest,
  windowMs,
  type MetaConfig,
} from '../../packages/workflows/meta.ts'
import { socials, type SocialMessage } from '../../packages/contracts/shadow.ts'
import { deadline } from '../../packages/workflows/deadline.ts'
import { z } from 'zod'

import { readSettings } from '../../packages/workflows/connection-env.ts'
import {
  toWhatsApp,
  whatsAppAccepted,
  whatsAppInputs,
  whatsAppRequest,
  type WhatsAppConfig,
} from '../../packages/workflows/whatsapp.ts'

function socialConfig(c: Saved, base: MetaConfig | null, wa: WhatsAppConfig | null) {
  const account = c.address,
    accessToken = c.token
  const config: MetaConfig | null = base
    ? {
        appSecret: base.appSecret,
        verifyToken: base.verifyToken,
        ...(c.provider === 'messenger'
          ? { messenger: { account, accessToken } }
          : {
              instagram: { account, accessToken, ...(c.unified ? { unified: true as const } : {}) },
            }),
      }
    : null
  const whatsapp =
    wa && c.waba ? { appSecret: wa.appSecret, business: c.waba, account, accessToken } : null
  return { config, whatsapp }
}
function loadWhatsApp() {
  try {
    const config = toWhatsApp(readSettings('/whatsapp'))
    const expired =
      !!config &&
      existsSync('/whatsapp/expired.sha256') &&
      createHash('sha256').update(config.accessToken).digest('hex') ===
        readFileSync('/whatsapp/expired.sha256', 'utf8').trim()
    return { config, invalid: false, expired }
  } catch {
    return { config: null, invalid: true }
  }
}
type Transport = (request: ReturnType<typeof metaRequest>) => Promise<Response>
async function dispatch(
  config: MetaConfig | null,
  wa: WhatsAppConfig | null,
  transport: Transport,
) {
  await pool.query(
    "UPDATE meta_reply SET state='unknown',finished=now() WHERE state='sending' AND started<now()-interval '2 minutes'",
  )
  await pool.query(
    "UPDATE meta_reply SET state='expired',finished=now() WHERE state='approved' AND approved<=now()-interval '5 minutes'",
  )
  if (!config && !wa) return
  const {
    rows: [row],
  } = await pool.query(`UPDATE meta_reply SET state='sending',started=now()
 WHERE id=(SELECT id FROM meta_reply WHERE state='approved' AND approved>now()-interval '5 minutes'
 ORDER BY approved FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`)
  if (!row) return
  let state = 'expired'
  let rejectionCode: number | null = null
  try {
    const { social, body }: { social: SocialMessage; body: string } = open(
      row.payload,
      'social:' + row.id,
    )
    const { digest, message } = buildSocial(row.enquiry, social, body)
    const active = await pool.query(
      `SELECT account FROM shadow_enquiries e WHERE e.id=$1 AND NOT archived
 AND e.id=(SELECT id FROM shadow_enquiries WHERE account=e.account AND conversation=e.conversation ORDER BY received DESC,captured DESC,id DESC LIMIT 1)`,
      [row.enquiry],
    )
    const account = active.rows[0]?.account
    if (account && account !== social.channel) {
      const [c] = await extraAccounts(false, account)
      if (!c || c.provider !== social.channel || c.address !== social.account)
        throw Error('Account unavailable')
      const route = socialConfig(c, config, wa)
      config = route.config
      wa = route.whatsapp
    }
    if (
      active.rowCount &&
      !(await socialFilterHold(pool, social, row.enquiry, account)) &&
      digest === row.digest &&
      social.sentAt + windowMs > Date.now() &&
      row.approved.getTime() + 300000 > Date.now()
    ) {
      const request =
        social.channel === 'whatsapp'
          ? whatsAppRequest(wa, social, message.text)
          : config && metaRequest(config, social, message.text)
      if (!request) throw Error('Account unavailable')
      // Claim before crossing the network. Never retry an ambiguous delivery.
      state = 'unknown'
      const response = await transport(request)
      if (response.ok) {
        const json: unknown = await response.json()
        if (social.channel === 'whatsapp' ? whatsAppAccepted(json) : metaAccepted(json))
          state = 'accepted'
      } else if (response.status >= 400 && response.status < 500) {
        state = 'rejected'
        const result = z
          .object({ error: z.object({ code: z.int().positive().max(2147483647) }) })
          .safeParse(await response.json().catch(() => null))
        rejectionCode = result.data?.error.code ?? null
      }
      if (response.status === 401 || response.status === 403)
        if (account !== social.channel)
          await pool.query("UPDATE desk_accounts SET status='permissions' WHERE id=$1", [account])
        else
          await pool.query("UPDATE meta_watch SET issue='permissions' WHERE channel=$1", [
            social.channel,
          ])
    }
  } catch {
    log.warn({ state }, 'meta.dispatch_held')
  }
  await pool.query(
    "UPDATE meta_reply SET state=$2,finished=now(),rejection_code=$3 WHERE id=$1 AND state='sending'",
    [row.id, state, rejectionCode],
  )
}
export async function start(
  config: MetaConfig | null,
  transport: Transport,
  invalid = false,
  verifyToken = config?.verifyToken,
  reload?: () => { config: MetaConfig | null; invalid: boolean },
) {
  if (role !== 'meta') throw Error('Expected isolated Meta role')
  const app = Fastify({ bodyLimit: 1024 * 1024, logger: false })
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' })
  app.removeContentTypeParser('application/json')
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) =>
    done(null, body),
  )
  app.setErrorHandler((e, req, res) => {
    const code = (e as { statusCode?: number }).statusCode ?? 500
    if (code >= 500) log.warn('meta.unavailable')
    return res.code(code).send({ error: 'Request failed' })
  })
  let whatsapp = loadWhatsApp()
  for (const wa of [false, true]) {
    const path = wa ? '/webhooks/whatsapp' : '/webhooks/meta'
    app.get(path, async (req, res) => {
      const q = z
        .object({
          'hub.mode': z.literal('subscribe'),
          'hub.verify_token': z.string(),
          'hub.challenge': z.string().min(1).max(256),
        })
        .safeParse(req.query).data
      if (!q || !verifyToken || !equal(verifyToken, q['hub.verify_token']))
        return res.code(403).send()
      await pool.query("UPDATE meta_watch SET verified=now() WHERE (channel='whatsapp')=$1", [wa])
      return res.type('text/plain').send(q['hub.challenge'])
    })
    app.post(path, async (req, res) => {
      const current = whatsapp.config
      const secret = wa ? current?.appSecret : config?.appSecret
      if (
        !secret ||
        !Buffer.isBuffer(req.body) ||
        !signed(req.body, secret, req.headers['x-hub-signature-256'])
      )
        return res.code(403).send()
      const extra = await extraAccounts(false)
      const batch: ((
        ReturnType<typeof events>[number] | ReturnType<typeof whatsAppInputs>[number]
      ) & { account: string })[] = []
      try {
        const body = JSON.parse(req.body.toString('utf8'))
        if (!wa)
          for (const hint of wakeups(body))
            await pool.query(
              'INSERT INTO social_wake(network,account) VALUES($1,$2) ON CONFLICT(network,account) DO UPDATE SET requested=now()',
              [hint.network, hint.account],
            )
        for (const item of wa ? whatsAppInputs(body, current!) : events(body, config!))
          batch.push({ ...item, account: item.social.channel })
        for (const c of extra) {
          if (
            wa !== (c.provider === 'whatsapp') ||
            c.address ===
              (wa
                ? current?.account
                : c.provider === 'messenger'
                  ? config?.messenger?.account
                  : config?.instagram?.account)
          )
            continue
          const route = socialConfig(c, config, current)
          for (const item of wa
            ? whatsAppInputs(body, route.whatsapp!)
            : events(body, route.config!))
            batch.push({ ...item, account: c.id })
        }
      } catch {
        return res.code(400).send()
      }
      if (batch.length)
        await transaction(async (db) => {
          await lockFilters(db)
          for (const item of batch) {
            const { mid, social } = item
            const id = randomUUID()
            const route = [social.channel, social.account]
            if (social.whatsapp) route.push(social.whatsapp.business)
            const key = fingerprint(JSON.stringify(['meta', ...route, mid]))
            const thread = fingerprint(JSON.stringify(['conversation', ...route, social.sender]))
            const received = new Date(social.sentAt)
            const due = new Date(
              Math.min(deadline(received).due.getTime(), social.sentAt + windowMs),
            )
            const text = 'text' in item ? item.text : item.content.source.details
            const plan = await routeMessage(
              db,
              social.channel,
              identitiesFor(social, item.account),
              text,
              key,
              false,
              item.account,
            )
            if (!plan) continue
            const content =
              'text' in item
                ? incomingSocial(mid, social, text, item.unsupported).content
                : item.content
            if (item.account !== social.channel) content.draft = ''
            await saveIncoming(db, plan, {
              account: item.account,
              id,
              key,
              thread,
              received,
              due,
              content,
              folder: social.channel,
              validity: key,
              uid: 0,
            })
            if (item.account !== social.channel) {
              await db.query(
                "UPDATE desk_accounts SET checked=now(),status='received' WHERE id=$1",
                [item.account],
              )
              continue
            }
            await db.query('UPDATE meta_watch SET received=now() WHERE channel=$1', [
              social.channel,
            ])
          }
        })
      return res.type('text/plain').send('EVENT_RECEIVED')
    })
  }
  async function updateAccounts(
    config: MetaConfig | null,
    invalid: boolean,
    wa: ReturnType<typeof loadWhatsApp>,
  ) {
    for (const channel of socials) {
      const account = channel === 'whatsapp' ? wa.config?.account : config?.[channel]?.account
      await pool.query(
        `INSERT INTO meta_watch(channel,account_hash,issue) VALUES($1,$2,$3)
 ON CONFLICT(channel) DO UPDATE SET account_hash=$2,issue=$3,checked=now(),
 received=CASE WHEN meta_watch.account_hash=$2 THEN meta_watch.received END,
 verified=CASE WHEN meta_watch.account_hash=$2 OR meta_watch.account_hash IS NULL THEN meta_watch.verified END`,
        [
          channel,
          account
            ? fingerprint(
                channel + ':' + account + (channel === 'whatsapp' ? ':' + wa.config!.business : ''),
              )
            : null,
          channel === 'whatsapp' && wa.expired
            ? 'token_expired'
            : (channel === 'whatsapp' ? wa.invalid : invalid)
              ? 'configuration'
              : null,
        ],
      )
    }
  }
  await updateAccounts(config, invalid, whatsapp)
  await app.listen({ port: 3001, host: '0.0.0.0' })
  let nextCleanup = 0
  for (;;) {
    try {
      const next = reload?.() ?? { config, invalid }
      const nextWA = loadWhatsApp()
      if (
        next.invalid !== invalid ||
        JSON.stringify(next.config) !== JSON.stringify(config) ||
        JSON.stringify(whatsapp) !== JSON.stringify(nextWA)
      ) {
        await updateAccounts(next.config, next.invalid, nextWA)
        config = next.config
        invalid = next.invalid
        whatsapp = nextWA
      }
      if (Date.now() >= nextCleanup) {
        await cleanFilters(pool)
        nextCleanup = Date.now() + 60000
      }
      await dispatch(config, whatsapp.expired ? null : whatsapp.config, transport)
      await pool.query('UPDATE meta_watch SET checked=now()')
      writeFileSync('/tmp/alive', '')
    } catch {
      log.warn('meta.storage_unavailable')
    }
    await wait(2000)
  }
}
