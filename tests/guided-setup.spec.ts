import { test, expect, type Page } from '@playwright/test'
import { waitForBudget } from './request-budget.ts'

async function preview(page: Page, mode: 'trial' | 'live' | 'prepare', healthy = true) {
  // The real trial serves dashboard assets under the same limit as API requests.
  test.setTimeout(110000)
  await waitForBudget(page, 65, '/')
  const writes: string[] = []
  let saved = {
    name: 'Workshop',
    days: 3,
    card: { email: '', phone: '', logo: '' },
    step: 0,
    revision: 0,
    settingsRevision: 0,
    checked: [],
    finished: false,
  }
  const readiness = { channels: 1, mailbox: true, form: false }
  await page.route('**/v1/**', (route) => {
    if (route.request().method() !== 'GET') writes.push(route.request().url())
    const headers: Record<string, string> =
      mode === 'trial' ? { 'x-desk-trial': '1' } : { 'x-desk-stage': mode }
    if (new URL(route.request().url()).pathname === '/v1/agent/setup') {
      if (mode !== 'live') return route.fulfill({ status: 403, json: { error: 'paused' } })
      if (route.request().method() === 'POST') {
        saved = { ...route.request().postDataJSON(), revision: saved.revision + 1 }
        return route.fulfill({
          headers,
          json: { revision: saved.revision, settingsRevision: saved.settingsRevision, readiness },
        })
      }
      return route.fulfill({ headers, json: { ...saved, readiness } })
    }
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
  await button(/Finish practice/).click()
  await page.reload()
  await expect(guide.getByText('Practice complete')).toBeVisible()
  await expect(button(/Finish practice/)).toHaveCount(0)
  await button(/4. Sales/).click()
  await button(/6. Test enquiry/).click()
  await expect(guide.getByText('Practice complete')).toBeVisible()
  await button(/4. Sales/).click()
  await guide.getByRole('checkbox').uncheck()
  await page.reload()
  await expect(guide.getByRole('checkbox')).not.toBeChecked()
  await button(/6. Test enquiry/).click()
  await expect(button(/Finish practice/)).toBeDisabled()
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
  expect(writes.every((u) => u.endsWith('/v1/agent/setup'))).toBe(true)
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

test('owner saves a logo, completes all checks and resumes without sending', async ({ page }) => {
  const writes = await preview(page, 'live')
  const guide = page.getByRole('region', { name: 'Guided setup' })
  const next = () => guide.getByRole('button', { name: 'Next' }).click()
  await guide.getByLabel('Contact email').fill('owner@example.test')
  await guide
    .getByLabel(/Logo \(/)
    .setInputFiles({
      name: 'mark.png',
      mimeType: 'image/png',
      buffer: await page.screenshot({clip:{x:0,y:0,width:80,height:80}}),
    })
  await expect(guide.getByRole('img', { name: 'Business logo' })).toBeVisible()
  await next()
  await guide.getByLabel(/I checked my chosen/).check()
  await next()
  await expect(guide.getByLabel('I tested my connected form.')).toBeDisabled()
  await guide.getByLabel('I do not need a website form.').check()
  await next()
  await guide.getByLabel(/Default reminder/).fill('4')
  await guide.getByLabel(/I reviewed/).check()
  await next()
  await guide.getByLabel(/I checked recovery/).check()
  await next()
  const finish = guide.getByRole('button', { name: 'Finish setup' })
  await expect(finish).toBeDisabled()
  await guide.getByLabel(/I verified an enquiry/).check()
  await guide.getByRole('button', { name: 'Check server health' }).click()
  await finish.click()
  await expect(guide.getByText('Setup complete')).toBeVisible()
  await page.reload()
  await expect(guide.getByText('Setup complete')).toBeVisible()
  await expect(guide.getByText('owner@example.test')).toBeVisible()
  await guide.getByRole('button', { name: /4. Sales/ }).click()
  await guide.getByRole('button', { name: /6. Test enquiry/ }).click()
  await expect(guide.getByText('Setup complete')).toBeVisible()
  expect(writes.length).toBe(6)
  expect(writes.every((v) => v.endsWith('/v1/agent/setup'))).toBe(true)
})
test('stale updates require an explicit reload and failed writes retain edits', async ({
  page,
}) => {
  await preview(page, 'live')
  const guide = page.getByRole('region', { name: 'Guided setup' })
  const input = guide.getByLabel('Contact email')
  let conflicts = false
  await page.route('**/v1/agent/setup', (route) =>
    route.request().method() === 'GET'
      ? route.fallback()
      : conflicts
        ? route.fulfill({ status: 409, json: { error: 'Setup changed in another tab.' } })
        : route.abort(),
  )
  await input.fill('studio@example.test')
  await guide.getByText('Save profile').click()
  await expect(guide.getByRole('alert')).toContainText('Save not confirmed')
  await expect(input).toHaveValue('studio@example.test')
  conflicts = true
  await guide.getByText('Save profile').click()
  await expect(guide.getByRole('alert')).toContainText('another tab')
  await expect(guide.getByRole('button',{name:'Next'})).toBeDisabled()
  await guide.getByText('Reload saved version').click()
  await expect(input).toHaveValue('')
})
test('a damaged logo and a blocked storage area leave practice usable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw Error('disabled')
      },
    })
  })
  await preview(page, 'trial')
  const guide = page.getByRole('region', { name: 'Guided setup' })
  await guide
    .getByLabel(/Logo \(/)
    .setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not a PNG') })
  await expect(guide.getByRole('alert')).toContainText('readable')
  await guide.getByLabel('Business phone').fill('020 7946 0101')
  await guide.getByRole('button', { name: 'Next' }).click()
  await expect(guide.getByText(/Browser storage is unavailable/)).toBeVisible()
  await expect(guide.getByRole('heading', { name: 'Channels' })).toBeVisible()
})

test('a failed background refresh preserves owner edits but an expired session clears the workspace', async ({page})=>{
  await preview(page,'live')
  const email=page.getByLabel('Contact email')
  await email.fill('unsaved@example.test')
  let status=429
  await page.route('**/v1/cases',route=>route.fulfill({status,json:{error:'Unavailable'}}))
  await expect(page.getByText(/Refresh interrupted/)).toBeVisible({timeout:15000})
  await expect(email).toHaveValue('unsaved@example.test')
  status=401
  await page.getByRole('button',{name:'Retry refresh'}).click()
  await expect(email).toHaveCount(0)
  await expect(page.getByRole('region',{name:'Guided setup'})).toHaveCount(0)
})
