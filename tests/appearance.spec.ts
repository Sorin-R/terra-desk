import { test, expect } from '@playwright/test'

test('Appearance previews, persists locally and resets without contacting a provider', async ({
  page,
}) => {
  const writes: string[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/v1/**', (route) => {
    const request = route.request()
    if (request.method() !== 'GET') writes.push(request.url())
    const data: Record<string, unknown> = {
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
      '/v1/agent/sales': { deals: [], today: '2026-12-16' },
      '/v1/shadow': {
        online: true,
        status: 'online',
        entries: [],
        total: 0,
        qualified: 0,
        pendingByChannel: {},
        receivedByChannel: {},
      },
      '/v1/mail': [],
      '/v1/connections': [],
    }
    return route.fulfill({ json: data[new URL(request.url()).pathname] ?? null })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const open = () => page.locator('header').getByRole('button', { name: 'Appearance' }).click()
  const modal = page.getByRole('dialog', { name: 'Appearance' })
  const html = page.locator('html')
  const slider = modal.getByRole('slider', { name: 'Glass transparency' })
  const shell = page.locator('.shell')
  const preview = modal.locator('.look-preview > div')
  await page.goto('/#hostinger')
  await expect(html).toHaveAttribute('data-mode', 'dark')
  await open()
  await expect(slider).toHaveValue('50')
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', '100%')
  await expect(shell).toHaveCSS('background-color', /\/ 0\)$/)
  await expect(shell).toHaveCSS('opacity', '1')
  await expect(preview).toHaveCSS('background-color', /\/ 0\)$/)
  await slider.press('Home')
  await expect(slider).toHaveValue('0')
  await expect(shell).toHaveCSS('background-color', /^color\(srgb [^/]+\)$/)
  await button('Light').click()
  await button('Lagoon').click()
  await button('Violet glass').click()
  await expect(html).toHaveAttribute('data-mode', 'light')
  await expect(html).toHaveAttribute('data-wallpaper', 'Lagoon')
  await expect(page.locator('.shell')).toHaveCSS('backdrop-filter', /blur/)
  await page.keyboard.press('Escape')
  await expect(html).toHaveAttribute('data-mode', 'dark')
  await expect(html).toHaveAttribute('data-wallpaper', 'Neural')
  await expect(html).toHaveCSS('--desk-glass-opacity', '50%')
  await open()
  await button('Light').click()
  await expect(slider).toHaveValue('13')
  await button('Aurora').click()
  await slider.fill('65')
  await expect(modal.getByText('65%')).toBeVisible()
  await expect(shell).toHaveCSS('background-color', /\/ 0.35\)$/)
  await expect(preview).toHaveCSS('background-color', /\/ 0.35\)$/)
  await page.getByLabel('Custom glass colour').fill('#387834')
  await button('Save').click()
  await page.reload()
  await expect(html).toHaveAttribute('data-mode', 'light')
  await expect(html).toHaveAttribute('data-wallpaper', 'Aurora')
  await expect(html).toHaveCSS('--desk-tint', '#387834')
  await page.setViewportSize({ width: 360, height: 700 })
  await open()
  await expect(slider).toHaveValue('65')
  await expect(slider).toBeInViewport()
  const input = page.getByLabel('Choose background image')
  await input.setInputFiles({
    name: 'invalid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('broken'),
  })
  await expect(modal.getByRole('alert')).toBeVisible()
  await input.setInputFiles('apps/dashboard/neural.png')
  await expect(html).toHaveAttribute('data-wallpaper', 'Photo')
  await expect(modal.getByRole('alert')).toHaveCount(0)
  await expect(modal).toBeInViewport({ ratio: 0.97 })
  await button('Save').click()
  await page.reload()
  await expect(html).toHaveAttribute('data-wallpaper', 'Photo')
  expect(
    await html.evaluate((el) =>
      el.style.getPropertyValue('--desk-photo').includes('data:image/jpeg;'),
    ),
  ).toBeTruthy()
  await open()
  await expect(slider).toHaveValue('65')
  await button('Reset').click()
  await expect(slider).toHaveValue('50')
  await button('Cancel').click()
  await expect(html).toHaveCSS('--desk-glass-opacity', '35%')
  await expect(html).toHaveAttribute('data-wallpaper', 'Photo')
  await open()
  await button('Reset').click()
  await button('Save').click()
  await page.reload()
  await expect(html).toHaveAttribute('data-mode', 'dark')
  await expect(html).toHaveAttribute('data-wallpaper', 'Neural')
  expect(
    await page.evaluate(() => localStorage.getItem('desk.appearance.v1')?.includes('data:image')),
  ).toBeFalsy()
  await expect(html).toHaveCSS('--desk-glass-opacity', '50%')
  await page.goto('/#settings')
  await page.locator('.view').getByRole('button', { name: 'Appearance', exact: true }).click()
  await button('Light').click()
  await button('Sunset').click()
  await button('Save').click()
  await expect(html).toHaveAttribute('data-wallpaper', 'Sunset')
  await expect(html).toHaveAttribute('data-mode', 'light')
  expect(writes).toEqual([])
  expect(errors).toEqual([])
})
