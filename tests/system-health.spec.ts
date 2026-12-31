import { test, expect } from '@playwright/test'
import { waitForBudget } from './request-budget.ts'
import type { HealthResponse } from '../packages/contracts/health.ts'

test('System Health is business aware, read-only, responsive and fails closed', async ({
  page,
}) => {
  test.setTimeout(130000)
  await waitForBudget(page, 75, '/')
  const now = Math.floor(Date.now() / 1000)
  const sample = {
    checkedAt: now - 120,
    backupAt: now - 1800,
    copyAt: now - 900,
    freeKiB: 75497472,
    failed: [],
  }
  const data: HealthResponse = {
    now,
    mode: 'live',
    email: 'collecting',
    whatsapp: 'waiting',
    monitor: sample,
  }
  const requests: string[] = []
  let unavailable = false
  await page.route('https://api.github.com/**', (route) => {
    requests.push('external')
    return route.abort()
  })
  await page.route('**/v1/**', (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (req.method() !== 'GET') requests.push('write')
    if (path === '/v1/agent/health') {
      requests.push(req.headers()['x-desk-business'] ?? 'missing')
      if (unavailable) return route.fulfill({ status: 503, json: { error: 'internal-only' } })
      return route.fulfill({ json: data })
    }
    const resources: Record<string, unknown> = {
      '/v1/cases': {
        shadow: true,
        owner: 'Owner',
        cases: [],
        pending: 0,
        dead: 0,
        mail: true,
        worker: true,
      },
      '/v1/agent/accounts': { businesses: [{ id: 'main', name: 'Example Studio' }], accounts: [] },
      '/v1/agent/sales': { deals: [], today: '2026-12-25' },
      '/v1/connections': [],
    }
    return route.fulfill({ headers: { 'x-desk-stage': 'live' }, json: resources[path] ?? null })
  })
  await page.goto('/#settings')
  const shortcuts = page.getByRole('group', { name: 'Settings shortcuts' })
  await expect(shortcuts.getByRole('button')).toHaveCount(6)
  await expect(shortcuts.getByRole('link', { name: /Help centre/ })).toHaveAttribute(
    'href',
    '/help/index.html',
  )
  for (const width of [375, 1536]) {
    await page.setViewportSize({ width, height: 900 })
    const layout = await shortcuts.locator('a, button').evaluateAll((items) => ({
      rows: new Set(items.map((item) => item.getBoundingClientRect().top)).size,
      fits: items.every((item) => item.getBoundingClientRect().right <= window.innerWidth),
    }))
    expect(layout).toEqual({ rows: width === 375 ? 7 : 2, fits: true })
  }
  await page.getByRole('button', { name: /System Health/ }).click()
  const area = page.getByRole('region', { name: 'System Health', exact: true })
  const refresh = () => area.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(page).toHaveURL(/#health$/)
  await expect(area.getByText('6 of 6 healthy')).toBeVisible()
  await expect(area.getByText('Confirmed', { exact: true })).toBeVisible()
  await expect(area.getByText('72.0 GiB free')).toBeVisible()
  await expect(area.getByText('Collecting', { exact: true })).toBeVisible()
  await expect(area.getByText('Awaiting evidence')).toBeVisible()
  await expect(area.getByText('Connections · Example Studio')).toBeVisible()
  await expect(area.getByRole('button', { name: 'Check for updates' })).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(375)
  data.monitor = { ...sample, failed: ['archive', 'meta', 'disk'], freeKiB: 1000000 }
  data.email = 'attention'
  await refresh()
  await expect(area.getByText('Check backup', { exact: true })).toBeVisible()
  await expect(area.getByText('Unconfirmed')).toBeVisible()
  await expect(area.getByText('Check services')).toBeVisible()
  await expect(area.getByText('Check account', { exact: true })).toBeVisible()
  data.monitor = { ...sample, checkedAt: now - 1100 }
  await refresh()
  await expect(area.getByText(/out of date/)).toBeVisible()
  await expect(area.getByText('Verified', { exact: true })).toHaveCount(0)
  data.monitor = null
  await refresh()
  await expect(area.getByText(/No valid monitor report/)).toBeVisible()
  unavailable = true
  await refresh()
  await expect(area.getByRole('alert')).toContainText('Could not check')
  await expect(area).not.toContainText('internal-only')
  unavailable = false
  data.mode = 'trial'
  data.email = 'paused'
  data.whatsapp = 'paused'
  await refresh()
  await expect(area.getByText('Paused', { exact: true })).toHaveCount(2)
  expect(requests.length).toBeGreaterThanOrEqual(6)
  expect(requests.every((x) => x === 'main')).toBe(true)
})
