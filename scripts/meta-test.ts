import { readSettings, toMeta } from '../packages/workflows/connection-env.ts'
import { start } from '../apps/meta/service.ts'
import assert from 'node:assert/strict'
assert.match(process.env.TEST_PROJECT ?? '', /^terra-test-meta-[a-f0-9]+$/)
const defaults = {
  appSecret: 'fixture-meta-only-secret',
  verifyToken: 'fixture-verify-token',
  messenger: { account: '1001', accessToken: 'page-token-local-only' },
  instagram: { account: '1002', accessToken: 'ig-token-local-only' },
}
await start(
  defaults,
  async ({ url, options }) => {
    const input = JSON.parse(options.body)
    if (url === 'https://graph.facebook.com/v27.0/3001/messages') {
      assert.equal(options.headers.Authorization, 'Bearer whatsapp-test-token-only')
      if (input.context.message_id === 'wamid.local2' && input.to === '447700900001')
        return Response.json(
          { error: { code: 131030, message: 'sensitive fixture detail' } },
          { status: 400 },
        )
      assert.deepEqual(input, {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: '447700900001',
        context: { message_id: 'wamid.local1' },
        type: 'text',
        text: { preview_url: false, body: 'Reviewed on WhatsApp' },
      })
      return Response.json({
        messaging_product: 'whatsapp',
        messages: [{ id: 'wamid.test-receipt' }],
      })
    }
    if (
      url.endsWith('/5001/messages') ||
      url.endsWith('/5002/messages') ||
      url.endsWith('/5003/messages')
    ) {
      assert.equal(options.headers.Authorization, 'Bearer fixture-credentials-only')
      assert.equal(input.message?.text ?? input.text.body, 'Secondary response')
      if (url.endsWith('/5003/messages'))
        return Response.json({
          messaging_product: 'whatsapp',
          messages: [{ id: 'wamid.secondary' }],
        })
      return Response.json({ message_id: 'secondary' })
    }
    const ig = url === 'https://graph.instagram.com/v27.0/1002/messages'
    assert(ig || url === 'https://graph.facebook.com/v27.0/1001/messages')
    assert.equal(
      options.headers.Authorization,
      ig ? 'Bearer ig-token-local-only' : 'Bearer page-token-local-only',
    )
    assert.equal(input.recipient.id, '2222')
    assert.equal(input.message.text, 'Reviewed on ' + (ig ? 'Instagram' : 'Messenger'))
    assert.equal(input.messaging_type, ig ? undefined : 'RESPONSE')
    return Response.json({ message_id: 'test-receipt', recipient_id: '2222' })
  },
  false,
  defaults.verifyToken,
  () => {
    const v = readSettings('/settings')
    return {
      config: v.META_APP_SECRET ? toMeta(v, defaults.verifyToken) : defaults,
      invalid: false,
    }
  },
)
