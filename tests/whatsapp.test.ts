import { it, expect } from 'vitest'
import {
  whatsAppEvents,
  whatsAppRequest,
  whatsAppAccepted,
  toWhatsApp,
} from '../packages/workflows/whatsapp.ts'
import { buildSocial } from '../packages/workflows/meta.ts'

const fields = {
  WHATSAPP_BUSINESS_ID: '3002',
  WHATSAPP_PHONE_ID: '3001',
  WHATSAPP_APP_SECRET: 'b'.repeat(32),
  WHATSAPP_TOKEN: 'local-test-whatsapp-token',
}
const config = toWhatsApp(fields)!
const now = Date.now()
const msg = {
  id: 'wamid.incoming',
  from: '447700900001',
  timestamp: String(Math.floor(now / 1000)),
  type: 'text',
  text: { body: 'I need a new website in six weeks.' },
}
function batch(messages: unknown[], business = '3002', phone = '3001', field = 'messages') {
  const value = {
    messaging_product: 'whatsapp',
    metadata: { phone_number_id: phone },
    messages,
    statuses: [{ status: 'read' }],
  }
  return whatsAppEvents(
    { object: 'whatsapp_business_account', entry: [{ id: business, changes: [{ field, value }] }] },
    config,
    now,
  )
}
it('keeps previously stored credentials inactive until the business account is selected', () => {
  expect(toWhatsApp({ ...fields, WHATSAPP_BUSINESS_ID: '' })).toBeNull()
  expect(() => toWhatsApp({ ...fields, WHATSAPP_PHONE_ID: 'invalid' })).toThrow()
})
it('routes only inbound customer messages for one business and number', () => {
  expect(batch([msg], '7777')).toEqual([])
  expect(batch([msg], '3002', '111')).toEqual([])
  expect(batch([msg], '3002', '3001', 'smb_message_echoes')).toEqual([])
  expect(
    batch([
      { ...msg, type: 'system' },
      { ...msg, type: 'reaction' },
      { ...msg, timestamp: '9999999999' },
      { ...msg, from: 'not-a-number' },
    ]),
  ).toEqual([])
  expect(
    whatsAppEvents(
      {
        object: 'whatsapp_business_account',
        entry: [
          {
            id: '3002',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  metadata: { phone_number_id: '3001' },
                  statuses: [{ id: 'wamid.receipt', status: 'delivered' }],
                },
              },
            ],
          },
        ],
      },
      config,
    ),
  ).toEqual([])
})
it('uses local drafts for text while holding opt-outs and media for manual review', () => {
  const [text, media, stop] = batch([
    msg,
    { ...msg, type: 'image', image: { id: 'private-media-id' } },
    { ...msg, text: { body: 'STOP' } },
  ])
  expect(text?.content.route).toBe('social')
  expect(text?.content.source.name).toBe('WhatsApp user · 0001')
  expect(text?.content.draft).not.toMatch(/when would you like to launch/i)
  expect(media?.content.route).toBe('manual')
  expect(JSON.stringify(media)).not.toContain('private-media-id')
  expect(stop?.content.draft).toBe('')
})
it('binds the exact Cloud API reply to the account, recipient and inbound message', () => {
  const { social } = batch([msg])[0]!
  const request = whatsAppRequest(config, social, 'Reviewed')
  expect(request.url).toBe('https://graph.facebook.com/v27.0/3001/messages')
  expect(request.options.redirect).toBe('error')
  expect(JSON.parse(request.options.body)).toEqual({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: msg.from,
    type: 'text',
    text: { body: 'Reviewed', preview_url: false },
    context: { message_id: msg.id },
  })
  expect(() => whatsAppRequest({ ...config, business: '7002' }, social, 'Reviewed')).toThrow()
  expect(() => whatsAppRequest({ ...config, account: '7001' }, social, 'Reviewed')).toThrow()
  expect(buildSocial('case', social, 'Reviewed').digest).not.toBe(
    buildSocial(
      'case',
      { ...social, whatsapp: { business: '3002', messageId: 'wamid.other' } },
      'Reviewed',
    ).digest,
  )
})
it('keeps ambiguous responses separate from accepted WhatsApp messages', () => {
  expect(whatsAppAccepted({ message_id: 'other-channel' })).toBe(false)
  expect(whatsAppAccepted({ messaging_product: 'whatsapp', messages: [{ id: 'wrong' }] })).toBe(
    false,
  )
  expect(
    whatsAppAccepted({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.receipt' }] }),
  ).toBe(true)
})
it('threads messages by business-scoped ID even if the phone number disappears', () => {
  const bsuid = 'GB.' + 'a'.repeat(128)
  const both = batch([{ ...msg, from_user_id: bsuid }])[0]!
  const hidden = batch([{ ...msg, from: undefined, from_user_id: bsuid }])[0]!
  expect(both.social.sender).toBe(hidden.social.sender)
  const phoneRequest = JSON.parse(whatsAppRequest(config, both.social, 'Thank you').options.body)
  expect(phoneRequest.to).toBe(msg.from)
  expect(phoneRequest).not.toHaveProperty('recipient')
  expect(buildSocial('case', both.social, 'Thank you').message.to).toContain(msg.from)
  expect(buildSocial('case', both.social, 'Thank you').digest).not.toBe(
    buildSocial('case', hidden.social, 'Thank you').digest,
  )
  const result = JSON.parse(whatsAppRequest(config, hidden.social, 'Thank you').options.body)
  expect(result.recipient).toBe(bsuid)
  expect(result).not.toHaveProperty('to')
  expect(batch([{ ...msg, from: undefined, from_user_id: 'GB.invalid-value' }])).toEqual([])
})
