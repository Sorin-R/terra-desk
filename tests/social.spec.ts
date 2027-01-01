import { test, expect } from '@playwright/test'
import { initialPolicy, socialPath } from '../packages/contracts/social.ts'
test('Qualified opens the social thread and a changed reply needs another preview', async ({
  page,
}) => {
  const requests: string[] = []
  const post = {
    network: 'Facebook',
    account: '111',
    post: 'sale',
    label: 'Studio',
    caption: 'Comment WEBSITE for a quote',
    issue: '',
    active: true,
    id: 'post',
  }
  const comment = {
    id: 'entry',
    author: 'Robin Finch',
    source: 'post',
    remote: '45',
    at: '2026-12-19T14:00:00Z',
    parent: '',
    body: 'WEBSITE please',
    caption: post.caption,
    actions: ['Public reply', 'Private message'],
    history: [],
    revision: 1,
    finding: {
      route: 'Qualified',
      confidence: 92,
      reason: 'Sales post match',
      origin: 'AI',
      match: 'WEBSITE',
      service: 'Web design',
      evidence: 'WEBSITE',
      suggestion: 'What do you need?',
    },
  }
  await page.route('**/v1/**', (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (req.method() === 'POST') {
      const a = req.postDataJSON()
      requests.push(a.op)
      return route.fulfill({
        json: {
          mode: a.mode,
          account: 'Studio',
          destination: 'Public on sale',
          text: a.text,
          confirmation: 'preview',
        },
      })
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
      '/v1/agent/accounts': { businesses: [{ id: 'main', name: 'Example Studio' }], accounts: [] },
      '/v1/agent/sales': { deals: [], today: '2026-12-19' },
      '/v1/shadow': {
        online: true,
        status: 'online',
        entries: [],
        total: 0,
        qualified: 1,
        socialQualified: 1,
        counts: { active: 0 },
        pendingByChannel: {},
        meta: [],
        receivedByChannel: {},
      },
      '/v1/connections': [],
      '/v1/mail': [],
      [socialPath]: {
        policy: initialPolicy,
        revision: 0,
        comments: [comment],
        connections: [post],
        deals: [],
        direct: [],
        paired: false,
      },
    }
    return route.fulfill({ headers: { 'x-desk-stage': 'live' }, json: fixtures[path] ?? null })
  })
  await page.goto('/#hostinger')
  await page.getByRole('button', { name: /Qualified social opportunities/ }).click()
  const panel = page.getByLabel('Social workspace')
  await panel.locator('summary').first().click()
  await expect(panel.getByText('Sales post match')).toBeVisible()
  await panel.getByRole('button', { name: 'Public reply', exact: true }).click()
  await panel.getByRole('button', { name: 'Preview reply' }).click()
  const approve = panel.getByRole('button', { name: 'Approve and send' })
  await expect(approve).toBeVisible()
  await panel.locator('textarea').fill('Another message')
  await expect(approve).toHaveCount(0)
  await panel.getByRole('button', { name: 'Private message', exact: true }).click()
  await expect(panel.locator('textarea')).toHaveValue('')
  await page.setViewportSize({ width: 390, height: 900 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0)
  expect(requests).toEqual(['preview'])
  await page.goto('/#social/main')
  await page.reload()
  await expect(panel.getByRole('button', { name: /Qualified 1/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await panel.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page).toHaveURL(/#hostinger$/)
})
