import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import {
  socialNames,
  socialRecipient,
  type SocialMessage,
  type ShadowContent,
  type SocialChannel,
} from '../contracts/shadow.ts'
import { guardText, sanitise, localScope, evidence } from './qualification.ts'
import { draftSchema } from '../contracts/review.ts'

export const metaId = z.string().regex(/^\d{1,32}$/)
const id = metaId
export const metaToken = z
  .string()
  .min(16)
  .max(8192)
  .regex(/^[^\s\p{Cc}\u200b]+$/u)
const token = metaToken
const account = z.strictObject({ account: id, accessToken: token })
export const metaConfig = z
  .strictObject({
    appSecret: token,
    verifyToken: token,
    messenger: account.optional(),
    instagram: z
      .union([
        account.extend({ unified: z.literal(true).optional() }),
        z.strictObject({ account: id, linked: z.literal(true) }),
      ])
      .optional(),
  })
  .refine(
    (c) =>
      (c.messenger || c.instagram) && (!(c.instagram && 'linked' in c.instagram) || c.messenger),
  )
export type MetaConfig = z.infer<typeof metaConfig>
export function equal(a: string, b: string) {
  const left = Buffer.from(a),
    right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}
export function signed(raw: Buffer, secret: string, signature: unknown) {
  return (
    typeof signature === 'string' &&
    equal('sha256=' + createHmac('sha256', secret).update(raw).digest('hex'), signature)
  )
}
const webhook = z.object({
  object: z.enum(['page', 'instagram']),
  entry: z.array(z.object({ id, messaging: z.array(z.unknown()).optional() })),
})
const notification = z.object({
  sender: z.object({ id }),
  recipient: z.object({ id }),
  timestamp: z.number().int().positive(),
  message: z.object({
    mid: z.string().min(1).max(1024),
    text: z.string().optional(),
    is_echo: z.boolean().optional(),
    is_deleted: z.boolean().optional(),
    is_unsupported: z.boolean().optional(),
    attachments: z.array(z.unknown()).optional(),
  }),
})
export const windowMs = 24 * 60 * 60 * 1000
export function events(payload: unknown, config: MetaConfig, now = Date.now()) {
  const data = webhook.parse(payload)
  const channel: SocialChannel = data.object === 'page' ? 'messenger' : 'instagram'
  const account = config[channel]?.account
  const result: {
    mid: string
    social: SocialMessage
    content: ShadowContent
  }[] = []
  for (const entry of data.entry) {
    if (entry.id !== account) continue
    for (const input of entry.messaging ?? []) {
      const e = notification.safeParse(input).data
      if (
        !e ||
        e.recipient.id !== account ||
        e.sender.id === account ||
        e.message.is_echo ||
        e.message.is_deleted
      )
        continue
      const sentAt = e.timestamp < 1e12 ? e.timestamp * 1000 : e.timestamp
      if (sentAt > now + 60000 || sentAt < now - 365 * 86400000) continue
      const social = { channel, account, sender: e.sender.id, sentAt }
      const text = e.message.text?.trim() ?? ''
      result.push(
        incomingSocial(
          e.message.mid,
          social,
          text,
          !!e.message.attachments?.length || !!e.message.is_unsupported,
        ),
      )
    }
  }
  return result
}
export function incomingSocial(
  mid: string,
  social: SocialMessage,
  text: string,
  unsupported: boolean,
): { mid: string; social: SocialMessage; content: ShadowContent } {
  const { channel } = social
  const flags: string[] = []
  if (!text || unsupported)
    flags.push('Open the original conversation to check media or unsupported content.')
  if (text.length > 12000) flags.push('Message truncated')
  const details = sanitise(text.slice(0, 12000)) || 'No readable text'
  const source = {
    name:
      socialNames[channel] +
      ' user · ' +
      socialRecipient(social).slice(channel === 'whatsapp' ? -4 : -6),
    email: '',
    subject: details.slice(0, 95),
    details,
    flags,
  }
  // No email address is inferred from a social profile. Apply the same text checks as mail.
  const check = guardText(text.slice(0, 12000))
  const allowed =
    !check && !flags.length && !!text && !/\b(stop|no reply|do not reply|opt out)\b/i.test(text)
  const scope = allowed ? localScope(evidence({ ...source, subject: '' }), null) : null
  const draft = allowed
    ? scope?.draft ||
      'Thanks for getting in touch with Example Studio. How can we help with your project?'
    : ''
  return {
    mid,
    social,
    content: {
      social,
      source,
      brief: scope?.draft
        ? scope.brief
        : allowed
          ? 'Review this conversation and tailor your response.'
          : 'Review the original conversation in ' + socialNames[channel] + '.',
      route: allowed ? 'social' : 'manual',
      draft,
    },
  }
}
export function buildSocial(enquiry: string, social: SocialMessage, body: string) {
  const message = {
    from: socialNames[social.channel] + ' · ' + social.account,
    to: socialNames[social.channel] + ' user · ' + socialRecipient(social),
    subject: socialNames[social.channel],
    text: draftSchema.shape.body.max(1000).parse(body),
  }
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        'meta.v1',
        enquiry,
        social.channel,
        social.account,
        social.sender,
        social.sentAt,
        ...(social.whatsapp ? [social.whatsapp.business, social.whatsapp.messageId] : []),
        message,
      ]),
    )
    .digest('hex')
  return { message, digest }
}
export function metaAccepted(response: unknown) {
  return z.object({ message_id: z.string().trim().min(1) }).safeParse(response).success
}

export function metaRequest(c: MetaConfig, s: SocialMessage, text: string) {
  if (s.channel === 'whatsapp') throw Error('Use the WhatsApp Cloud API')
  const route = c[s.channel]
  if (!route || route.account !== s.account) throw Error('Account unavailable')
  const auth = 'linked' in route ? c.messenger : route
  if (!auth) throw Error('Account unavailable')
  const domain =
    s.channel === 'instagram' && !('linked' in route) && !('unified' in route && route.unified)
      ? 'graph.instagram.com'
      : 'graph.facebook.com'
  return {
    url: 'https://' + domain + '/v27.0/' + auth.account + '/messages',
    options: {
      method: 'POST',
      redirect: 'error' as const,
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + auth.accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: s.sender },
        ...(s.channel === 'messenger' ? { messaging_type: 'RESPONSE' } : {}),
        message: { text },
      }),
    },
  }
}
