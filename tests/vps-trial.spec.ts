import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('Private Terra Desk trial has sample data, a separate login and no live actions', async ({
  page,
  baseURL,
}) => {
  test.skip(
    process.env.TEST_DESK_TRIAL !== 'yes' || baseURL !== 'http://127.0.0.1:14320',
    'Dedicated trial only',
  )
  const path = '/v1/cases'
  const health = '/v1/agent/health'
  expect((await page.request.get(health)).status()).toBe(401)
  const denied = await page.request.get(path)
  expect(denied.status()).toBe(401)
  expect(denied.headers()['x-desk-trial']).toBe('1')
  await page.goto('/#hostinger')
  await expect(page.locator('button.command')).toContainText('bash scripts/vps.sh login')
  const cli =
    process.platform === 'win32' ? process.env.ProgramFiles + '\\Git\\bin\\bash.exe' : 'bash'
  const code = execFileSync(cli, ['scripts/vps.sh', 'login'], { encoding: 'utf8' }).trim()
  await page.getByLabel('Access code').fill(code)
  await page.getByRole('button', { name: 'Open desk' }).click()
  await expect(page.locator('.trial-banner')).toContainText('Sample data only')
  await expect(page.locator('.ledger button')).toHaveCount(1)
  await expect(page.locator('.ledger')).toContainText('Website for pottery classes')
  await expect(page.getByRole('button', { name: 'New email' })).toHaveCount(0)
  await page.locator('.ledger button').click()
  await expect(page.locator('.body')).toContainText('six weeks')
  await expect(page.getByRole('button', { name: 'Preview reply' })).toHaveCount(0)
  const report = await page.request.get(health)
  expect(report.status()).toBe(200)
  expect(await report.json()).toMatchObject({ mode:'trial', email:'paused', whatsapp:'paused', monitor:null })
  await page.goto('/#health')
  await expect(page.getByRole('region',{name:'System Health'}).getByText('Paused',{exact:true})).toHaveCount(2)
  await page.goto('/#sales')
  await expect(page.getByText('Alex Morgan').first()).toBeVisible()
  await page.goto('/#settings')
  await expect(page.getByText('Account connections are off during this trial.')).toBeVisible()
  for (const route of [
    'connections/openai/check',
    'agent/accounts',
    'agent/setup',
    'mail/abf8ae0f-9f9e-41be-8835-02e8d17d4a15/send',
    'agent/test',
    'delivery-check/approve',
  ]) {
    const response = await page.request.post('/v1/' + route, {
      headers: { origin: baseURL!, 'x-desk': '1' },
      data: { business: 'main' },
    })
    expect(response.status(), route).toBe(403)
    if(route!=='agent/setup')expect((await response.json()).error).toContain('VPS trial')
  }
  expect(
    (await page.request.post('/v1/logout', { headers: { origin: baseURL!, 'x-desk': '1' } })).ok(),
  ).toBe(true)
})
