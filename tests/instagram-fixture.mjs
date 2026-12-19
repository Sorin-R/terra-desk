// Loaded only in the disposable verification API. Never contact a real provider.
import assert from 'node:assert/strict'
assert.match(process.env.TEST_PROJECT ?? '', /^terra-test-meta-[a-f0-9]+$/)
globalThis.fetch = async (url, options) => {
  assert.equal(
    url,
    'https://graph.facebook.com/v27.0/me/assigned_instagram_accounts?fields=id,username&limit=100',
  )
  assert.equal(options.headers.Authorization, 'Bearer local-instagram-fixture')
  return Response.json({ data: [{ id: '2002', username: 'terra_fixture' }] })
}
