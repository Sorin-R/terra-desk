import { test, expect } from '@playwright/test'
import { waitForBudget } from './request-budget.ts'

test('Invoices and Stripe settings distinguish sandbox and live and show project payments', async ({
  page,
}) => {
  test.setTimeout(120000)
  await waitForBudget(page, 50, '/')
  const writes: string[] = []
  const profile = {
    mode: 'sandbox',
    connected: true,
    account: '123456',
    checked: '2026-12-21',
    lastEvent: '2026-12-23',
    clients: [
      { id: 'c', name: 'Example Studio', email: 'studio@example.test', stripe: 'cus_example' },
    ],
    projects: [{ id: 'p', client: 'c', name: 'Website build', total: 200000, stage: 'Accepted' }],
    bills: [
      {
        kind: 'invoice',
        type: 'Deposit',
        number: 'TD-0001',
        id: 'b',
        project: 'p',
        description: 'Studio booking site',
        status: 'paid',
        amount: 100000,
        paid: 100000,
        refunded: 0,
        charges: ['ch_fixture'],
        remaining: 0,
        created: 1796600000000,
        paidAt: 1796910000000,
        due: 1797390000000,
      },
      {
        kind: 'invoice',
        type: 'Milestone',
        number: 'TD-0002',
        id: 'm',
        project: 'p',
        description: 'Design review',
        status: 'open',
        amount: 30000,
        charges: [],
        remaining: 30000,
        paid: 0,
        refunded: 0,
        link: 'https://invoice.stripe.com/i/example',
        created: 1700000000000,
        due: 1700500000000,
      },
    ],
  }
  await page.route('https://api.github.com/**', (r) => r.abort())
  await page.route('**/v1/**', (r) => {
    const req = r.request(),
      { pathname } = new URL(req.url())
    if (req.method() !== 'GET') writes.push(pathname)
    const rows: Record<string, unknown> = {
      '/v1/cases': {
        shadow: true,
        owner: 'Owner',
        cases: [],
        pending: 0,
        dead: 0,
        mail: true,
        worker: true,
      },
      '/v1/agent/accounts': { businesses: [{ id: 'main', name: 'Studio' }], accounts: [] },
      '/v1/agent/sales': { deals: [], today: '2026-12-21' },
      '/v1/agent/billing/sandbox': profile,
      '/v1/agent/billing/live': {
        ...profile,
        mode: 'live',
        connected: false,
        account: '',
        clients: [],
        bills: [],
        projects: [],
      },
      '/v1/connections': [],
      '/v1/mail': [],
      '/v1/shadow': { online: true, entries: [], total: 0 },
    }
    return r.fulfill({ json: rows[pathname] ?? null, headers: { 'x-desk-stage': 'live' } })
  })
  await page.goto('/#invoices')
  const billing = page.locator('.billing')
  const button = (name: string) => billing.getByRole('button', { name, exact: true })
  await expect(billing.locator('.bill-row')).toHaveCount(2)
  await expect(billing.locator('.bill-stats')).toContainText('£1,000.00')
  await billing.getByText('Design review', { exact: false }).click()
  await expect(button('Copy payment link')).toBeVisible()
  await expect(button('Send invoice')).toHaveCount(0)
  await button('Clients').click()
  await expect(billing).toContainText('Outstanding £300.00')
  await button('Payment history').click()
  await expect(billing.locator('.bill-row')).toHaveCount(2)
  await button('Projects').click()
  await expect(billing).toContainText('Deposit paid')
  await expect(button('Complete project')).toBeDisabled()
  await button('Create invoice').click()
  await expect(billing.getByLabel('Unit price (£)')).toHaveValue('700.00')
  await billing.getByLabel('Unit price (£)').fill('750.00')
  await expect(button('Create invoice and payment link')).toBeDisabled()
  for (const width of [1440, 1150, 990, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 880 })
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      .toBe(true)
  }
  await button('Live').click()
  await expect(billing).toContainText('Not connected')
  await expect(billing).not.toContainText('studio@example.test')
  await expect(billing.getByLabel('Restricted live key')).toHaveAttribute('type', 'password')
  expect(writes).toEqual([])
})
