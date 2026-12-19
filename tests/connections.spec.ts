import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('private connection settings, masked paste and reload', async ({ page, baseURL }) => {
  const project = process.env.COMPOSE_PROJECT_NAME ?? ''
  test.skip(
    !/^terra-test-meta-[a-f0-9]+$/.test(project) || baseURL !== 'http://127.0.0.1:14310',
    'Dedicated stack only',
  )
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  const api = '/v1/connections'
  expect((await page.request.get(api)).status()).toBe(401)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { readText: async () => 'fixture-private-local-value' },
    }),
  )
  await page.goto('/#settings')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page
    .getByLabel('Access code')
    .fill(compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await expect(button('Check Page')).toBeVisible()
  await expect(page.locator('.connections nav button')).toHaveCount(12)
  expect((await page.request.post(api + '/github/check', { data: {} })).status()).toBe(403)
  await expect(page.locator('#META_PAGE_TOKEN')).toHaveAttribute('type', 'password')
  await expect(page.getByLabel('Facebook Page ID (optional)', { exact: true })).toBeVisible()
  await button('Paste Page access token').click()
  await expect(page.getByText('27 characters received')).toBeVisible()
  await button('GitHub').click()
  await button('Paste Personal access token').click()
  await button('Check format').click()
  await expect(button('Save to .env')).toBeVisible()
  await page.locator('#GITHUB_TOKEN').fill('another-fixture-value')
  await expect(button('Save to .env')).toHaveCount(0)
  await button('Check format').click()
  await button('Save to .env').click()
  await expect(page.getByText(/GitHub saved to a private/)).toBeVisible()
  await expect(page.locator('#GITHUB_TOKEN')).toHaveValue('')
  const response = await page.request.get(api)
  expect(response.headers()['cache-control']).toBe('no-store')
  expect(await response.text()).not.toContain('another-fixture-value')
  expect(
    compose(
      'exec',
      '-T',
      'api',
      'node',
      '-e',
      "console.log(require('node:util').parseEnv(require('node:fs').readFileSync('/connections/github/.env','utf8')).GITHUB_TOKEN==='another-fixture-value')",
    ),
  ).toBe('true')
  await page.reload()
  await expect(button('GitHub')).toContainText('Saved')
  await expect(page.locator('#META_PAGE_TOKEN')).toHaveValue('')
  await page.setViewportSize({ width: 375, height: 800 })
  await page.getByLabel('Choose connection').selectOption('instagram')
  await expect(page.locator('#INSTAGRAM_MODE')).toBeVisible()
  await page.locator('#INSTAGRAM_MODE').selectOption('direct')
  await expect(page.locator('#INSTAGRAM_TOKEN')).toHaveAttribute('type', 'password')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})
