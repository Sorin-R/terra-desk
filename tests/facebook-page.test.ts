import { it, expect, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { checkFacebookPage } from '../packages/workflows/facebook-page.ts'
const token = 'fixture-page-token'
const secret = 'fake-app-secret'
const page = { id: '234', name: 'Fixture Page' }
it('verifies a Facebook Page even if its category is missing, with proof bound to this token', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(page))
    .mockResolvedValueOnce(Response.json({ ...page, is_published: false }))
  expect(await checkFacebookPage(token, secret, request)).toEqual(page)
  expect(request).toHaveBeenCalledTimes(2)
  for (const [url, options] of request.mock.calls) {
    const target = new URL(String(url))
    expect(target.origin).toBe('https://graph.facebook.com')
    expect(target.searchParams.get('appsecret_proof')).toBe(
      createHmac('sha256', secret).update(token).digest('hex'),
    )
    expect(String(url)).not.toContain(secret)
    expect(String(url)).not.toContain(token)
    expect(options).toMatchObject({
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
    })
  }
})
it('never accepts personal profile data or a changed identity', async () => {
  for (const next of [page, { ...page, id: '987', is_published: true }]) {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(page))
      .mockResolvedValueOnce(Response.json(next))
    expect(await checkFacebookPage(token, secret, request)).toHaveProperty('error')
  }
})
it.each([
  [190, 463, 'expired'],
  [190, 0, 'rejected'],
  [200, 0, 'denied access'],
  [4, 0, 'limited requests'],
  [100, 0, 'appsecret_proof'],
  [100, 0, "node type 'User'"],
] as const)(
  'classifies Meta errors without returning provider text %s %s %s',
  async (code, sub, reason) => {
    const request = vi.fn(async () =>
      Response.json(
        { error: { code, error_subcode: sub, message: reason + ' ' + token + ' ' + secret } },
        { status: 400 },
      ),
    )
    const result = await checkFacebookPage(token, secret, request)
    expect(request).toHaveBeenCalledTimes(1)
    expect(result).toHaveProperty('error')
    expect(JSON.stringify(result)).toContain(
      reason === 'appsecret_proof'
        ? 'app secret'
        : reason.startsWith('node')
          ? 'personal Facebook profile'
          : reason,
    )
    expect(JSON.stringify(result)).not.toContain(token)
    expect(JSON.stringify(result)).not.toContain(secret)
  },
)
it('distinguishes network failure from bad credentials', async () => {
  expect(
    await checkFacebookPage(token, secret, async () => {
      throw Error(token)
    }),
  ).toEqual({ error: expect.stringContaining('could not reach Meta') })
})
it('matches the entered Page ID only against the token owner on a restricted lookup', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ error: { code: 100, message: 'restricted field' } }, { status: 400 }),
    )
    .mockResolvedValueOnce(Response.json({ id: '234' }))
  const result = await checkFacebookPage(token, secret, request, '234')
  expect(result).toMatchObject({ id: '234', matchedOnly: true })
  expect(String(request.mock.calls[1]?.[0])).toContain('/me?fields=id&')
})
it('rejects mismatched, missing and unverified Page IDs without disclosing the token owner', async () => {
  for (const id of ['987', undefined]) {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { code: 100 } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ id: '234' }))
    const result = await checkFacebookPage(token, secret, request, id)
    expect(result).toHaveProperty('error')
    expect(JSON.stringify(result)).not.toContain('234')
    expect(request).toHaveBeenCalledTimes(id ? 2 : 1)
  }
})
it('does not allow an ID to override a known personal token or a rejected proof', async () => {
  for (const message of [
    'Tried accessing nonexisting field (category) on node type (User)',
    'Invalid appsecret_proof',
  ]) {
    const request = vi.fn(async () =>
      Response.json({ error: { code: 100, message } }, { status: 400 }),
    )
    const result = await checkFacebookPage(token, secret, request, '234')
    expect(result).toHaveProperty('error')
    expect(request).toHaveBeenCalledTimes(1)
  }
})
it('explains restricted ID lookup without exposing Meta response text', async () => {
  const request = vi.fn(async () =>
    Response.json(
      { error: { code: 100, message: 'requires pages_read_engagement ' + token } },
      { status: 400 },
    ),
  )
  const result = await checkFacebookPage(token, secret, request, '234')
  expect(result).toMatchObject({ error: expect.stringContaining('pages_read_engagement') })
  expect(JSON.stringify(result)).not.toContain(token)
})
