import { test, expect, type Page } from '@playwright/test'

async function preview(page: Page, mode: 'trial' | 'live' | 'prepare', healthy = true) {
  const writes: string[] = []
  await page.route('**/v1/**', (route) => {
    if (route.request().method() !== 'GET') writes.push(route.request().url())
    const headers: Record<string, string> =
      mode === 'trial' ? { 'x-desk-trial': '1' } : { 'x-desk-stage': mode }
    const replies: Record<string, unknown> = {
      '/v1/cases': {
        shadow: true,
        owner: 'Owner',
        cases: [],
        pending: 0,
        dead: 0,
        mail: true,
        worker: true,
      },
      '/v1/agent/accounts': {
        businesses: [{ id: 'main', name: 'Workshop', consent: false }],
        accounts: [
          {
            id: 'email',
            channel: 'email',
            label: 'Inbox',
            active: true,
            business: 'main',
            provider: 'hostinger',
            address: 'mail@example.test',
          },
        ],
      },
      '/v1/agent/sales': { deals: [], today: '2026-12-25' },
      '/v1/connections': [],
    }
    return route.fulfill({
      headers,
      json: replies[new URL(route.request().url()).pathname] ?? null,
    })
  })
  await page.route('**/health', (route) => route.fulfill({ json: { ok: healthy } }))
  await page.goto('/#setup')
  await expect(page.getByRole('region', { name: 'Guided setup' })).toBeVisible()
  return writes
}

test('setup keeps a local contact card, restores the step and checks a fictional enquiry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 810 })
  const writes = await preview(page, 'trial')
  const guide = page.getByRole('region', { name: 'Guided setup' })
  const button = (name: RegExp) => guide.getByRole('button', { name })
  await guide.getByLabel('Contact email').fill('studio@example.test')
  await button(/Save contact card/).click()
  await expect(guide.getByText(/saved in this tab/)).toBeVisible()
  await button(/2. Channels/).click()
  await expect(button(/Add account/)).toHaveCount(0)
  await button(/3. Website form/).click()
  await expect(guide.getByRole('link', { name: 'Open Forms' })).toHaveCount(0)
  await button(/4. Sales/).click()
  await guide.getByRole('checkbox').check()
  await page.reload()
  await expect(guide.getByRole('checkbox')).toBeChecked()
  await button(/6. Test enquiry/).click()
  await expect(guide.getByText(/studio@example.test/)).toBeVisible()
  await guide.getByRole('checkbox').check()
  await button(/Check server health/).click()
  await expect(guide.getByText('Practice complete')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  expect(writes).toEqual([])
})

test('live setup offers the correct account and forms controls and reports unavailable health', async ({
  page,
}) => {
  const writes = await preview(page, 'live', false)
  const guide = page.getByRole('region', { name: 'Guided setup' })
  await expect(guide.getByRole('button', { name: 'Add business' })).toBeVisible()
  await guide.getByText('2. Channels').click()
  await expect(guide.getByRole('button', { name: 'Add account' })).toBeVisible()
  await guide.getByText('3. Website form').click()
  await expect(guide.getByRole('link', { name: 'Open Forms' })).toHaveAttribute('href', '/forms/')
  await guide.getByText('6. Test enquiry').click()
  await guide.getByText('Check server health').click()
  await expect(guide.getByText(/Health check unavailable/)).toBeVisible()
  await expect(guide.getByText('Owner checklist complete')).toHaveCount(0)
  expect(writes).toEqual([])
})

test('preparation mode blocks account changes and live form controls', async ({ page }) => {
  const writes = await preview(page, 'prepare')
  const guide = page.getByRole('region', { name: 'Guided setup' })
  await expect(guide.getByRole('textbox')).toHaveCount(0)
  await guide.getByText('2. Channels').click()
  await expect(guide.getByRole('button', { name: 'Add account' })).toHaveCount(0)
  await guide.getByText('3. Website form').click()
  await expect(guide.getByRole('link', { name: 'Open Forms' })).toHaveCount(0)
  await guide.getByText('5. Recovery').click()
  await expect(guide.getByRole('checkbox')).toHaveCount(0)
  expect(writes).toEqual([])
})

test('signing out clears only the setup data for this tab', async ({ page }) => {
  await preview(page, 'trial')
  await page.route('**/v1/logout', (route) => route.fulfill({ json: { ok: true } }))
  const guide = page.getByRole('region', { name: 'Guided setup' })
  await guide.getByLabel('Contact email').fill('owner@example.test')
  await guide.getByRole('button', { name: 'Save contact card' }).click()
  await page.evaluate(() => sessionStorage.setItem('keep', 'test'))
  const count = () =>
    page.evaluate(
      () => Object.keys(sessionStorage).filter((k) => k.startsWith('desk.setup.v1.')).length,
    )
  expect(await count()).toBeGreaterThan(0)
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Sign out', exact: true }).first().click(),
  ])
  expect(await count()).toBe(0)
  expect(await page.evaluate(() => sessionStorage.getItem('keep'))).toBe('test')
})
