import { test, expect } from '@playwright/test'
import { waitForBudget } from './request-budget.ts'

test('Unified Inbox cards share the Upwork layout across channels and preserve navigation', async ({
  page,
}) => {
  test.setTimeout(120000)
  await waitForBudget(page, 48, '/')
  const writes: string[] = []
  const id = '10000000-0000-4000-8000-000000000045'
  const channels = ['email', 'quote', 'chat', 'messenger', 'instagram', 'whatsapp']
  let refreshes = 0
  await page.route('https://api.github.com/**', (route) => route.abort())
  await page.route('**/v1/**', (route) => {
    const req = route.request()
    const { pathname, searchParams } = new URL(req.url())
    if (req.method() !== 'GET') writes.push(pathname)
    const channel = searchParams.get('channel') ?? 'email'
    const empty = searchParams.get('view') === 'archived'
    if (pathname === '/v1/shadow') refreshes++
    const entry = {
      channel,
      id,
      received: '2026-07-10T11:30:00Z',
      due: '2026-07-11T10:00:00Z',
      subject: 'Website for a pottery studio',
      sender: 'buyer@example.test',
      accountLabel: 'Studio enquiries',
      eligible: true,
      priority: true,
      unread: true,
      missed: true,
      draft: true,
      classification: 'lead',
      reason: 'A buyer requested a booking site. <i>Review</i>',
    }
    const fixtures: Record<string, unknown> = {
      '/v1/cases': {
        shadow: true,
        owner: 'Owner',
        cases: [],
        pending: 0,
        dead: 0,
        mail: true,
        worker: true,
      },
      '/v1/agent/accounts': {
        businesses: [{ id: 'main', name: 'Example Studio' }],
        accounts: [],
      },
      '/v1/agent/sales': { deals: [], today: '2026-07-10' },
      '/v1/connections': [],
      '/v1/shadow': {
        online: true,
        status: 'online',
        entries: empty ? [] : [entry],
        total: empty ? 0 : 1,
        qualified: 1,
        counts: { active: 1, unread: 1, priority: 1, drafts: 1 },
        pendingByChannel: {},
        meta: [],
        receivedByChannel: Object.fromEntries(channels.map((c) => [c, { retained: 1 }])),
      },
      '/v1/mail': [],
    }
    return route.fulfill({
      headers: { 'x-desk-stage': 'live' },
      json: fixtures[pathname] ?? null,
    })
  })
  await page.goto('/#hostinger')
  const trigger = page.locator('.ledger .uw-row > .message-trigger')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  for (const channel of ['qualified', 'all', ...channels]) {
    const tab = page.locator('.inbox-sources button[data-source=' + channel + ']')
    await tab.click()
    await expect(tab).toHaveAttribute('aria-pressed', 'true')
    await expect(trigger).toHaveCount(1)
    await expect(trigger.locator('.uw-state')).toHaveText('Qualified lead')
    await expect(trigger.locator('.uw-subject')).toContainText('Website for a pottery studio')
    await expect(trigger.locator('.uw-reason')).toContainText('<i>Review</i>')
    await expect(trigger.locator('i')).toHaveCount(0)
    await expect(trigger.locator('time')).toHaveText('10 Jul 2026, 12:30 UK')
    await expect(trigger).toContainText('Missed deadline')
    await expect(trigger).toContainText('Draft ready')
    await expect(trigger).toContainText('Studio enquiries')
    await expect(trigger.locator('..')).toHaveAttribute(
      'data-source',
      channels.includes(channel) ? channel : 'email',
    )
  }
  await button('Email').click()
  await button('Archived').click()
  await expect(page.locator('.ledger .uw-empty')).toContainText('No messages')
  await button('Inbox').click()
  await expect(trigger).toBeVisible()
  const before = refreshes
  await page.locator('.unified .uw-tools button').click()
  await expect.poll(() => refreshes).toBeGreaterThan(before)
  for (const width of [1280, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    await expect
      .poll(() => trigger.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      .toBe(true)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      .toBe(true)
  }
  await trigger.press('Enter')
  await expect(page.locator('.message-trigger')).toHaveAttribute('aria-expanded', 'true')
  await expect(button('Back to Inbox')).toBeVisible()
  await button('Back to Inbox').click()
  await expect(trigger).toBeFocused()
  expect(writes).toEqual([])
})
