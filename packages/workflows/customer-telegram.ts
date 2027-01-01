import { z } from 'zod'
import { telegram } from './private-assistant.ts'
import { checkFile } from './evidence.ts'
const media = z.object({
  file_id: z.string().min(1).max(512),
  file_size: z.int().positive().optional(),
})
const message = z.object({
  message_id: z.int().positive(),
  date: z.int().positive(),
  chat: z.object({ type: z.literal('private'), id: z.int().positive() }),
  from: z.object({
    id: z.int().positive(),
    is_bot: z.literal(false),
    first_name: z.string().max(256).optional(),
  }),
  text: z.string().max(4096).optional(),
  caption: z.string().max(1024).optional(),
  photo: z.array(media).max(24).optional(),
  document: media.extend({ mime_type: z.string().optional() }).optional(),
  reply_to_message: z.object({ message_id: z.int().positive() }).optional(),
  sender_chat: z.never().optional(),
  via_bot: z.never().optional(),
  business_connection_id: z.never().optional(),
})
export function customerMessage(input: unknown, now = Date.now()) {
  const m = message.safeParse(input).data
  if (
    !m ||
    m.chat.id !== m.from.id ||
    m.date * 1000 > now + 60000 ||
    now - m.date * 1000 > 86400000
  )
    return null
  const photo = m.photo?.filter((f) => (f.file_size ?? Infinity) <= 1000000).at(-1)
  const doc = m.document
  const mime = photo ? 'image/jpeg' : doc?.mime_type
  const item = photo ?? doc
  const text = (m.text || m.caption || '').trim()
  const kind =
    mime === 'image/jpeg'
      ? 'jpg'
      : mime === 'image/png'
        ? 'png'
        : mime === 'text/plain'
          ? 'txt'
          : ''
  const attachment =
    item && kind && mime && (item.file_size ?? Infinity) <= (kind === 'txt' ? 65536 : 1000000)
      ? { file: item.file_id, name: 'telegram-' + m.message_id + '.' + kind, type: mime }
      : undefined
  const content =
    text || (attachment ? 'Customer attachment' : 'Unsupported message. Ask the customer for text.')
  const title =
    content
      .replace(/^\/new\s*/i, '')
      .replace(/\p{Cc}/gu, ' ')
      .slice(0, 100) || 'Support request'
  return {
    chat: String(m.chat.id),
    customer: (m.from.first_name || 'Telegram customer').replace(/\p{Cc}/gu, ' ').slice(0, 72),
    text: content,
    title,
    receipt: String(m.message_id),
    ...(attachment ? { attachment } : {}),
    ...(m.reply_to_message ? { replyTo: String(m.reply_to_message.message_id) } : {}),
  }
}
export async function readAttachment(
  token: string,
  file: { file: string; name: string; type: string },
) {
  const info = z
    .object({
      file_path: z.string().regex(/^(?:photos|documents)\/[\w-]+\.(?:jpg|jpeg|png|txt)$/i),
      file_size: z.int().positive().max(1000000),
    })
    .parse(await telegram(token, 'getFile', { file_id: file.file }))
  const result = await fetch('https://api.telegram.org/file/bot' + token + '/' + info.file_path, {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!result.ok || !result.body) throw Error()
  const reader = result.body.getReader(),
    parts: Uint8Array[] = []
  let bytes = 0
  while (true) {
    const part = await reader.read()
    if (part.done) break
    bytes += part.value.length
    if (bytes > info.file_size) {
      await reader.cancel()
      throw Error()
    }
    parts.push(part.value)
  }
  const data = Buffer.concat(parts)
  if (data.length !== info.file_size) throw Error()
  if (file.type === 'image/jpeg') {
    if (
      data.length < 16 ||
      data.readUIntBE(0, 3) !== 0xffd8ff ||
      data.readUInt16BE(data.length - 2) !== 0xffd9
    )
      throw Error()
    return data.toString('base64')
  }
  return checkFile(file.name, file.type, data.toString('base64'))
}
