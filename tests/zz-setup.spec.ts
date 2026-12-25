import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import type { Setup, SetupInput } from '../packages/contracts/setup.ts'

test('encrypted business setup survives reload and competing saves and cannot change another workspace', async ({
  page,
  baseURL,
}) => {
  const p = process.env.COMPOSE_PROJECT_NAME ?? ''
  test.skip(
    !/^terra-test-(?:setup-)?[0-9a-f]{8}$/.test(p) ||
      p !== process.env.PILOT_TEST_PROJECT ||
      baseURL !== 'http://127.0.0.1:14311',
    'Dedicated local setup test only',
  )
  test.setTimeout(160000)
  const dc = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  const api = page.request,
    path = '/v1/agent/setup'
  const headers = { 'x-desk': '1', origin: baseURL! }
  expect((await api.get(path)).status()).toBe(401)
  const health = '/v1/agent/health'
  expect((await api.get(health)).status()).toBe(401)
  const code = dc('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts')
  expect((await api.post('/v1/login', { headers, data: { code } })).ok()).toBe(true)
  const load = async (b = 'main'): Promise<Setup> => {
    const r = await api.get(path, { headers: { 'x-desk-business': b } })
    expect(r.status()).toBe(200)
    expect(r.headers()['cache-control']).toContain('no-store')
    return r.json()
  }
  const healthResult = await api.get(health)
  expect(healthResult.status()).toBe(200)
  expect(healthResult.headers()['cache-control']).toContain('no-store')
  expect((await healthResult.json()).monitor).toBeNull()
  expect((await api.get(health,{headers:{'x-desk-business':'missing'}})).status()).toBe(404)
  const initial = await load()
  const { readiness: _, ...prior } = initial
  const payload: SetupInput = {
    ...prior,
    name: 'Sample Kiln Workshop',
    days: 8,
    step: 1,
    card: { email: 'owner@example.test', phone: '+44 20 7946 0123', logo: 'A'.repeat(49152) },
  }
  const send = (data: unknown, b = 'main') =>
    api.post(path, { headers: { ...headers, 'x-desk-business': b }, data })
  expect((await api.post(path, { data: payload })).status()).toBe(403)
  expect((await send({ ...payload, card: { ...payload.card, logo: '<svg/>' } })).status()).toBe(422)
  expect((await send({ ...payload, business: 'other' })).status()).toBe(422)
  expect((await send({ ...payload, finished: true })).status()).toBe(422)
  const responses = await Promise.all([send(payload), send(payload)])
  expect(responses.map((r) => r.status()).sort()).toEqual([200, 409])
  const saved = await load()
  expect(saved).toMatchObject({
    ...payload,
    revision: 1,
    settingsRevision: prior.settingsRevision + 1,
  })
  const settings = await (await api.get('/v1/agent/settings')).json()
  expect(settings.config.business).toBe(payload.name)
  expect(settings.config.sales.days).toBe(8)
  expect(
    dc(
      'exec',
      '-T',
      'db',
      'psql',
      '-U',
      'postgres',
      '-d',
      'desk',
      '-Atc',
      "SELECT count(*) FROM desk_setup WHERE position(convert_to('owner@example.test','UTF8') in payload)>0",
    ),
  ).toBe('0')
  await page.goto('/#setup')
  await expect(page.getByRole('heading', { name: 'Channels', exact: true })).toBeVisible()
  await expect(
    page
      .getByRole('button', { name: 'Account', exact: true })
      .first()
      .getByRole('img', { name: 'Business logo' }),
  ).toBeVisible()
  await page.getByRole('button', { name: '1. Business' }).click()
  await expect(page.getByLabel('Contact email')).toHaveValue(payload.card.email)
  const other = await api.post('/v1/agent/accounts/business', {
    headers,
    data: { name: 'Independent Studio' },
  })
  expect(other.ok()).toBe(true)
  const id = (await other.json()).id
  const { readiness: otherReady, ...separate } = await load(id)
  expect(separate.card.email).toBe('')
  expect(otherReady.channels).toBe(0)
  expect((await send({ ...separate, name: payload.name }, id)).status()).toBe(409)
  expect((await load(id)).revision).toBe(0)
  const complete = {
    ...separate,
    step: 5,
    checked: ['channels', 'skipForms', 'sales', 'delivery', 'backup'],
    finished: true,
  }
  expect((await send(complete, id)).status()).toBe(422)
  const account = await api.post('/v1/agent/accounts', {
    headers: { ...headers, 'x-desk-business': id },
    data: {
      business: id,
      provider: 'hostinger',
      token: 'fixture-credentials-only',
      label: 'Practice',
      address: 'support@example.test',
    },
  })
  expect(account.ok()).toBe(true)
  expect((await send(complete, id)).ok()).toBe(true)
  expect((await load(id)).finished).toBe(true)
  expect((await load()).card.email).toBe(payload.card.email)
  expect((await api.post('/v1/logout', { headers, data: {} })).ok()).toBe(true)
  expect((await api.get(path)).status()).toBe(401)
})
