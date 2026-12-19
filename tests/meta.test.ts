import { it, expect } from 'vitest'
import { createHmac } from 'node:crypto'
import {
  metaConfig,
  signed,
  events,
  metaRequest,
  buildSocial,
  windowMs,
} from '../packages/workflows/meta.ts'
const config = metaConfig.parse({
  appSecret: 'test-only-app-secret',
  verifyToken: 'test-only-verification',
  messenger: { account: '1001', accessToken: 'test-page-token-only' },
  instagram: { account: '1002', linked: true },
})
const now = Date.now()
const social = { channel: 'instagram' as const, sender: '2001', account: '1002', sentAt: now }
const message = { mid: 'm1', text: 'We need a website in six weeks.' }
const event = {
  sender: { id: social.sender },
  recipient: { id: social.account },
  timestamp: now,
  message,
}
const batch = (...messaging: unknown[]) =>
  events({ object: 'instagram', entry: [{ id: '1002', messaging }] }, config, now)
it('checks the exact callback bytes', () => {
  const raw = Buffer.from('{"ok":true}')
  const mac = 'sha256=' + createHmac('sha256', config.appSecret).update(raw).digest('hex')
  expect(signed(raw, config.appSecret, mac)).toBe(true)
  expect(signed(Buffer.concat([raw, Buffer.from(' ')]), config.appSecret, mac)).toBe(false)
  expect(signed(raw, config.appSecret, undefined)).toBe(false)
})
it('ignores foreign recipients, receipts, echoes, deletions and future timestamps', () => {
  expect(
    batch(
      { ...event, recipient: { id: '9999' } },
      { read: { watermark: now } },
      { ...event, message: { ...message, is_echo: true } },
      { ...event, message: { ...message, is_deleted: true } },
      { ...event, timestamp: now + windowMs },
    ),
  ).toEqual([])
})
it('keeps new questions local, holds media and opt-outs, and redacts contact details', () => {
  const [normal, media, stop] = batch(
    event,
    { ...event, message: { mid: 'media', attachments: [{ url: 'private' }] } },
    { ...event, message: { mid: 'stop', text: 'Stop contacting me at owner@example.test' } },
  )
  expect(normal?.content.draft).not.toMatch(/when would you like to launch/i)
  expect(normal?.content.route).toBe('social')
  expect(media?.content.route).toBe('manual')
  expect(JSON.stringify(media)).not.toContain('private')
  expect(stop?.content.draft).toBe('')
  expect(stop?.content.source.details).not.toContain('owner@')
})
it('routes linked Instagram through a Page and native Instagram through the user endpoint', () => {
  const linked = metaRequest(config, social, 'Hello')
  expect(linked.url).toBe('https://graph.facebook.com/v27.0/1001/messages')
  expect(JSON.parse(linked.options.body)).toEqual({
    recipient: { id: '2001' },
    message: { text: 'Hello' },
  })
  const direct = metaRequest(
    { ...config, instagram: { account: '1002', accessToken: 'test-only-ig-token' } },
    social,
    'Hello',
  )
  const unified = metaRequest(
    {
      ...config,
      instagram: { account: '1002', accessToken: 'instagram-unified-fixture', unified: true },
    },
    social,
    'Hello',
  )
  expect(unified.url).toBe('https://graph.facebook.com/v27.0/1002/messages')
  expect(unified.options.headers.Authorization).toBe('Bearer instagram-unified-fixture')
  expect(direct.url).toBe('https://graph.instagram.com/v27.0/1002/messages')
  expect(() => metaRequest(config, { ...social, account: '999' }, 'Hi')).toThrow()
  expect(metaConfig.safeParse({ ...config, messenger: undefined }).success).toBe(false)
})
it('binds approval to the account, conversation, message and content', () => {
  const digest = buildSocial('a', social, 'text').digest
  for (const change of [
    { channel: 'messenger' as const },
    { sender: '3002' },
    { account: '112' },
    { sentAt: 1 },
  ])
    expect(buildSocial('a', { ...social, ...change }, 'text').digest).not.toBe(digest)
  expect(buildSocial('b', social, 'text').digest).not.toBe(digest)
  expect(() => buildSocial('a', social, 'a'.repeat(1001))).toThrow()
})
