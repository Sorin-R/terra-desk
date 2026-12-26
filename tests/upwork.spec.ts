import { test, expect } from '@playwright/test'
import { waitForBudget } from './request-budget.ts'
import type { UpworkItem } from '../packages/contracts/upwork.ts'

test('Upwork filters, assessments, refresh, privacy and small screens', async ({ page }) => {
  test.setTimeout(120000)
  await waitForBudget(page, 48, '/')
  const sample: UpworkItem = {
    id: '10000000-0000-4000-8000-000000000012',
    sender: 'upwork@t.upwork.com',
    subject: 'Interview invitation · Website for a pottery studio',
    body: 'Please build a booking website for our studio. <i>message</i>',
    received: '2026-12-25T12:30:00Z',
    held: false,
    state: 'qualified',
    category: 'lead',
    product: 'Web design',
    budget: '£2,500',
    score: 85,
    reviewed: false,
    reason: 'A client needs a booking website and has specified a budget.',
    evidence: 'Please build a booking website',
    next: 'Check the listing on Upwork.',
    skills: ['Buyer intent', 'Upwork opportunity fit'],
  }
  const other: UpworkItem = {
    ...sample,
    id: '10000000-0000-4000-8000-000000000013',
    subject: 'Weekly account summary',
    body: 'Monthly statement available.',
    held: true,
    state: 'other',
    category: 'admin',
    product: '',
    budget: '',
    score: 0,
    reason: 'An account update with no new project.',
    next: 'Check your account.',
    evidence: 'Monthly statement',
  }
  let failed = false
  const writes: string[] = []
  await page.route('https://api.github.com/**', (r) => r.abort())
  await page.route('**/v1/**', (r) => {
    const req = r.request(),
      url = new URL(req.url())
    if (req.method() !== 'GET') writes.push(url.pathname)
    if (url.pathname === '/v1/agent/upwork') {
      if (req.headers()['x-desk-business'] !== 'main') return r.fulfill({ status: 404 })
      if (failed) return r.fulfill({ status: 503, json: { error: 'private failure' } })
      const view = url.searchParams.get('view')
      return r.fulfill({
        json: {
          enabled: true,
          counts: { all: 2, qualified: 1, review: 0, other: 1, pending: 0 },
          page: 1,
          pages: 1,
          items: [sample, other].filter((i) => view === 'all' || view === i.state),
        },
      })
    }
    const fixtures: Record<string, unknown> = {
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
      '/v1/shadow': {
        online: true,
        status: 'online',
        entries: [],
        total: 0,
        qualified: 1,
        pendingByChannel: { email: 2, upwork: 1 },
        receivedByChannel: {
          email: { retained: 3 },
          upwork: { retained: 2 },
          quote: { retained: 1 },
        },
      },
      '/v1/mail': [],
      '/v1/inbox-filter/email/review': { items: [], total: 0 },
    }
    return r.fulfill({ headers: { 'x-desk-stage': 'live' }, json: fixtures[url.pathname] ?? null })
  })
  await page.goto('/#hostinger')
  const cards = page.getByRole('region', { name: 'Messages received', exact: true })
  const card = (name: string) => cards.getByRole('button', { name, exact: true })
  await expect(page.locator('.tabs')).not.toContainText('Upwork')
  await expect(card('All messages').locator('strong')).toHaveText('6')
  await expect(card('Email')).toContainText('1 to review')
  await expect(card('Upwork').locator('strong')).toHaveText('2')
  await expect(cards.locator('button[data-source=email]+button[data-source=upwork]')).toHaveCount(1)
  await card('Upwork').click()
  await expect(card('Upwork')).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/#hostinger$/)
  const tab = page.getByRole('region', { name: 'Upwork mail' })
  await expect(tab.getByText(other.subject)).toBeVisible()
  await tab.getByRole('button', { name: /Qualified 1/ }).click()
  await expect(tab.getByText(other.subject)).toHaveCount(0)
  await tab.getByText(sample.subject).click()
  await expect(tab.getByText(sample.body)).toBeVisible()
  await expect(tab.locator('i')).toHaveCount(0)
  await expect(tab).toContainText('Buyer intent')
  for (const width of [1400, 1150, 1024, 820, 375]) {
    await page.setViewportSize({ width, height: 860 })
    await expect
      .poll(() =>
        cards
          .locator('.inbox-sources button')
          .evaluateAll(
            (items) =>
              items.length === 9 && items.every((el) => el.scrollWidth <= el.clientWidth + 1),
          ),
      )
      .toBe(true)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      .toBe(true)
  }
  await tab.getByRole('button', { name: /Needs review/ }).click()
  await expect(tab).toContainText('No messages in this view')
  failed = true
  await tab.getByRole('button', { name: 'Refresh' }).click()
  await expect(tab.getByRole('alert')).toBeVisible()
  await expect(tab).not.toContainText('private failure')
  failed = false
  await card('Email').click()
  await expect(tab).toHaveCount(0)
  await expect(card('Email')).toHaveAttribute('aria-pressed', 'true')
  await card('Upwork').click()
  await expect(tab.getByText(sample.subject)).toBeVisible()
  await expect(tab).toContainText('Held by inbox filter')
  expect(writes).toEqual([])
  await page.evaluate(() =>
    sessionStorage.setItem('desk.activeBusiness', '10000000-0000-4000-8000-000000000001'),
  )
  await page.reload()
  await expect(page.locator('.tabs')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Upwork', exact: true })).toHaveCount(0)
  await expect(tab).toHaveCount(0)
})
