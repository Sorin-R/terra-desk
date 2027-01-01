import { z } from 'zod'
import { type Item, visible } from '../contracts/today.ts'

export const intentSchema = z.strictObject({
  intent: z.enum(['today', 'quotes', 'overdue', 'note', 'remind', 'help']),
})
export type Intent = z.infer<typeof intentSchema>['intent']
export function command(text: string): Intent {
  const s = text.toLowerCase().trim()
  if (/^\/?(?:note|make a note|take a note|record a note)\b/.test(s)) return 'note'
  if (/^\/?(?:remind|reminder|schedule|call|follow[ -]?up)\b/.test(s)) return 'remind'
  if (/\b(?:quotes?|estimates?|proposals?)\b/.test(s)) return 'quotes'
  if (/\b(?:overdue|unpaid|outstanding invoices?)\b/.test(s)) return 'overdue'
  if (/\b(?:today|workload|priorities|tasks?)\b/.test(s)) return 'today'
  return 'help'
}
export function answer(intent: Intent, items: Item[], now: number) {
  const daily = items.filter((i) => visible(i, now) && i.mode !== 'sandbox')
  if (intent === 'quotes')
    return (
      'Quotes due for follow-up by the end of today · ' +
      daily.filter((i) => i.kind === 'Quote').length
    )
  if (intent === 'overdue')
    return (
      'Overdue live invoices in Desk · ' +
      items.filter((i) => i.kind === 'Invoice' && i.mode === 'live').length +
      '. Includes holds. Check Stripe before following up.'
    )
  if (intent === 'today')
    return (
      'Due by the end of today · ' +
      daily.length +
      (daily.length === 1 ? ' action, including ' : ' actions, including ') +
      daily.filter((i) => i.kind === 'Reply').length +
      (daily.filter((i) => i.kind === 'Reply').length === 1
        ? ' unanswered enquiry.'
        : ' unanswered enquiries.')
    )
  return 'Try /today, /quotes, /overdue, /note or /remind. Review and confirm suggestions in Desk.'
}
const numeric = z.int().positive()
export const messageSchema = z
  .object({
    date: numeric,
    chat: z.object({ type: z.literal('private'), id: numeric }),
    from: z.object({ id: numeric, is_bot: z.literal(false) }),
    text: z.string().trim().min(1).max(1500).optional(),
    voice: z
      .object({
        file_id: z.string().min(1).max(512),
        duration: z.int().nonnegative(),
        file_size: numeric.optional(),
      })
      .optional(),
    forward_origin: z.never().optional(),
    sender_chat: z.never().optional(),
    via_bot: z.never().optional(),
    business_connection_id: z.never().optional(),
  })
  .refine((m) => m.from.id === m.chat.id && Boolean(m.text) !== Boolean(m.voice))
export type Voice = NonNullable<z.infer<typeof messageSchema>['voice']>
const maxBytes = 2_000_000
export async function telegram(
  token: string,
  method: 'getMe' | 'getWebhookInfo' | 'getUpdates' | 'sendMessage' | 'getFile',
  args: object = {},
): Promise<unknown> {
  const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    redirect: 'error',
    signal: AbortSignal.timeout(method === 'getUpdates' ? 30000 : 10000),
  })
  if (!response.ok) throw Error('Telegram unavailable')
  return z.object({ ok: z.literal(true), result: z.unknown() }).parse(await response.json()).result
}
export async function transcribe(token: string, voice: Voice, key: string) {
  if (voice.duration > 60 || (voice.file_size ?? 0) > maxBytes) throw Error('Voice too long')
  const file = z
    .object({
      file_path: z.string().regex(/^(?:voice|audio)\/[\w-]+\.(?:oga|ogg)$/),
      file_size: numeric.max(maxBytes).optional(),
    })
    .parse(await telegram(token, 'getFile', { file_id: voice.file_id }))
  const response = await fetch('https://api.telegram.org/file/bot' + token + '/' + file.file_path, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok || !response.body) throw Error('No audio')
  const reader = response.body.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      throw Error('Audio too large')
    }
    parts.push(new Uint8Array(value))
  }
  const audio = new Blob(parts, { type: 'audio/ogg' })
  if ((await audio.slice(0, 4).text()) !== 'OggS') throw Error('Expected Ogg audio')
  return speechToText(audio, 'message.ogg', key)
}

export async function speechToText(
  audio: Blob,
  filename: 'message.ogg' | 'visit.wav',
  key: string,
  language?: 'en' | 'fr' | 'ro',
) {
  const body = new FormData()
  body.set('model', 'whisper-1')
  body.set('file', audio, filename)
  if (language) body.set('language', language)
  const result = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + key },
    body,
    signal: AbortSignal.timeout(35000),
  })
  if (!result.ok) throw Error('Voice unavailable')
  const { text } = z.object({ text: z.string().trim().min(1).max(1500) }).parse(await result.json())
  // Audio has no comparable token usage. Keep the full reservation.
  return { text, cost: null }
}
