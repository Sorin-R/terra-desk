import { test, expect } from '@playwright/test'
import { root } from '../packages/contracts/people.ts'

test('restricted staff see only the assigned workspace and lose the view after revocation', async ({
  page,
}) => {
  const org = '920de000-9094-44b3-a270-e046a568e422'
  let revoked = false
  const reads: string[] = []
  await page.route('**/v1/**', async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (revoked) return route.fulfill({ status: 401, json: { error: 'Sign in required' } })
    if (path === '/v1/cases')
      return route.fulfill({
        json: {
          staff: {
            name: 'Kim',
            member: 'member',
            businesses: [{ id: org, name: 'Bay Signs', role: 'finance' }],
          },
        },
      })
    if (path !== root) return route.fulfill({ status: 403, json: {} })
    reads.push(req.headers()['x-desk-business'] ?? '')
    return route.fulfill({
      json: {
        role: 'finance',
        teamEnabled: true,
        people: [{ id: 'person', name: 'Jo', company: '', email: '', joined: null }],
        links: [{ person: 'person', source: 'client', reference: 'client' }],
        events: [
          {
            source: 'client',
            reference: 'client',
            at: '2026-03-10T10:00:00Z',
            title: 'Payment recorded',
            info: 'Invoice 10',
          },
        ],
      },
    })
  })
  await page.goto('/')
  await expect(page.getByLabel('Business', { exact: true }).locator('option')).toHaveText([
    'Bay Signs',
  ])
  await expect(page.getByText('Payment recorded')).toBeVisible()
  await expect(page.getByRole('button', { name: /AI controls|Team|History|Add/ })).toHaveCount(0)
  expect(reads).toEqual([org])
  revoked = true
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.locator('.welcome')).toBeVisible()
  await expect(page.getByText('Payment recorded')).toHaveCount(0)
})
