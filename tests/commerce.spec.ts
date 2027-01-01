import { test, expect } from '@playwright/test'
import { commercePath } from '../packages/contracts/commerce.ts'
import type { Commerce } from '../packages/contracts/commerce.ts'
const data: Commerce = {
  people: [{ name: 'Casey', email: 'casey@example.org', id: 'abc' }],
  cases: [],
  policy: null,
  shop: 'oak-market',
  subscriptions: [],
  history: [],
}
test('owners can export separate books, view an order and dismiss a one-time credential', async ({
  page,
}) => {
  const ops: string[] = []
  await page.route('https://api.github.com/**', (r) => r.abort())
  await page.route('**/v1/**', (r) => {
    const req = r.request(),
      p = new URL(req.url()).pathname
    if (p === '/v1/cases')
      return r.fulfill({
        json: {
          owner: 'Owner',
          cases: [],
          shadow: true,
          dead: 0,
          pending: 0,
          worker: true,
          mail: true,
        },
      })
    if (p === '/v1/agent/accounts')
      return r.fulfill({ json: { businesses: [{ id: 'main', name: 'Studio' }], accounts: [] } })
    if (p !== commercePath) return r.fulfill({ json: {} })
    if (req.method() === 'GET') return r.fulfill({ json: data })
    const a = req.postDataJSON()
    ops.push(a.op)
    if (a.op === 'ledger')
      return r.fulfill({
        json: {
          books: {
            mode: a.period.mode,
            issues: [],
            rows: [
              {
                kind: 'Invoice',
                invoice: 'i1',
                number: '100',
                date: '2026-01-10',
                reference: 'in_1',
                currency: 'EUR',
                amount: 4000,
                customer: 'c1',
                tax: 0,
                status: 'paid',
              },
            ],
            totals: ['GBP', 'EUR'].map((currency) => ({
              currency,
              net: 4000,
              paid: 4000,
              invoiced: 4000,
              fees: 0,
              refunded: 0,
            })),
          },
        },
      })
    if (a.op === 'lookup')
      return r.fulfill({
        json: {
          order: {
            id: 'a',
            number: '#455',
            order: '123',
            shop: 'oak-market',
            payment: 'PAID',
            status: 'FULFILLED',
            items: [{ name: 'Tray', quantity: 1, id: '2' }],
            shipments: [],
          },
        },
      })
    if (a.op === 'subscribe')
      return r.fulfill({ json: { id: 'one', signing: 'fixture', token: 'sample' } })
    return r.fulfill({ json: {} })
  })
  await page.goto('/#commerce')
  const panel = page.getByRole('region', { name: 'Commerce' })
  const click = (name: string) => panel.getByRole('button', { name, exact: true }).click()
  await click('Load period')
  await expect(panel).toContainText('€40.00')
  await expect(panel).toContainText('£40.00')
  const download = page.waitForEvent('download')
  await click('Download CSV')
  expect((await download).suggestedFilename()).toMatch(/^desk-sandbox-.*\.csv$/)
  await click('Shopify')
  await panel.getByLabel('Desk contact').selectOption('abc')
  await panel.getByLabel('Shopify order ID').fill('123')
  await click('Look up order')
  await expect(panel.getByRole('link', { name: /Original order/ })).toHaveAttribute(
    'href',
    'https://admin.shopify.com/store/oak-market/orders/123',
  )
  await panel.getByLabel('Reason').fill('Wrong size')
  await panel.getByLabel('Evidence or ticket reference').fill('Ticket 123')
  await click('Create case for review')
  await click('Integrations')
  await panel.getByLabel('Connection name').fill('Local')
  await panel.getByLabel('Tasks', { exact: true }).check()
  await panel.getByLabel(/I authorise/).check()
  await click('Create subscription')
  await expect(panel.getByLabel('API token')).toHaveAttribute('type', 'password')
  await click('Dismiss credentials')
  await expect(panel.getByLabel('API token')).toHaveCount(0)
  expect(ops).toEqual(['ledger', 'lookup', 'return', 'subscribe'])
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 870 })
    for (const name of ['Bookkeeping', 'Shopify', 'Returns', 'Integrations']) {
      await click(name)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + ' ' + width,
      ).toBe(true)
    }
  }
})

test('changing portal language retains the original message and unsent follow-up', async ({
  page,
}) => {
  await page.route('**/v1/**', (r) =>
    r.fulfill({
      json: {
        business: 'Studio',
        name: 'Casey',
        items: [],
        tickets: [
          {
            id: 'test',
            title: 'Delivery',
            closed: null,
            events: [{ type: 'Reply', text: 'Original message', at: Date.now() }],
          },
        ],
      },
    }),
  )
  await page.setViewportSize({ width: 320, height: 860 })
  await page.goto('/portal.html#' + 'c'.repeat(64))
  const lang = page.getByLabel(/Language · Langue/)
  await lang.selectOption('fr-FR')
  await page.getByLabel('Code d’accès').fill('A'.repeat(16))
  await page.getByRole('button', { name: 'Ouvrir le portail' }).click()
  await page.getByRole('button', { name: 'Demandes d’assistance' }).click()
  await page.getByLabel('Suite de la demande').fill('Mon message')
  await lang.selectOption('ro-RO')
  await expect(page.getByLabel('Mesaj suplimentar')).toHaveValue('Mon message')
  await expect(page.getByText('Original message')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Trimite solicitarea' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
