import { expect, it, describe, vi, afterEach } from 'vitest'
import {
  campaign,
  decide,
  initialPolicy,
  permitted,
  verified,
  socialCommand,
  type Context,
  type Connection,
  type Judgement,
  type Policy,
  type Rule,
} from '../packages/contracts/social.ts'
import { readPost, deliver, wakeups } from '../packages/workflows/social.ts'
const sales: Rule = {
  network: 'Facebook',
  account: '',
  post: '',
  enabled: true,
  phrase: 'website',
  service: 'Site',
  intent: 'Sales',
}
const p: Policy = {
  ...initialPolicy,
  ai: true,
  rules: [
    sales,
    { ...sales, account: '1', intent: 'Review' },
    { ...sales, account: '1', post: 'gift', intent: 'Resource' },
  ],
}
const c: Context = {
  network: 'Facebook',
  account: '2',
  post: 'abc',
  caption: 'Comment WEBSITE for a quote',
  parentText: '',
  body: 'WEBSITE please',
}
const ai: Judgement = {
  route: 'Qualified',
  confidence: 92,
  reason: 'Matching sales CTA',
  evidence: c.body,
  explicitPurchase: false,
  conflict: false,
  service: 'Site',
  suggestion: 'What is your brief?',
}
const test = (body: string, patch: Partial<Judgement> = {}) =>
  decide({ ...c, body }, p, { ...ai, evidence: body, ...patch }).route
describe('Comment decisions', () => {
  it('matches whole phrases across punctuation without partial matches', () => {
    expect(campaign({ ...c, body: 'websites' }, p.rules)).toEqual([])
    expect(
      campaign({ ...c, body: 'Web  DESIGN!' }, [{ ...sales, phrase: 'web design' }]),
    ).toHaveLength(1)
    expect(campaign(c, [{ ...sales, enabled: false }])).toEqual([])
    expect(campaign({ ...c, network: 'Instagram' }, p.rules)).toEqual([])
  })
  it('prefers post to account to business and keeps giveaways separate', () => {
    expect(decide(c, p, ai).route).toBe('Qualified')
    expect(decide({ ...c, account: '1' }, p, ai).route).toBe('Review')
    expect(
      decide({ ...c, account: '1', post: 'gift', caption: 'Free checklist' }, p, ai).route,
    ).toBe('Resource')
    expect(decide({ ...c, caption: 'free download' }, p, ai).route).toBe('Review')
    expect(decide(c, { ...p, rules: [sales, { ...sales, intent: 'Resource' }] }, ai).route).toBe(
      'Review',
    )
  })
  it.each([
    ['I don’t need a website', 'Other'],
    ['DM me', 'Follow-up'],
    ['Yes', 'Review'],
    ['My website stopped working', 'Support'],
  ])('does not sell on %s', (body, expected) => expect(test(body)).toBe(expected))
  it('supports buying questions without keywords and requires grounded evidence', () => {
    expect(test('Can you fit this next week?', { explicitPurchase: true })).toBe('Qualified')
    expect(test(c.body, { confidence: 43 })).toBe('Review')
    expect(test(c.body, { evidence: 'invented' })).toBe('Review')
    expect(test(c.body, { conflict: true })).toBe('Review')
    expect(decide(c, p).route).toBe('Review')
    expect(decide(c, p, undefined, true).origin).toBe('Simulation')
  })
  it('rejects unscoped post rules and client-provided author identities', () => {
    expect(
      socialCommand.safeParse({
        op: 'settings',
        revision: 1,
        policy: { ...p, rules: [{ ...sales, post: 'm' }] },
      }).success,
    ).toBe(false)
    expect(
      socialCommand.safeParse({
        op: 'follow',
        id: crypto.randomUUID(),
        revision: 1,
        message: crypto.randomUUID(),
        sameIntent: true,
        identity: 'fake',
      }).success,
    ).toBe(false)
  })
})
const s: Connection = {
  ...c,
  id: 's',
  url: '',
  label: 'Studio',
  publicReply: true,
  privateReply: true,
  issue: '',
  checked: '2026-05-01',
  active: true,
}
const m = {
  remote: 'abc',
  author: 'Robin',
  identity: 'user',
  parent: 'root',
  body: 'Quote',
  at: '2026-05-01T10:00:00Z',
}
const dm = { ...m, id: 'dm', network: c.network, account: s.account, purchase: null }
afterEach(() => vi.unstubAllGlobals())
it('requires the right provider, account, immutable sender and chronology', () => {
  expect(verified(s, m, dm)).toBe(true)
  for (const patch of [{ identity: 'different' }, { account: 'wrong' }, { at: '2026-04-01' }])
    expect(verified(s, m, { ...dm, ...patch })).toBe(false)
  expect(verified(s, m, { ...dm, network: 'Instagram' })).toBe(false)
})
it('hides private replies at expiry, on YouTube and during errors', () => {
  const now = Date.parse(m.at)
  expect(permitted(s, m, now)).toHaveLength(2)
  expect(permitted(s, m, now + 7 * 86400000)).toEqual(['Public reply'])
  expect(permitted({ ...s, network: 'YouTube' }, m, now)).toEqual(['Public reply'])
  expect(permitted({ ...s, issue: 'failed' }, m, now)).toEqual([])
})
it('ignores messaging-only notifications and recognises feed and comments', () => {
  expect(wakeups({ object: 'page', entry: [{ id: '1', messaging: [] }] })).toEqual([])
  for (const [object, field] of [
    ['page', 'feed'],
    ['instagram', 'comments'],
  ])
    expect(wakeups({ object, entry: [{ id: '1', changes: [{ field }] }] })).toHaveLength(1)
})
it('paginates without following provider URLs and checks the owner', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: '2' }))
    .mockResolvedValueOnce(Response.json({ from: { id: '2' } }))
    .mockResolvedValueOnce(
      Response.json({
        data: [],
        paging: { next: 'https://example.invalid', cursors: { after: 'A' } },
      }),
    )
    .mockResolvedValueOnce(Response.json({ data: [] }))
  vi.stubGlobal('fetch', fetch)
  await readPost(s, 'fixture')
  expect(fetch.mock.calls[3]?.[0]).toMatch(/^https:\/\/graph\.facebook\.com\/.*after=A/)
  fetch
    .mockResolvedValueOnce(Response.json({ id: '3' }))
    .mockResolvedValueOnce(Response.json({ from: { id: '2' } }))
  await expect(readPost(s, 'fixture')).rejects.toThrow('owner')
})
it('addresses YouTube replies to the root and never sends YouTube DMs', async () => {
  const post = vi.fn().mockResolvedValue(Response.json({ id: 'result' }))
  vi.stubGlobal('fetch', post)
  const yt = { ...s, network: 'YouTube' as const }
  await deliver(yt, 'fixture', m, 'Public reply', 'Hello')
  expect(JSON.parse(post.mock.calls[0]?.[1].body).snippet).toEqual({
    parentId: 'root',
    textOriginal: 'Hello',
  })
  await expect(deliver(yt, 'fixture', m, 'Private message', 'Hi')).rejects.toThrow()
  expect(post).toHaveBeenCalledTimes(1)
})
