import { test, expect, afterEach } from 'vitest'
import Fastify from 'fastify'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHmac } from 'node:crypto'
import { connectionRoutes } from '../apps/api/connections.ts'
import {
  readSettings,
  writeSettings,
  toMeta,
  fromMeta,
} from '../packages/workflows/connection-env.ts'
import type { ConnectionState, Preview } from '../packages/contracts/connections.ts'

const testRoot = () => mkdtempSync(join(tmpdir(), 'terra-settings-'))
const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})
function desk() {
  const root = testRoot()
  roots.push(root)
  const app = Fastify()
  app.addHook('onRequest', async (req) => {
    Object.assign(req, { session: { get: () => req.headers.sid } })
  })
  connectionRoutes(
    app,
    (v) => createHmac('sha256', 'mock').update(v).digest('hex'),
    root,
    async (token) =>
      token === 'page-fixture-token'
        ? { id: '1234', category: 'Business', name: 'Test Page' }
        : { error: 'Meta rejected the access token.' },
    async (pass) => {
      if (pass !== 'mock mail # $$') throw Error('do not leak ' + pass)
    },
    async () => ({ id: '2002', username: 'terra_fixture' }),
  )
  const states = async () => (await app.inject('/v1/connections')).json<ConnectionState[]>()
  const data = async (id: string, fields: Record<string, string>) => ({
    revision: (await states()).find((s) => s.id === id)!.revision,
    fields,
  })
  const post = (url: string, payload: object, sid = 'a') =>
    app.inject({ method: 'POST', url: '/v1/connections/' + url, headers: { sid }, payload })
  async function check(id: string, fields: Record<string, string>) {
    const input = await data(id, fields)
    const res = await post(id + '/check', input)
    expect(res.statusCode).toBe(200)
    const { proof, expires, pageId, instagramId } = res.json<Preview>()
    return { ...input, proof, expires, pageId, instagramId }
  }
  return { root, states, data, post, check }
}
test('private files roundtrip punctuation and reject multiline edits without changing prior settings', () => {
  const { root } = desk()
  const values = { SECRET: '  #$\\ q="ok"  ', PASSWORD: "it's safe # ${HOME}" }
  writeSettings(root, values)
  expect(readSettings(root)).toEqual(values)
  expect(() => writeSettings(root, { SECRET: 'val\nINJECT=bad' })).toThrow()
  expect(readSettings(root)).toEqual(values)
})
test('Page check is tied to session, original values, page and revision. Linked Instagram preserves Page credentials', async () => {
  const { root, post, states, check, data } = desk()
  const secret = 'abcdef01'.repeat(4)
  const page = { META_APP_SECRET: secret, META_PAGE_TOKEN: 'page-fixture-token' }
  expect(
    (await post('messenger/check', await data('messenger', { ...page, META_PAGE_ID: '12345' })))
      .statusCode,
  ).toBe(422)
  const save = await check('messenger', page)
  expect((await post('messenger/save', save, 'b')).statusCode).toBe(409)
  expect((await post('messenger/save', { ...save, pageId: '5678' })).statusCode).toBe(409)
  expect(
    (
      await post('messenger/save', {
        ...save,
        fields: { ...page, META_APP_SECRET: 'a'.repeat(32) },
      })
    ).statusCode,
  ).toBe(409)
  expect((await post('messenger/save', save)).statusCode).toBe(200)
  expect((await post('messenger/save', save)).statusCode).toBe(409)
  const ig = await check('instagram', { INSTAGRAM_MODE: 'linked', INSTAGRAM_ID: '789' })
  expect((await post('instagram/save', ig)).statusCode).toBe(200)
  const values = readSettings(join(root, 'meta'))
  expect(values).toEqual({ ...page, META_PAGE_ID: '1234', ...ig.fields })
  expect(fromMeta(toMeta(values, 'fixture-verify-token'))).toEqual(values)
  expect(JSON.stringify(await states())).not.toContain(secret)
  expect(JSON.stringify(await states())).not.toContain(page.META_PAGE_TOKEN)
  expect(
    (
      await post(
        'messenger/check',
        await data('messenger', { META_PAGE_TOKEN: 'wrong-page-token-xxx' }),
      )
    ).statusCode,
  ).toBe(422)
  expect(readSettings(join(root, 'meta'))).toEqual(values)
})
test('only known fields and valid inputs are accepted. Failed sign-in preserves previous credentials', async () => {
  const { root, post, check, data } = desk()
  const original = { HOSTINGER_PASSWORD: 'mock mail # $$' }
  expect((await post('hostinger/save', await check('hostinger', original))).statusCode).toBe(200)
  const failed = await post(
    'hostinger/check',
    await data('hostinger', { HOSTINGER_PASSWORD: 'sensitive' }),
  )
  expect(failed.statusCode).toBe(422)
  expect(failed.body).not.toContain('sensitive')
  expect(readSettings(join(root, 'hostinger'))).toEqual(original)
  for (const fields of [
    { ARBITRARY: 'x' },
    { GITHUB_TOKEN: 'token\nB=fixture' },
    { GITHUB_TOKEN: ' ' },
  ])
    expect((await post('github/check', await data('github', fields))).statusCode).toBe(400)
  expect(
    (
      await post(
        'n8n/check',
        await data('n8n', {
          N8N_URL: 'https://user:password@example.test',
          N8N_API_KEY: 'abc12345678',
        }),
      )
    ).statusCode,
  ).toBe(400)
  expect(
    (
      await post(
        'instagram/check',
        await data('instagram', {
          META_APP_SECRET: 'a'.repeat(32),
          INSTAGRAM_MODE: 'linked',
          INSTAGRAM_ID: '123',
        }),
      )
    ).statusCode,
  ).toBe(400)
})
test('local format checks and private files work offline', async () => {
  const { check, post, root } = desk()
  const fixtures: Record<string, Record<string, string>> = {
    anthropic: { ANTHROPIC_API_KEY: 'sk-ant-' + 'a'.repeat(30) },
    openai: { OPENAI_API_KEY: 'sk-' + 'o'.repeat(28) },
    github: { GITHUB_TOKEN: 'github-example' },
    n8n: { N8N_URL: 'http://localhost:5678', N8N_API_KEY: 'local-fixture' },
    whatsapp: {
      WHATSAPP_BUSINESS_ID: '3457',
      WHATSAPP_PHONE_ID: '3456',
      WHATSAPP_TOKEN: 'wa-local-token-fixture',
      WHATSAPP_APP_SECRET: 'f'.repeat(32),
    },
    telegram: { TELEGRAM_BOT_TOKEN: '1234:telegram-example-value' },
    sms: {
      TWILIO_ACCOUNT_SID: 'AC' + 'b'.repeat(32),
      TWILIO_AUTH_TOKEN: 'c'.repeat(32),
      TWILIO_FROM: '+44123456789',
    },
    linkedin: { LINKEDIN_CLIENT_ID: 'linkedin-local', LINKEDIN_CLIENT_SECRET: 'linkedin-secret' },
    x: { X_CLIENT_ID: 'x-local-client', X_CLIENT_SECRET: 'x-local-secret' },
  }
  for (const [id, fields] of Object.entries(fixtures)) {
    expect((await post(id + '/save', await check(id, fields))).statusCode).toBe(200)
    expect(readSettings(join(root, id))).toEqual(fields)
  }
})
test('Unified Login signs the selected Instagram ID and preserves Messenger credentials', async () => {
  const { root, post, states, check, data } = desk()
  const page = { META_APP_SECRET: 'b'.repeat(32), META_PAGE_TOKEN: 'page-fixture-token' }
  expect((await post('messenger/save', await check('messenger', page))).statusCode).toBe(200)
  const ig = { INSTAGRAM_MODE: 'unified', INSTAGRAM_TOKEN: 'local-instagram-test' }
  const checked = await check('instagram', ig)
  expect(checked.instagramId).toBe('2002')
  expect((await post('instagram/save', { ...checked, instagramId: '3333' })).statusCode).toBe(409)
  expect((await post('instagram/save', checked)).statusCode).toBe(200)
  const settings = readSettings(join(root, 'meta'))
  expect(settings).toEqual({ ...page, META_PAGE_ID: '1234', ...ig, INSTAGRAM_ID: '2002' })
  expect(fromMeta(toMeta(settings, 'local-test-verify-token'))).toEqual(settings)
  expect((await states()).find((s) => s.id === 'instagram')?.unified).toBe(true)
  expect(
    (
      await post(
        'instagram/check',
        await data('instagram', { ...ig, META_APP_SECRET: 'c'.repeat(32) }),
      )
    ).statusCode,
  ).toBe(400)
  expect(
    (await post('instagram/check', await data('instagram', { ...ig, INSTAGRAM_ID: '9999' })))
      .statusCode,
  ).toBe(422)
  expect(readSettings(join(root, 'meta'))).toEqual(settings)
})
