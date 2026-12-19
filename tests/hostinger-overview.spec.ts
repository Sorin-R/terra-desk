import { test, expect } from '@playwright/test'

test('Held emails are visible from both received cards without admitting them', async ({
  page,
}) => {
  const writes: string[] = []
  const queues: string[] = []
  const items = [1, 2, 3].map((n) => ({
    id: String(n),
    address: 'sender' + n + '@example.test',
    text: 'Pending enquiry ' + n,
    received: '2026-12-16T10:00:00Z',
    expires: '2027-12-16T10:00:00Z',
    reason: 'Unclear topic',
    canSetRule: false,
  }))
  await page.route('**/v1/**', (route) => {
    const request = route.request()
    const { pathname } = new URL(request.url())
    if (request.method() !== 'GET') writes.push(pathname)
    if (pathname.endsWith('/review')) queues.push(pathname)
    const responses: Record<string, unknown> = {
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
        pendingByChannel: { email: 3 },
        receivedByChannel: { email: { retained: 3 } },
      },
      '/v1/mail': [],
      '/v1/inbox-filter/email/review': { items, total: 3 },
    }
    return route.fulfill({ json: responses[pathname] ?? null })
  })
  await page.goto('/#hostinger')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const held = page.locator('.wa-review')
  await expect(button('Qualified')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('All messages')).toContainText('3 to review')
  expect(queues).toEqual([])
  for (const card of ['Email', 'All messages']) {
    if (card === 'All messages') await page.setViewportSize({ width: 390, height: 844 })
    await button(card).click()
    await expect(button(card)).toHaveAttribute('aria-pressed', 'true')
    await expect(held).toHaveCount(3)
    await expect(held.last()).toContainText('Pending enquiry 3')
    await expect(button('Move to inbox')).toHaveCount(3)
    await expect(page.getByText(/No messages match|Waiting for new mail/)).toHaveCount(0)
    await button('Unread').click()
    await expect(held).toHaveCount(0)
    await button('Inbox').click()
    await expect(held).toHaveCount(3)
    await page.getByRole('button', { name: /Needs review/ }).click()
    await expect(button('Back to messages')).toBeVisible()
    await expect(held).toHaveCount(3)
    await button('Back to messages').click()
  }
  await button('Qualified').click()
  await expect(held).toHaveCount(0)
  expect(new Set(queues)).toEqual(new Set(['/v1/inbox-filter/email/review']))
  expect(writes).toEqual([])
})

test('The outgoing receipt is visible separately from incoming mail', async ({ page }) => {
  const unexpected: string[] = []
  await page.route('**/v1/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const responses: Record<string, unknown> = {
      '/v1/cases': {
        shadow: true,
        owner: 'Owner',
        cases: [],
        pending: 0,
        dead: 0,
        mail: true,
        worker: true,
      },
      '/v1/mail': [],
      '/v1/agent/accounts': { businesses: [{ id: 'main', name: 'Example Studio' }], accounts: [] },
      '/v1/agent/sales': { deals: [], today: '2026-12-16' },
      '/v1/shadow': {
        online: true,
        status: 'online',
        total: 0,
        eligible: 0,
        reviewed: 0,
        missed: 0,
        entries: [],
      },
      '/v1/delivery-check': {
        state: 'accepted',
        smtpCode: 250,
        sentCopy: 'saved',
        finished: '2026-12-14T21:16:39Z',
        message: {
          subject: 'Example test',
          from: 'desk@example.test',
          to: 'recipient@example.test',
          text: 'Test only',
        },
      },
    }
    if (request.method() !== 'GET' || !(path in responses)) {
      unexpected.push(request.method() + ' ' + path)
      return route.abort()
    }
    return route.fulfill({ json: responses[path] })
  })
  await page.goto('/')
  const activity = page.getByRole('region', { name: 'Hostinger activity' })
  await expect(activity).toContainText('Inbox · 0 messages')
  await expect(activity).toContainText('recipient@example.test')
  await expect(activity).toContainText('Accepted by Hostinger')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(activity.getByRole('button')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await activity.getByRole('button').click()
  await expect(page).toHaveURL(/#hostinger$/)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Qualified', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: 'All messages', exact: true }).click()
  await expect(page.getByText(/SMTP 250/)).toBeVisible()
  await expect(page.getByText('Saved to Sent')).toBeVisible()
  await expect(page.getByText(/Waiting for new mail/)).toBeVisible()
  await expect(page.getByRole('button', { name: /approve/i })).toHaveCount(0)
  await page.locator('.tabs').getByText('Overview').click()
  await expect(page).not.toHaveURL(/#hostinger$/)
  await expect(activity).toBeVisible()
  expect(unexpected).toEqual([])
})
