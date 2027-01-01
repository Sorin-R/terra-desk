import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { pool, transaction, log } from '../../packages/database/runtime.ts'
import { fingerprint, open, seal } from '../../packages/database/shadow.ts'
import { type DailyCommand, proposedTime, suggest } from '../../packages/contracts/today.ts'
import {
  command,
  answer,
  intentSchema,
  messageSchema,
  telegram,
  transcribe,
} from '../../packages/workflows/private-assistant.ts'
import { structured } from '../../packages/workflows/agent.ts'
import { priorities } from './priorities.ts'
import { browserHost } from './browser-login.ts'
import { deny, logAction } from './team.ts'
import { current, apiKey } from './agent.ts'
import { runTool } from './agent-policy.ts'

export async function connectBot(business: string, token: string) {
  const me = await (async () => {
    try {
      const me = z
        .object({
          id: z.int().positive(),
          is_bot: z.literal(true),
          username: z.string().regex(/^[a-zA-Z0-9_]{4,64}$/),
        })
        .parse(await telegram(token, 'getMe'))
      const hook = z.object({ url: z.string() }).parse(await telegram(token, 'getWebhookInfo'))
      if (!hook.url) return me
    } catch {
      deny('Unable to verify the bot. Check your token and connection.', 502)
    }
    return deny('This bot already has a webhook. Use a separate private bot.', 409)
  })()
  const id = randomUUID(),
    code = randomBytes(24).toString('base64url')
  return transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:telegram'),hashtext($1))", [
      String(me.id),
    ])
    if ((await db.query('SELECT 1 FROM customer_bots WHERE bot_id=$1', [String(me.id)])).rowCount)
      deny('Use a dedicated private assistant bot.', 409)
    const saved = await db.query(
      `INSERT INTO private_bots(business,id,bot_id,name,token,invitation,expires)
 VALUES($1,$2,$3,$4,$5,$6,now()+interval '10 minutes') ON CONFLICT DO NOTHING`,
      [
        business,
        id,
        String(me.id),
        me.username,
        seal(token, 'bot:' + business + ':' + id),
        fingerprint(code),
      ],
    )
    if (!saved.rowCount)
      deny('This business or bot is already connected. Revoke the previous connection first.', 409)
    await logAction(db, business, 'owner', 'Started private bot pairing', me.username)
    return { link: 'https://t.me/' + me.username + '?start=' + code }
  })
}
export async function manageBot(
  db: PoolClient,
  business: string,
  action: Extract<DailyCommand, { op: 'pair' | 'revoke' }>,
) {
  const result =
    action.op === 'revoke'
      ? await db.query('DELETE FROM private_bots WHERE business=$1 RETURNING name', [business])
      : await db.query(
          'UPDATE private_bots SET paired=true,invitation=NULL WHERE business=$1 AND chat=$2 AND invitation=$3 AND expires>now() AND NOT paired RETURNING name',
          [business, action.chat, fingerprint(action.pin)],
        )
  if (!result.rowCount) deny('Pairing failed. Check the code and expiry, then refresh.', 409)
  await logAction(
    db,
    business,
    'owner',
    action.op === 'revoke' ? 'Revoked private bot' : 'Approved private bot',
    result.rows[0].name,
  )
  return {}
}
type Bot = { business: string; id: string; token: Buffer; cursor_id: string }
const updates = z.array(
  z.object({ update_id: z.int().nonnegative(), message: z.unknown().optional() }),
)
async function respond(token: string, chat: string, text: string) {
  await telegram(token, 'sendMessage', {
    chat_id: chat,
    text,
    protect_content: true,
    link_preview_options: { is_disabled: true },
  })
}
async function handle(bot: Bot, token: string, update: z.infer<typeof updates>[number]) {
  const { business, id } = bot
  const msg = messageSchema.safeParse(update.message).data
  if (!msg || Math.abs(Date.now() - msg.date * 1000) > 600000) return
  const chat = String(msg.chat.id)
  const code = msg.text?.match(/^\/start ([\w-]{32})$/)?.[1]
  if (code) {
    const pin = String(randomInt(10000000, 100000000))
    const changed = await pool.query(
      'UPDATE private_bots SET chat=$2,invitation=$3 WHERE id=$1 AND invitation=$4 AND chat IS NULL AND NOT paired AND expires>now()',
      [id, chat, fingerprint(pin), fingerprint(code)],
    )
    if (changed.rowCount)
      await respond(
        token,
        chat,
        'Enter this code in Today in Terra Desk to confirm pairing. Never share it. ' + pin,
      )
    return
  }
  const valid = async () =>
    !!(
      await pool.query(
        'SELECT 1 FROM private_bots WHERE id=$1 AND business=$2 AND paired AND chat=$3',
        [id, business, chat],
      )
    ).rowCount
  if (!(await valid())) return
  const source = 'Telegram update ' + update.update_id
  const link = 'https://' + browserHost + '/#today/' + business
  async function send(text: string) {
    if (await valid()) await respond(token, chat, text + '\n' + link)
  }
  const key = async (tool: 'telegram' | 'transcribe') => {
    const policy = await pool.query(
      'SELECT 1 FROM agent_policy WHERE business=$1 AND $2=ANY(tools)',
      [business, tool],
    )
    if (!policy.rowCount || !(await current(pool, false, business)).config.consent) return ''
    return apiKey(business)
  }
  let text = msg.text ?? ''
  if (msg.voice) {
    const voice = msg.voice
    try {
      const k = await key('transcribe')
      if (!k || voice.duration > 60 || (voice.file_size ?? 0) > 2000000 || !(await valid()))
        throw Error()
      text = (await runTool(business, 'transcribe', source, () => transcribe(token, voice, k))).text
    } catch {
      return send(
        'Voice unavailable. Try a short text message such as /today or /remind Robin tomorrow at 10.',
      )
    }
  }
  let intent = command(text)
  if (intent === 'help' && !text.startsWith('/')) {
    try {
      const k = await key('telegram')
      if (k && (await valid()))
        intent = (
          await runTool(business, 'telegram', source, () =>
            structured(
              k,
              'desk_intent',
              intentSchema,
              'Select only the intent of this owner request. today is a workload summary, quotes are waiting quotes, overdue is an invoice count. note and remind only propose an internal record. For anything else including sending messages, changing permissions or making payments choose help.',
              { request: text },
            ),
          )
        ).data.intent
    } catch {
      intent = 'help'
    }
  }
  const reply = await transaction(async (db) => {
    const active = await db.query(
      'SELECT 1 FROM private_bots WHERE id=$1 AND business=$2 AND paired AND chat=$3 FOR SHARE',
      [id, business, chat],
    )
    if (!active.rowCount) return ''
    const data = await priorities(db, business, 'owner', 'owner', true)
    if (intent !== 'note' && intent !== 'remind') return answer(intent, data.items, data.now)
    const request = randomUUID()
    const draft = {
      kind: intent === 'note' ? 'Note' : 'Follow-up',
      text,
      due: proposedTime(text, msg.date * 1000),
    }
    await db.query(
      'INSERT INTO daily_proposals(business,id,bot,delivery,payload) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      [
        business,
        request,
        id,
        update.update_id,
        seal(draft, 'proposal:' + business + ':' + request),
      ],
    )
    return (
      (suggest(text, data.people).length > 1
        ? 'Which customer did you mean? Choose in Desk. '
        : '') + 'Review the customer, UK time and wording in Desk. Nothing has been added yet.'
    )
  })
  if (reply) await send(reply)
}

// A short lease allows a second API process to take over after a crash.
// Claim each update before any paid call. Never replay an acknowledged action.
export async function pollBot(id: string) {
  const bot = (
    await pool.query<Bot>(
      `UPDATE private_bots SET lease=now()+interval '3 minutes'
 WHERE id=$1 AND (paired OR expires>now()) AND (lease IS NULL OR lease<now()) RETURNING *`,
      [id],
    )
  ).rows[0]
  if (!bot) return
  let issue = false
  try {
    const token: string = open(bot.token, 'bot:' + bot.business + ':' + id)
    const batch = updates.parse(
      await telegram(token, 'getUpdates', {
        allowed_updates: ['message'],
        offset: Number(bot.cursor_id),
        timeout: 20,
        limit: 10,
      }),
    )
    for (const update of batch) {
      const next = await pool.query(
        "UPDATE private_bots SET cursor_id=$2,lease=now()+interval '3 minutes' WHERE id=$1 AND cursor_id<$2",
        [id, update.update_id + 1],
      )
      if (!next.rowCount) continue
      try {
        await handle(bot, token, update)
      } catch {
        issue = true
      }
    }
  } catch {
    issue = true
  } finally {
    await pool.query(
      "UPDATE private_bots SET issue=$2,lease=CASE WHEN $2 THEN now()+interval '30 seconds' END WHERE id=$1",
      [id, issue],
    )
  }
}
export function startPolling(app: FastifyInstance) {
  let listing = false
  const timer = setInterval(async () => {
    if (listing) return
    listing = true
    try {
      await pool.query('DELETE FROM daily_proposals WHERE expires<=now()')
      const available = await pool.query(
        'SELECT id FROM private_bots WHERE (paired OR expires>now()) AND (lease IS NULL OR lease<now()) LIMIT 20',
      )
      for (const r of available.rows)
        void pollBot(r.id).catch(() => log.warn('telegram.poll_failed'))
    } catch {
      log.warn('telegram.list_failed')
    } finally {
      listing = false
    }
  }, 3000)
  timer.unref()
  app.addHook('onClose', async () => {
    clearInterval(timer)
  })
}
