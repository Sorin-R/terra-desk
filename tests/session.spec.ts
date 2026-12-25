import { waitForBudget } from './request-budget.ts'
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('Remember this browser, revoke on sign-out and respect short sessions', async ({
  browser,
  page,
  baseURL,
}) => {
  const project = process.env.COMPOSE_PROJECT_NAME
  test.skip(
    !project?.startsWith('terra-test-pilot-') ||
      process.env.PILOT_TEST_PROJECT !== project ||
      baseURL !== 'http://127.0.0.1:14310' ||
      process.env.MAILPIT_PORT !== '18310',
    'Dedicated disposable project only',
  )
  test.setTimeout(150000)
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  const sql = (q: string) =>
    compose('exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'desk', '-At', '-c', q)
  const code = () => compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts')
  const remember = 'Keep me signed in for 30 days'
  const account = { name: 'Account', exact: true }
  const day = 86400
  await page.goto('/')
  await expect(page.getByLabel(remember)).toBeChecked()
  await page.getByLabel('Access code').fill(code())
  await page.getByRole('button', { name: 'Open desk' }).click()
  await page.getByRole('button', account).click()
  await expect(page.getByText('Signed in until', { exact: false })).toBeVisible()
  const storageState = await page.context().storageState()
  const cookie = storageState.cookies.find((c) => c.name === 'session')!
  expect(cookie.httpOnly).toBe(true)
  expect(cookie.sameSite).toBe('Strict')
  expect(cookie.expires - Date.now() / 1000).toBeGreaterThan(30 * day - 60)
  expect(cookie.expires - Date.now() / 1000).toBeLessThanOrEqual(30 * day + 5)
  await waitForBudget(page, 125)
  const restored = await browser.newContext({ storageState })
  try {
    const tab = await restored.newPage()
    await tab.goto(baseURL! + '/#hostinger')
    await tab.getByRole('button', account).click()
    await tab.locator('.popover').getByRole('button', { name: 'Sign out' }).click()
    await expect(tab.getByLabel('Access code')).toBeVisible()
    expect((await restored.cookies()).some((c) => c.name === 'session')).toBe(false)
  } finally {
    await restored.close()
  }
  // The original browser still has the old cookie. Server revocation must cover it too.
  expect((await page.request.get('/v1/cases')).status()).toBe(401)
  await page.reload()
  await page.getByLabel(remember).uncheck()
  await page.getByLabel('Access code').fill(code())
  await page.getByRole('button', { name: 'Open desk' }).click()
  await page.getByRole('button', account).click()
  const short = await page.context().storageState()
  const ttl = short.cookies.find((c) => c.name === 'session')!.expires - Date.now() / 1000
  expect(ttl).toBeGreaterThan(3500)
  expect(ttl).toBeLessThanOrEqual(3605)
  expect((await page.request.post('/v1/session/remember', { data: {} })).status()).toBe(403)
  // Track this session's original timestamp across cookie rotation.
  const signedIn = sql(
    'SELECT extract(epoch FROM authenticated_at) FROM sessions WHERE NOT remembered',
  )
  expect(signedIn).toMatch(/^\d+(\.\d+)?$/)
  await page.getByRole('button', { name: remember }).click()
  await expect(page.getByText('Signed in until', { exact: false })).toBeVisible()
  expect(
    sql(
      `SELECT count(*) FROM sessions WHERE remembered AND extract(epoch FROM authenticated_at)=${signedIn} AND expires>now()+interval '29 days'`,
    ),
  ).toBe('1')
  const stale = await browser.newContext({ storageState: short })
  try {
    expect((await stale.request.get(baseURL! + '/v1/cases')).status()).toBe(401)
  } finally {
    await stale.close()
  }
  expect(
    (await page.context().cookies()).find((c) => c.name === 'session')!.expires - Date.now() / 1000,
  ).toBeGreaterThan(30 * day - 60)
  sql(
    `UPDATE sessions SET expires=now()-interval '1 minute' WHERE extract(epoch FROM authenticated_at)=${signedIn}`,
  )
  await page.reload()
  await expect(page.getByLabel('Access code')).toBeVisible()
})
