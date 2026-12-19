import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { Today } from '../packages/contracts/index.ts'
import type { Review } from '../packages/contracts/review.ts'

test('Review, reject, revise, accept into CRM and approve exactly one copy to Mailpit', async ({
  page,
  baseURL,
  request,
}) => {
  test.skip(
    !process.env.COMPOSE_PROJECT_NAME?.startsWith('terra-test-') ||
      process.env.DESK_PORT !== '14311',
    'Disposable workspace only',
  )
  test.setTimeout(65000)
  const sink = 'http://127.0.0.1:' + process.env.MAILPIT_PORT + '/api/v1/'
  const inbox = async () => (await request.get(sink + 'messages')).json()
  const code = execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'],
    { encoding: 'utf8' },
  ).trim()
  await page.goto('/')
  await page.getByLabel('Access code').fill(code)
  await page.getByRole('button', { name: 'Open desk' }).click()
  await page.locator('.tabs').getByText('Enquiries').click()
  const cases: Today = await (await page.request.get('/v1/cases')).json()
  const item = cases.cases.find((c) => c.source === 'form')!
  const review = async (): Promise<Review> =>
    (await page.request.get('/v1/cases/' + item.id)).json()
  const initial = await review()
  expect(initial.state).toBe('ready')
  const decision = '/v1/approvals/' + item.id + '/decision'
  const headers = (id: string) => ({ origin: baseURL!, 'x-desk': '1', 'idempotency-key': id })
  const post = (data: object, key: string = randomUUID()) =>
    page.request.post(decision, { headers: headers(key), data })
  const old = { action: 'approve', hash: initial.drafts[0]!.digest, recipient: item.info.email }
  expect(
    (await request.post(decision, { headers: headers(randomUUID()), data: old })).status(),
  ).toBe(401)
  expect((await post({ ...old, recipient: 'wrong@example.test' })).status()).toBe(422)
  expect((await post({ ...old, action: 'reject' })).status()).toBe(422)
  await page.getByLabel('Search enquiries').fill('Orchard')
  await page.locator('.case').first().click()
  const pane = page.locator('.review')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(pane).toContainText('Local rules')
  await expect(pane).toContainText('Review pricing for this service')
  await expect(button('Approve to Mailpit')).toBeDisabled()
  await button('Reject').click()
  await page.getByLabel('Reason for rejection').fill('Ask about class sizes')
  await button('Confirm rejection').click()
  await expect(pane).toContainText('Rejected ·')
  expect((await post(old)).status()).toBe(409)
  expect((await inbox()).total).toBe(0)
  const body = 'Hello Amelia,\n\nHow many people can book each class?\n\nExample Studio'
  await page.getByLabel('Reply body').fill(body)
  await button('Save revision').click()
  await expect(pane).toContainText('Reply · v2')
  await expect(pane).toContainText('Last rejection · Ask about class sizes')
  expect((await post(old)).status()).toBe(412)
  const current = await review()
  expect(current.drafts).toHaveLength(2)
  const approval = { ...old, hash: current.drafts[0]!.digest }
  const verify = page.getByLabel('I confirm the recipient')
  await verify.check()
  await button('Accept into CRM').click()
  await expect(pane).toContainText('Accepted into CRM')
  expect((await inbox()).total).toBe(0)
  await expect(verify).not.toBeChecked()
  await verify.check()
  const posted = page.waitForRequest((req) => req.url().endsWith(decision))
  await button('Approve to Mailpit').click()
  const key = (await posted).headers()['idempotency-key']!
  await expect(pane).toContainText('Captured by Mailpit', { timeout: 16000 })
  expect(await (await post(approval, key)).json()).toMatchObject({ replay: true })
  expect((await post(approval)).status()).toBe(409)
  expect((await post({ ...approval, action: 'reject', reason: 'Changed' }, key)).status()).toBe(409)
  await expect(page.getByLabel('Reply body')).toBeDisabled()
  await pane.getByText('Revision history', { exact: false }).click()
  await expect(pane).toContainText('Changed · body')
  const mail = await inbox()
  expect(mail.total).toBe(1)
  const message = await (await request.get(sink + 'message/' + mail.messages[0].ID)).json()
  expect(message.To[0].Address).toBe(item.info.email)
  expect(message.Text.replaceAll('\r', '').trim()).toBe(body)
  expect(message.Subject).toBe(initial.drafts[0]!.subject)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.locator('.page-title').getByText('CRM').click()
  await expect(page.locator('.ledger')).toContainText('Arrange discovery call')
  await expect(page.locator('.ledger button')).toHaveCount(1)
  await page.locator('.page-title').getByText('Usage').click()
  await expect(page.locator('.ledger')).toContainText('Recorded cost · $0.00000')
  expect((await inbox()).total).toBe(1)
})
