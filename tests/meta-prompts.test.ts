import { it, expect, vi } from 'vitest'
import { lookupPage, promptMeta } from '../scripts/meta-prompts.ts'
import { metaConfig } from '../packages/workflows/meta.ts'

const verify = 'b'.repeat(64),
  secret = 'test-app-secret-abcdef',
  token = 'test-page-access-token'
function questions(values: string[]) {
  return vi.fn(async (_prompt: string) => {
    const v = values.shift()
    if (v === undefined) throw Error('Unexpected retry')
    return v
  })
}
it('retries only the incorrect fields and does not print the supplied values', async () => {
  const ask = questions([
    '',
    verify,
    '12345678910111213',
    secret,
    'page 21',
    '21',
    'short',
    secret,
    'bad secret with spaces',
    token,
  ])
  const notice = vi.fn(),
    lookup = vi.fn()
  const data = await promptMeta(ask, verify, true, notice, lookup)
  expect(metaConfig.safeParse({ ...data, verifyToken: verify }).success).toBe(true)
  expect(data.messenger.account).toBe('21')
  expect(lookup).not.toHaveBeenCalled()
  expect(notice).toHaveBeenCalledTimes(7)
  for (const value of [verify, secret, token, 'page 21', 'bad secret with spaces'])
    expect(JSON.stringify(notice.mock.calls)).not.toContain(value)
  expect(ask.mock.calls.every(([q]) => !q.includes('Instagram'))).toBe(true)
})
it('confirms the correct page after a token retry without repeating the app secret', async () => {
  const ask = questions([
    secret,
    '',
    'old-page-token-fixture',
    '',
    'new-page-token-fixture',
    'yes',
    '',
  ])
  const lookup = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ id: '123', name: 'Test', category: 'Business' })
  const data = await promptMeta(ask, verify, false, vi.fn(), lookup)
  expect(data.messenger).toEqual({ account: '123', accessToken: 'new-page-token-fixture' })
  expect(ask.mock.calls.filter(([q]) => q === 'Meta app secret')).toHaveLength(1)
  expect(data.instagram).toBeUndefined()
})
it('allows manual fallback and retries a malformed optional Instagram ID', async () => {
  const ask = questions([secret, '', token, 'ID', '22', 'name', '23', ''])
  const data = await promptMeta(ask, verify, false, vi.fn(), async () => null)
  expect(data.instagram).toEqual({ account: '23', linked: true })
  expect(data.messenger.account).toBe('22')
})
it('sends the token only in the Meta authorization header and rejects a personal profile', async () => {
  const fetcher = vi.fn(async (_url: unknown, _opts?: RequestInit) =>
    Response.json({ id: '44', name: 'Test' }),
  )
  expect(await lookupPage(token, fetcher)).toBeNull()
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    'https://graph.facebook.com/v27.0/me?fields=id,name,category',
  )
  expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
  })
})
