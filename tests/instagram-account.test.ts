import { it, expect, vi } from 'vitest'
import { instagramAccount } from '../packages/workflows/instagram-account.ts'
const token = 'instagram-fixture-credential'
const one = { id: '12345', username: 'fixture_test' }
const two = { id: '23456', username: 'other_test' }
it('looks up the assigned account and keeps credentials out of the URL', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ data: [one] }))
  expect(await instagramAccount(token, 'unified', undefined, request)).toEqual(one)
  const [url, init] = request.mock.calls[0]!
  expect(url).toBe(
    'https://graph.facebook.com/v27.0/me/assigned_instagram_accounts?fields=id,username&limit=100',
  )
  expect(init).toMatchObject({
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    cache: 'no-store',
  })
})
it('requires a choice for multiple or paged results and rejects unknown IDs', async () => {
  const request = async () => Response.json({ data: [one, two] })
  expect(await instagramAccount(token, 'unified', undefined, request)).toHaveProperty('error')
  expect(await instagramAccount(token, 'unified', two.id, request)).toEqual(two)
  expect(await instagramAccount(token, 'unified', '999', request)).toHaveProperty('error')
  expect(
    await instagramAccount(token, 'unified', undefined, async () =>
      Response.json({ data: [one], paging: { next: 'https://example.invalid/' } }),
    ),
  ).toHaveProperty('error')
})
it('uses the Instagram Login user_id instead of the unrelated id', async () => {
  const request = async () => Response.json({ ...one, user_id: '67890' })
  expect(await instagramAccount(token, 'direct', undefined, request)).toEqual({
    ...one,
    id: '67890',
  })
  expect(await instagramAccount(token, 'direct', one.id, request)).toHaveProperty('error')
})
it('keeps rejected credentials and provider responses out of failure messages', async () => {
  for (const request of [
    async () => {
      throw Error(token)
    },
    async () => Response.json({ error: { code: 190, message: token } }, { status: 400 }),
    async () => Response.json({ data: [] }),
  ]) {
    const result = await instagramAccount(token, 'unified', undefined, request)
    expect(result).toHaveProperty('error')
    expect(JSON.stringify(result)).not.toContain(token)
  }
})
