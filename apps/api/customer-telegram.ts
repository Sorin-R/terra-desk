import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { pool, transaction, log } from '../../packages/database/runtime.ts'
import { open, seal } from '../../packages/database/shadow.ts'
import { telegram } from '../../packages/workflows/private-assistant.ts'
import { customerMessage, readAttachment } from '../../packages/workflows/customer-telegram.ts'
import { deny, logAction } from './audit.ts'
import {
  intake,
  botThread,
  findCase,
  saveCase,
  type Route,
  type Attachment,
} from './support-store.ts'
type Bot = { business: string; id: string; token: Buffer; cursor_id: string }
const key = (b: string, id: string) => 'customer-bot:' + b + ':' + id
export async function register(b: string, token: string) {
  const me = await (async () => {
    try {
      const data = z
        .object({
          id: z.int().positive(),
          username: z.string().regex(/^[\w]{4,64}$/),
          is_bot: z.literal(true),
        })
        .parse(await telegram(token, 'getMe'))
      const hook = z.object({ url: z.string() }).parse(await telegram(token, 'getWebhookInfo'))
      if (!hook.url) return data
    } catch {
      deny('Unable to verify the dedicated customer bot.', 502)
    }
    return deny('This bot already has a webhook. Use a separate customer bot.', 409)
  })()
  return transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:telegram'),hashtext($1))", [
      String(me.id),
    ])
    if ((await db.query('SELECT 1 FROM private_bots WHERE bot_id=$1', [String(me.id)])).rowCount)
      deny('Use a different bot from the private assistant.', 409)
    const id = randomUUID()
    if (
      !(
        await db.query(
          'INSERT INTO customer_bots(business,id,bot_id,name,token) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
          [b, id, String(me.id), me.username, seal(token, key(b, id))],
        )
      ).rowCount
    )
      deny('Disconnect the old customer bot or choose another bot.', 409)
    await logAction(db, b, 'owner', 'Connected customer Telegram', me.username)
    return { ok: true }
  })
}
async function authorised(db: PoolClient, b: string, route: Route) {
  const r = (
    await db.query('SELECT token FROM customer_bots WHERE id=$1 AND business=$2 FOR SHARE', [
      route.bot,
      b,
    ])
  ).rows[0]
  if (!r) deny('This Telegram connection is no longer active.', 409)
  return open(r.token, key(b, route.bot)) as string
}
export async function download(b: string, id: string, message: string, actor: string) {
  return transaction(async (db) => {
    const data = await findCase(db, b, id),
      file: Attachment | undefined = data.files[message]
    if ((actor !== 'owner' && data.ticket.assigned !== actor) || !file || !data.route) deny()
    const token = await authorised(db, b, data.route)
    const bytes = await readAttachment(token, file).catch(() =>
      deny('This attachment is unavailable or failed file checks.', 422),
    )
    return { file: { bytes, name: file.name, type: file.type } }
  })
}
// The approved message is committed first. Retries with the original revision
// never call the provider again, even if acknowledgement is lost.
export async function sendCustomer(b: string, id: string, message: string) {
  return transaction(async (db) => {
    const c = await findCase(db, b, id)
    const e = c.ticket.events.find((v) => v.id === message)
    if (
      !c.route ||
      !e ||
      e.delivery !== 'Unconfirmed' ||
      e.type !== 'Reply' ||
      c.ticket.events.at(-1) !== e
    )
      deny('Review the latest conversation.', 409)
    const token = await authorised(db, b, c.route)
    try {
      const sent = z
        .object({ message_id: z.int().positive() })
        .parse(
          await telegram(token, 'sendMessage', {
            chat_id: c.route.chat,
            text: e.text,
            protect_content: true,
            link_preview_options: { is_disabled: true },
          }),
        )
      e.delivery = 'Sent'
      await db.query(
        'INSERT INTO support_receipts(business,origin,event,ticket) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [b, botThread(c.route), String(sent.message_id), id],
      )
      await saveCase(db, b, c)
    } catch {
      deny('Delivery unconfirmed. Check Telegram before approving another message.', 502)
    }
  })
}
const updates = z.array(
  z.object({ update_id: z.int().nonnegative(), message: z.unknown().optional() }),
)
export async function pollCustomers(id: string) {
  const r = (
    await pool.query<Bot>(
      "UPDATE customer_bots SET lease=now()+interval '90 seconds' WHERE id=$1 AND (lease IS NULL OR lease<now()) RETURNING *",
      [id],
    )
  ).rows[0]
  if (!r) return
  let issue = false
  try {
    const token = open(r.token, key(r.business, r.id))
    const items = updates.parse(
      await telegram(token, 'getUpdates', {
        offset: Number(r.cursor_id),
        timeout: 20,
        limit: 20,
        allowed_updates: ['message'],
      }),
    )
    for (const v of items)
      await transaction(async (db) => {
        const advanced = await db.query(
          'UPDATE customer_bots SET cursor_id=$2 WHERE id=$1 AND cursor_id<$2',
          [id, v.update_id + 1],
        )
        if (!advanced.rowCount) return
        const parsed = customerMessage(v.message)
        if (!parsed) return
        const route = { bot: r.id, chat: parsed.chat }
        await intake(db, { ...parsed, business: r.business, route, thread: botThread(route) })
      })
  } catch {
    issue = true
  } finally {
    await pool.query(
      "UPDATE customer_bots SET issue=$2,lease=CASE WHEN $2 THEN now()+interval '30 seconds' END WHERE id=$1",
      [id, issue],
    )
  }
}
export function customerPolling(app: FastifyInstance) {
  const timer = setInterval(async () => {
    try {
      const rows = await pool.query(
        'SELECT id FROM customer_bots WHERE lease IS NULL OR lease<now() LIMIT 20',
      )
      for (const row of rows.rows)
        void pollCustomers(row.id).catch(() => log.warn('support.poll_failed'))
    } catch {
      log.warn('support.list_failed')
    }
  }, 3000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
  })
}
