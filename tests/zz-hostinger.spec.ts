import { waitForBudget } from './request-budget.ts'
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
test('Read-only Hostinger review with isolated GreenMail and no dispatch', async ({
  page,
  request,
  baseURL,
}) => {
  test.skip(
    !process.env.COMPOSE_PROJECT_NAME?.startsWith('terra-test-') ||
      process.env.DESK_PORT !== '14310' ||
      process.env.PILOT_TEST_PROJECT !== process.env.COMPOSE_PROJECT_NAME,
    'Disposable stack only',
  )
  test.setTimeout(420000)
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  console.log(compose('run', '--rm', '--no-deps', '-T', 'shadow-test'))
  expect((await request.get('/v1/shadow')).status()).toBe(401)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await page
    .getByLabel('Access code')
    .fill(compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await page.locator('.tabs').getByText('Enquiries').click()
  await button('Hostinger').click()
  await expect(button('Qualified')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.ledger')).toContainText('No qualified leads yet')
  await button('All messages').click()
  await expect(page.locator('.ledger button')).toHaveCount(1)
  const report = await (await page.request.get('/v1/shadow')).json()
  const id = report.entries[0].id
  expect(report.counts.unread).toBe(1)
  expect(report.receivedByChannel.email.retained).toBe(1)
  expect((await request.get('/v1/shadow/metrics')).status()).toBe(401)
  await expect(page.locator('.ledger button')).toHaveAttribute('data-unread', 'true')
  await button('Unread').click()
  await expect(page.locator('.ledger button')).toHaveCount(1)
  await page.locator('.ledger button').click()
  await button('Mark as unread').click()
  await expect(button('Mark as read')).toBeEnabled()
  // Leave room for the full workspace reload and the next review in this request window.
  await waitForBudget(page, 140)
  await page.reload()
  await expect(button('Qualified')).toHaveAttribute('aria-pressed', 'true')
  await button('All messages').click()
  await expect(page.locator('.ledger button')).toHaveAttribute('data-unread', 'true')
  const headers = { 'idempotency-key': randomUUID(), 'x-desk': '1', origin: baseURL! }
  expect(
    (
      await page.request.post('/v1/approvals/' + id + '/decision', {
        headers,
        data: { action: 'approve', hash: '0'.repeat(64), recipient: 'test@example.test' },
      })
    ).status(),
  ).toBe(404)
  expect(
    (
      await page.request.post('/v1/shadow/' + id + '/review', {
        headers,
        data: { action: 'approve', note: 'test', body: '', version: 0 },
      })
    ).status(),
  ).toBe(422)
  await page.locator('.ledger button').click()
  await expect(page.getByLabel('Local draft')).toHaveValue(/website/)
  await expect(button('Approve to Mailpit')).toHaveCount(0)
  await expect(button('Accept into CRM')).toHaveCount(0)
  console.log(
    compose('run', '--rm', '--no-deps', '-T', 'shadow-test', 'scripts/check-shadow.ts', '--burst'),
  )
  await page.getByLabel('Local draft').fill('Thank you for the website enquiry.')
  await expect(button('Mark as unread')).toBeEnabled()
  const burst = await (await page.request.get('/v1/shadow')).json()
  expect(burst.total).toBe(28)
  expect(burst.counts.unread).toBe(27)
  expect(burst.receivedByChannel.email.retained).toBe(29)
  expect(burst.receivedByChannel.quote.retained).toBe(2)
  await expect(page.getByLabel('Local draft')).toHaveValue('Thank you for the website enquiry.')
  await page.getByLabel('Review note').fill('Shortened the test reply.')
  await button('Save correction').click()
  await expect(page.getByText(/· corrected/)).toBeVisible()
  await page.getByLabel('Review note').fill('Manual response recorded on test data only.')
  await page.getByLabel('I have already replied in Hostinger').check()
  await button('Record manual reply').click()
  await expect(page.getByText('Manual reply recorded')).toBeVisible()
  await waitForBudget(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Back to Inbox').click()
  await expect(page.locator('.ledger button')).toHaveCount(25)
  page.on('dialog', (d) => d.accept())
  const needs = page.getByRole('button', { name: /Needs review/ })
  const queue = page.locator('.wa-review')
  await button('Email').click()
  await needs.click()
  await expect(queue).toHaveCount(2)
  await queue
    .filter({ hasText: 'Happy birthday mum' })
    .getByRole('button', { name: 'Discard' })
    .click()
  await expect(queue).toHaveCount(1)
  await expect(queue).toContainText('Large attachment')
  await button('Move to inbox').click()
  await expect(queue).toHaveCount(0)
  await button('Quote Forms').click()
  await needs.click()
  await expect(queue).toContainText('6 weeks')
  await expect(queue.getByRole('button', { name: 'Approve customer' })).toHaveCount(0)
  await button('Move to inbox').click()
  await expect(queue).toHaveCount(0)
  await button('All messages').click()
  await expect(page.locator('.ledger button')).toHaveCount(25)
  const list = await (await page.request.get('/v1/shadow')).json()
  expect(list.receivedByChannel.email.retained).toBe(28)
  expect(list.receivedByChannel.quote.retained).toBe(2)
  expect(JSON.stringify(list)).not.toContain('GBP 3000')
  const form = list.entries.find(
    (entry: { quoteForm: boolean }) => entry.quoteForm && !('eligible' in entry && entry.eligible),
  )
  expect(form.sender).toBe('no-reply@example.test')
  await page.locator('.ledger button').filter({ hasText: 'Get a Quote' }).click()
  await expect(page.locator('.body')).toContainText('6 weeks')
  await expect(button('Preview reply')).toHaveCount(0)
  expect(
    (
      await page.request.post('/v1/shadow/' + form.id + '/preview', {
        headers,
        data: { body: 'Thanks for contacting us.', version: 0 },
      })
    ).status(),
  ).toBe(403)
  await button('Back to Inbox').click()
  await button('Quote Forms').click()
  await expect(page.locator('.ledger button')).toHaveCount(2)
  await button('Drafts').click()
  await expect(page.locator('.ledger button')).toHaveCount(1)
  await page.locator('.ledger button').click()
  await expect(page.locator('.quote-facts')).toContainText('alex@example.test')
  await button('Approve customer').click()
  await expect(page.getByText('Contact rule saved.')).toBeVisible()
  const contacts = async (channel: string) =>
    (await (await page.request.get('/v1/inbox-filter/' + channel + '/filters')).json()).contacts
  expect(await contacts('quote')).toMatchObject([
    { address: 'alex@example.test', decision: 'approve' },
  ])
  expect(await contacts('email')).toEqual([])
  await expect(page.locator('.quote-facts')).toContainText('2–3 months')
  await expect(page.getByLabel('Local draft')).toHaveValue(/Hello Alex/)
  await expect(page.locator('.reply-preview')).toContainText('alex@example.test')
  await waitForBudget(page)
  await button('Mark priority').click()
  await expect(button('Remove priority')).toBeVisible()
  await button('Archive').click()
  await expect(button('Restore to Inbox')).toBeVisible()
  await expect(button('Preview reply')).toHaveCount(0)
  await button('Back to Inbox').click()
  await expect(page.locator('.ledger button')).toHaveCount(0)
  await button('Archived').click()
  await page.locator('.ledger button').click()
  const restored = page.waitForResponse(
    (r) => r.url().endsWith('/labels') && r.request().postDataJSON()?.archived === false,
    { timeout: 10000 },
  )
  await button('Restore to Inbox').click()
  expect((await restored).status()).toBe(200)
  await expect(button('Archive')).toBeVisible()
  await button('Back to Inbox').click()
  await button('Priority').click()
  await expect(page.locator('.ledger')).toContainText('Alex Example')
  await button('Email').click()
  await expect(page.locator('.ledger button')).toHaveCount(0)
  await button('Responded').click()
  await expect(page.locator('.ledger')).toContainText('Selected test request')
  await button('All messages').click()
  await page
    .getByRole('group', { name: 'Message status' })
    .getByRole('button', { name: 'Inbox', exact: true })
    .click()
  await button('Older').click()
  await expect(page.locator('.ledger button')).toHaveCount(5)
  await expect(page.locator('.ledger')).toContainText('Selected test request')
  await expect(
    page.locator('.ledger button').filter({ hasText: 'Selected test request' }),
  ).toHaveAttribute('data-unread', 'false')
  await expect(page.locator('.ledger')).not.toContainText('Before baseline')
  await button('Newer').click()
  await expect(page.locator('.ledger')).toContainText('Quote Form')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  // Spread the disposable emails across London calendar boundaries, including both cutoffs.
  compose(
    'exec',
    '-T',
    'db',
    'psql',
    '-U',
    'postgres',
    '-d',
    'desk',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `
    WITH ranked AS (SELECT id,row_number() OVER (ORDER BY uid) n FROM shadow_enquiries)
    UPDATE shadow_enquiries e SET received=(((now() AT TIME ZONE 'Europe/London')::date -
      CASE r.n WHEN 1 THEN 0 WHEN 2 THEN 6 WHEN 3 THEN 7 WHEN 4 THEN 29 ELSE 30 END)::timestamp AT TIME ZONE 'Europe/London')
    FROM ranked r WHERE r.id=e.id`,
  )
  await waitForBudget(page)
  await button('View report').click()
  await expect(page.locator('.volume-wheel strong')).toHaveText('4')
  const period = page.getByRole('group', { name: 'Reporting period' })
  await period.getByRole('button', { name: '7 days', exact: true }).click()
  await expect(page.locator('.volume-wheel strong')).toHaveText('2')
  await period.getByRole('button', { name: 'Today', exact: true }).click()
  await expect(page.locator('.volume-wheel strong')).toHaveText('1')
  await period.getByRole('button', { name: 'All retained', exact: true }).click()
  await expect(page.locator('.volume-wheel strong')).toHaveText('30')
  await expect(page.locator('tr[data-source=email] td').first()).toHaveText('28')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(
    compose(
      'exec',
      '-T',
      'db',
      'psql',
      '-U',
      'postgres',
      '-d',
      'desk',
      '-At',
      '-c',
      "SELECT (SELECT count(*) FROM pilot_reply) + (SELECT count(*) FROM mail_outbox WHERE case_id='" +
        id +
        "')",
    ),
  ).toBe('0')
  const second = await page.request.post('/v1/agent/accounts', {
    headers,
    data: {
      provider: 'gmail',
      business: 'main',
      label: 'Secondary Gmail',
      address: 'second@example.test',
      token: 'fixture-credentials-only',
    },
  })
  expect(second.status()).toBe(200)
  const account = (await second.json()).id
  compose(
    'run',
    '--rm',
    '--no-deps',
    '-T',
    'shadow-test',
    'scripts/check-shadow.ts',
    '--secondary',
    account,
  )
  const isolated = await (await page.request.get('/v1/shadow?scope=' + account)).json()
  expect(isolated.entries).toHaveLength(1)
  expect(isolated.entries[0].accountLabel).toBe('Secondary Gmail')
  expect(isolated.entries[0].draft).toBe(false)
})
