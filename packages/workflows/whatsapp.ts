import { z } from 'zod'
import { socialRecipient, type SocialMessage } from '../contracts/shadow.ts'
import { incomingSocial, metaId, metaToken } from './meta.ts'
import type { Values } from './connection-env.ts'

const settings = z.object({
  business: metaId,
  account: metaId,
  appSecret: z.string().regex(/^[a-f0-9]{32}$/i),
  accessToken: metaToken,
})
export type WhatsAppConfig = z.infer<typeof settings>

export function toWhatsApp(v: Values): WhatsAppConfig | null {
  // Credentials stored before Phase 1F have no WABA ID. Leave them inactive.
  if (!v.WHATSAPP_BUSINESS_ID) return null
  return settings.parse({
    business: v.WHATSAPP_BUSINESS_ID,
    account: v.WHATSAPP_PHONE_ID,
    appSecret: v.WHATSAPP_APP_SECRET,
    accessToken: v.WHATSAPP_TOKEN,
  })
}

const webhook = z.object({
  object: z.literal('whatsapp_business_account'),
  entry: z.array(z.object({ id: metaId, changes: z.array(z.unknown()) })),
})
const change = z.object({
  field: z.literal('messages'),
  value: z.object({
    messaging_product: z.literal('whatsapp'),
    metadata: z.object({ phone_number_id: metaId }),
    messages: z.array(z.unknown()),
  }),
})
const messageId = z
  .string()
  .regex(/^wamid\.[^\s]+$/)
  .max(1024)
const sender = z.string().regex(/^[1-9]\d{5,14}$/)
const businessUser = z.string().regex(/^[A-Z]{2}\.[a-zA-Z0-9]{1,128}$/)
const message = z.object({
  id: messageId,
  from: sender.optional(),
  from_user_id: businessUser.optional(),
  timestamp: z.string().regex(/^\d{10}$/),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  errors: z.array(z.unknown()).optional(),
})
export function whatsAppInputs(payload: unknown, config: WhatsAppConfig, now = Date.now()) {
  const result: { mid: string; social: SocialMessage; text: string; unsupported: boolean }[] = []
  for (const entry of webhook.parse(payload).entry) {
    if (entry.id !== config.business) continue
    for (const item of entry.changes) {
      const value = change.safeParse(item).data?.value
      if (!value || value.metadata.phone_number_id !== config.account) continue
      for (const input of value.messages) {
        const m = message.safeParse(input).data
        if (!m || ['reaction', 'system'].includes(m.type)) continue
        const customer = m.from_user_id ?? m.from
        if (!customer) continue
        const sentAt = Number(m.timestamp) * 1000
        if (sentAt > now + 60000 || sentAt < now - 365 * 86400000) continue
        const social: SocialMessage = {
          channel: 'whatsapp',
          account: config.account,
          sender: customer,
          sentAt,
          whatsapp: {
            business: config.business,
            messageId: m.id,
            ...(m.from ? { phone: m.from } : {}),
          },
        }
        const text = m.type === 'text' ? (m.text?.body.trim() ?? '') : ''
        result.push({
          mid: m.id,
          social,
          text,
          unsupported: m.type !== 'text' || !!m.errors?.length,
        })
      }
    }
  }
  return result
}

export function whatsAppEvents(payload: unknown, config: WhatsAppConfig, now = Date.now()) {
  return whatsAppInputs(payload, config, now).map(({ mid, social, text, unsupported }) =>
    incomingSocial(mid, social, text, unsupported),
  )
}

export function whatsAppRequest(
  config: WhatsAppConfig | null,
  social: SocialMessage,
  body: string,
) {
  if (
    !config ||
    social.channel !== 'whatsapp' ||
    config.account !== social.account ||
    config.business !== social.whatsapp?.business
  )
    throw Error('WhatsApp number unavailable')
  // Keep threads stable by business-scoped ID, but prefer the signed sender phone for delivery.
  const destination = socialRecipient(social)
  return {
    url: 'https://graph.facebook.com/v27.0/' + config.account + '/messages',
    options: {
      method: 'POST',
      redirect: 'error' as const,
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + config.accessToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        ...(businessUser.safeParse(destination).success
          ? { recipient: destination }
          : { to: sender.parse(destination) }),
        context: { message_id: messageId.parse(social.whatsapp.messageId) },
        type: 'text',
        text: { preview_url: false, body },
      }),
    },
  }
}
export function whatsAppAccepted(payload: unknown) {
  return z
    .object({
      messaging_product: z.literal('whatsapp'),
      messages: z.tuple([z.object({ id: messageId })]),
    })
    .safeParse(payload).success
}
