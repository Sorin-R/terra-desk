import { expect, test, type Page } from '@playwright/test'

async function mockWorkspace(page: Page) {
  await page.route('**/v1/**', (route) => {
    const resources: Record<string, unknown> = {
      '/v1/cases': {
        owner: 'Owner',
        shadow: true,
        cases: [],
        pending: 0,
        dead: 0,
        worker: true,
        mail: true,
      },
      '/v1/agent/accounts': { businesses: [{ id: 'main', name: 'Example' }], accounts: [] },
      '/v1/agent/sales': { deals: [], today: '2026-12-16' },
      '/v1/connections': [],
    }
    return route.fulfill({ json: resources[new URL(route.request().url()).pathname] ?? null })
  })
}

test('blocked browser storage keeps the workspace and display controls usable', async ({
  page,
}) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage'])
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException('Disabled', 'SecurityError')
        },
      })
  })
  await mockWorkspace(page)
  await page.goto('/#settings')
  const motion = page.getByRole('switch', { name: 'Motion' })
  await expect(motion).toHaveAttribute('aria-checked', 'true')
  await motion.click()
  await expect(motion).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByText(/Site storage is unavailable/)).toBeVisible()
  expect(errors).toEqual([])
})

test('failed clipboard access and invalid login responses give actionable errors', async ({
  page,
  baseURL,
}) => {
  test.skip(
    baseURL?.startsWith('https:') === true,
    'The local access command is only shown on HTTP',
  )
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: null }))
  await page.route('**/v1/**', (route) =>
    route.fulfill({ status: 401, contentType: 'text/plain', body: 'unavailable' }),
  )
  await page.goto('/')
  await page.locator('.command').click()
  await expect(page.getByText(/Copy the command manually/)).toBeVisible()
  await page.getByLabel('Access code').fill('123456')
  await page.getByRole('button', { name: 'Open desk' }).click()
  await expect(page.getByText(/Unexpected server response/)).toBeVisible()
})

test('stale clipboard reads cannot replace edits and malformed previews cannot be saved', async ({
  page,
}) => {
  await mockWorkspace(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        readText: () =>
          new Promise<string>((resolve) =>
            window.addEventListener('finish-paste', () => resolve('late fixture'), { once: true }),
          ),
      },
    })
  })
  await page.route('**/v1/connections', (route) =>
    route.fulfill({
      json: [{ id: 'github', saved: [], revision: 'sample', legacy: false, linked: false }],
    }),
  )
  await page.route('**/v1/connections/github/check', (route) => route.fulfill({ json: {} }))
  await page.goto('/#settings')
  await page.getByRole('button', { name: 'GitHub', exact: true }).click()
  await page.getByRole('button', { name: 'Paste Personal access token' }).click()
  const input = page.locator('#GITHUB_TOKEN')
  await input.fill('edited fixture')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-paste')))
  await page.getByRole('button', { name: 'Check format' }).click()
  await expect(page.getByText(/Could not verify the settings/)).toBeVisible()
  await expect(input).toHaveValue('edited fixture')
  await expect(page.getByRole('button', { name: 'Save to .env' })).toHaveCount(0)
})
