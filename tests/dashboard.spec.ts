import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
test('Owner sign-in, queue detail, searches, narrow screen and logout', async ({
  page,
  request,
  baseURL,
}) => {
  // This flow captures both layouts and waits for two separate Docker intake jobs.
  test.setTimeout(120000)
  const messages: string[] = []
  page.on('pageerror', (error) => messages.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await page.screenshot({ path: 'test-results/login.png' })
  const code = execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'],
    { encoding: 'utf8' },
  ).trim()
  await page.getByLabel('Access code').fill(code)
  await page.getByRole('button', { name: 'Open desk' }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  expect(
    (
      await request.post('/v1/login', {
        data: { code },
        headers: { 'x-desk': '1', origin: baseURL! },
      })
    ).status(),
  ).toBe(401)
  await expect(page.getByText('Mailbox online')).toBeVisible()
  const tabs = page.locator('.tabs')
  const snap = async (name: string) => {
    await page.mouse.move(0, 0)
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})))
    })
    await page.screenshot({ path: 'test-results/' + name + '.png', fullPage: true })
  }
  await snap('today')
  await page.getByRole('button', { name: 'Day', exact: true }).click()
  await expect(page.locator('.big')).toContainText('Today')
  await page.getByRole('switch', { name: 'Show email share' }).click()
  await expect(page.locator('.gauge')).toContainText('Email')
  await page.getByRole('button', { name: 'Next enquiry' }).click()
  await expect(page.locator('.next')).toContainText('2 /')
  await page.getByRole('button', { name: 'Open enquiry' }).click()
  await expect(page.getByRole('article')).toBeVisible()
  await tabs.getByText('Reports').click()
  await snap('reports')
  await tabs.getByText('Contacts').click()
  await expect(page.locator('.table')).toContainText('James Patel')
  await snap('contacts')
  await page.getByRole('button', { name: 'Pipeline' }).click()
  await expect(page.locator('.lane')).toHaveCount(3)
  await snap('pipeline')
  await page.getByRole('button', { name: 'Services' }).click()
  await expect(page.locator('.tiles')).toContainText('Mobile app development')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('navigation').getByText('Email').click()
  await expect(page.getByRole('article')).toContainText('James Patel')
  await page.getByRole('navigation').getByText('All').click()
  await page.getByLabel('Search enquiries').fill('Orchard')
  await expect(page.getByRole('article')).toContainText('£8,000')
  await expect(page.locator('.review')).toContainText('Internal brief')
  if (process.env.CHECK_CLAUDE_SAMPLE === '1') {
    await expect(page.locator('.review')).toContainText('Claude')
    await expect(page.getByLabel('Reply body')).toHaveValue(/Android/i)
    await expect(page.getByLabel('Recipient', { exact: true })).toHaveValue('amelia@studio.example')
    await page.locator('article').evaluate((el) => {
      el.style.maxHeight = 'none'
    })
    await page.locator('.review').screenshot({ path: 'test-results/review.png' })
    await page.locator('article').evaluate((el) => {
      el.style.removeProperty('max-height')
    })
  }
  await page.getByLabel('Search enquiries').clear()
  await page.getByRole('heading', { name: 'Enquiries', exact: true }).click()
  await snap('inbox')
  await tabs.getByText('Overview').click()
  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await snap('overview-' + width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    )
  }
  await tabs.getByText('Enquiries').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('article')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await snap('mobile')
  if (process.env.COMPOSE_PROJECT_NAME?.startsWith('terra-test-')) {
    const rows = page.locator('.case')
    await expect(rows).toHaveCount(2)
    for (const [index, source] of ['Quote form', 'IMAP email'].entries()) {
      await page.getByRole('button', { name: 'Add sample' }).click()
      await page.locator('.popover').getByText(source).click()
      await expect(rows).toHaveCount(3 + index, { timeout: 16000 })
    }
  }
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  expect(messages).toEqual([])
})
