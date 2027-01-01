import { test, expect } from '@playwright/test'
import { responsePath } from '../packages/contracts/quotes.ts'

test('a signed-out customer sees only one offer and must confirm again after changing extras', async ({
  page,
}) => {
  const api: string[] = []
  const token = 'a'.repeat(64)
  let accepted = false
  await page.route('**/v1/**', (route) => {
    const request = route.request()
    api.push(new URL(request.url()).pathname)
    const a = request.postDataJSON()
    expect(a.token).toBe(token)
    expect(request.headers().cookie).toBeUndefined()
    if (a.op === 'accept') {
      expect(a).toEqual({
        op: 'accept',
        name: 'Robin',
        extras: ['ai'],
        confirmed: true,
        total: 145000,
        token,
      })
      accepted = true
    }
    return route.fulfill({
      json: {
        ref: 'Q-DEMO',
        version: 2,
        title: 'New website',
        recipient: 'Robin',
        brand: 'Northlight Studio',
        card: { logo: '', email: '', phone: '' },
        scope: '<b>Examples</b>',
        expires: '2030-03-31',
        lines: [
          { product: 'web', name: 'Website', quantity: 1, unit: 120000, optional: false },
          { product: 'ai', name: 'Assistant', quantity: 1, unit: 25000, optional: true },
        ],
        status: accepted ? 'Accepted' : 'Approved',
        selected: accepted ? ['ai'] : [],
        deposit: null,
        link: '',
      },
    })
  })
  await page.setViewportSize({ width: 390, height: 920 })
  await page.goto('/quote.html#' + token)
  await expect(page.getByText('<b>Examples</b>')).toBeVisible()
  await page.getByLabel('Full name').fill('Robin')
  await page.getByLabel(/I confirm/).check()
  await page.getByLabel(/Assistant/).check()
  const submit = page.getByRole('button', { name: 'Accept quote' })
  await expect(submit).toBeDisabled()
  await expect(page.getByText('£1,450.00', { exact: true })).toBeVisible()
  await page.getByLabel(/I confirm/).check()
  await submit.click()
  await expect(page.getByText('Quote accepted')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Quote accepted')).toBeVisible()
  await expect(submit).toHaveCount(0)
  expect(api).toEqual([responsePath, responsePath, responsePath])
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0)
})
