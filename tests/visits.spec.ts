import { test, expect } from '@playwright/test'
import { bookingPath } from '../packages/contracts/visits.ts'

test('private booking keeps contact details out of requests and confirms the chosen absolute time', async ({
  page,
}) => {
  const token = 'c'.repeat(64),
    at = Date.UTC(2038, 5, 3, 14)
  let booked = false,
    cancelled = false
  await page.route('**/v1/**', (route) => {
    const r = route.request()
    expect(new URL(r.url()).pathname).toBe(bookingPath)
    expect(r.headers().cookie).toBeUndefined()
    const a = r.postDataJSON()
    expect(a.token).toBe(token)
    if (a.op === 'book') {
      expect(a).toEqual({
        op: 'book',
        token,
        at,
        version: 1,
        zone: 'America/New_York',
        notify: true,
      })
      booked = true
    }
    if (a.op === 'cancel') {
      expect(a.version).toBe(2)
      cancelled = true
    }
    return route.fulfill({
      json: {
        version: booked ? 2 : 1,
        state: cancelled ? 'Cancelled' : booked ? 'Booked' : 'Invited',
        title: 'Survey',
        brand: 'Example Studio',
        times: booked ? [] : [at],
        at: booked ? at : null,
        zone: 'Europe/London',
        duration: 45,
        emailEnabled: true,
        notify: booked,
        unavailable: false,
        payment: '',
        link: '',
      },
    })
  })
  await page.setViewportSize({ width: 390, height: 890 })
  await page.goto('/booking.html#' + token)
  const submit = page.getByRole('button', { name: 'Confirm booking' })
  await expect(submit).toBeDisabled()
  await page.getByLabel('Show times in').selectOption('America/New_York')
  await page.getByRole('button', { name: '10:00' }).click()
  await page.getByLabel(/Email me/).check()
  await submit.click()
  await expect(page.getByText('Booking confirmed')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Cancel appointment' }).click()
  await expect(page.getByText('Appointment cancelled')).toBeVisible()
  await expect(submit).toHaveCount(0)
})
test('an incomplete link never calls the booking API', async ({ page }) => {
  let calls = 0
  await page.route('**/v1/**', (route) => {
    calls++
    return route.abort()
  })
  await page.goto('/booking.html#missing')
  await expect(page.getByRole('alert')).toContainText('complete invitation')
  expect(calls).toBe(0)
})
