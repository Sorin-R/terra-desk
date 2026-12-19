import { it, expect, vi } from 'vitest'
import { checkMessengerToken } from '../packages/workflows/messenger-token.ts'
const secret = 'a'.repeat(32)
const token = 'fixture-page-token'
const data = {
  app_id: '4321',
  profile_id: '1234',
  user_id: '6789',
  type: 'PAGE',
  is_valid: true,
  scopes: ['pages_messaging', 'public_profile'],
  granular_scopes: [{ scope: 'pages_messaging', target_ids: ['1234'] }],
}
const check = (request: typeof fetch, expectedId?: string) =>
  checkMessengerToken(token, secret, request, expectedId, '4321')

it('verifies a messaging-only token without a Page read, query string credentials or disclosure of operator details', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data }))
  const result = await check(request)
  expect(result).toEqual({ id: '1234', name: '', messagingVerified: true })
  expect(request).toHaveBeenCalledTimes(1)
  const [url, opts] = request.mock.calls[0]!
  expect(url).toBe('https://graph.facebook.com/v27.0/debug_token?method=get')
  expect(opts).toMatchObject({
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    headers: { Authorization: 'Bearer 4321|' + secret },
  })
  expect(String(opts?.body)).toBe('input_token=' + token)
})
it('accepts a scoped Page ID without optional type and granular fields', async () => {
  const result = await check(
    async () =>
      Response.json({
        data: { ...data, type: undefined, profile_id: 1234, granular_scopes: undefined },
      }),
    '1234',
  )
  expect(result).toHaveProperty('messagingVerified', true)
})
it.each([
  { app_id: '9876' },
  { type: 'USER' },
  { profile_id: undefined },
  { profile_id: 9007199254740992 },
  { is_valid: false },
  { scopes: ['public_profile'] },
  { granular_scopes: [{ scope: 'pages_messaging', target_ids: ['4444'] }] },
  { granular_scopes: [{ scope: 'pages_messaging', target_ids: [] }] },
])('rejects invalid, differently scoped or non-Page tokens', async (patch) => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: { ...data, ...patch } }))
  expect(await check(request)).toHaveProperty('error')
  expect(request).toHaveBeenCalledTimes(1)
})
it('rejects mismatching Page IDs and never exposes upstream errors', async () => {
  expect(await check(async () => Response.json({ data }), '9999')).toHaveProperty('error')
  for (const request of [
    async () => Response.json({ error: { message: token + secret } }, { status: 400 }),
    async () => {
      throw Error(token + secret)
    },
  ]) {
    const result = await check(request)
    expect(result).toHaveProperty('error')
    expect(JSON.stringify(result)).not.toContain(token)
    expect(JSON.stringify(result)).not.toContain(secret)
  }
})
