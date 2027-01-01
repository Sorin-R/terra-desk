import { test, expect } from '@playwright/test'
import { portalPath } from '../packages/contracts/support.ts'
test('client access needs the separate code, shares no cookies, and locks after use', async ({
  page,
}) => {
  const token = 'a'.repeat(64),
    code = 'X'.repeat(16),
    calls: string[] = []
  await page.route('**/v1/**', (r) => {
    const req = r.request(),
      a = req.postDataJSON()
    expect(new URL(req.url()).pathname).toBe(portalPath)
    expect(req.headers().cookie).toBeUndefined()
    expect(req.url()).not.toContain(token)
    expect(a.token).toBe(token)
    expect(a.code).toBe(code)
    calls.push(a.op)
    if (a.op === 'create') {
      expect(a.item).toBe('b'.repeat(64))
      expect(a.text).toBe('Please move the visit')
    }
    return r.fulfill({
      json: {
        business: 'Rose Court',
        name: 'Robin',
        items: [{ kind: 'Booking', label: 'Inspection', detail: 'Thursday', key: 'b'.repeat(64) }],
        tickets: [],
      },
    })
  })
  await page.setViewportSize({ width: 390, height: 880 })
  await page.goto('/portal.html#' + token)
  await expect(page.getByRole('button', { name: 'Open portal' })).toBeVisible()
  expect(calls).toHaveLength(0)
  await page.getByLabel('Access code').fill(code)
  await page.getByRole('button', { name: 'Open portal' }).click()
  await page.getByText('Welcome, Robin').waitFor()
  await page.getByRole('button', { name: 'Request a change' }).click()
  await page.getByLabel('Message').fill('Please move the visit')
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByRole('status')).toContainText('Message received')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Lock portal' }).click()
  await expect(page.getByText('Welcome, Robin')).toHaveCount(0)
  await expect(page.getByLabel('Access code')).toHaveValue('')
  expect(calls).toEqual(['view', 'create'])
})
test('revocation during refresh clears previously displayed client content', async ({ page }) => {
  let calls = 0
  await page.route('**/v1/**', (r) =>
    ++calls === 1
      ? r.fulfill({ json: { name: 'Taylor', business: 'Company', items: [], tickets: [] } })
      : r.fulfill({ status: 403, json: { error: 'Invitation revoked' } }),
  )
  await page.goto('/portal.html#' + 'd'.repeat(64))
  await page.getByLabel('Access code').fill('A'.repeat(16))
  await page.getByRole('button', { name: 'Open portal' }).click()
  await expect(page.getByText('Welcome, Taylor')).toBeVisible()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('alert')).toContainText('Invitation revoked')
  await expect(page.getByText('Welcome, Taylor')).toHaveCount(0)
})
