import { test, expect } from '@playwright/test'
import { dailyPath } from '../packages/contracts/today.ts'

test('a dictated action needs a customer, corrected wording and explicit approval', async ({
  page,
}) => {
  const now = Date.parse('2027-02-01T11:00Z')
  const people = [
    { name: 'Robin Finch', company: 'North', id: '4d4b8b9e-75a7-49ef-b349-d7dbcf59ee8b' },
    { name: 'Robin Jay', company: 'South', id: '61a1942c-3eb6-4dea-9982-982e6a15ab93' },
  ]
  const p = {
    id: '70b4352d-67ac-40af-b378-9026aa084335',
    text: 'Call Robin about glass',
    due: '2027-02-01T10:00',
    kind: 'Follow-up',
    matches: people.map((x) => x.id),
  }
  const writes: Record<string, unknown>[] = []
  await page.route('https://api.github.com/**', (route) => route.abort())
  await page.route('**/v1/**', (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (path === '/v1/cases')
      return route.fulfill({
        json: {
          owner: 'Owner',
          cases: [],
          shadow: true,
          dead: 0,
          pending: 0,
          mail: true,
          worker: true,
        },
      })
    if (path === '/v1/agent/accounts')
      return route.fulfill({ json: { businesses: [{ id: 'main', name: 'Studio' }], accounts: [] } })
    if (path !== dailyPath) return route.fulfill({ json: {} })
    if (req.method() === 'POST') {
      writes.push(req.postDataJSON())
      return route.fulfill({ json: {} })
    }
    return route.fulfill({
      json: {
        enabled: true,
        owner: true,
        team: [],
        now,
        people,
        bot: null,
        items: [],
        proposals: writes.length ? [] : [p],
      },
    })
  })
  await page.goto('/#today/main')
  const view = page.getByRole('region', { name: 'Daily priorities' })
  await expect(view).toContainText('Which customer')
  await view.getByText('Confirm in Desk').click()
  expect(writes).toHaveLength(0)
  await view.getByRole('combobox', { name: 'Customer', exact: true }).selectOption(people[1]!.id)
  await view.getByLabel('Transcript or text').fill('Call Robin about signage')
  await view.getByLabel(/Due · UK time/).fill('2027-02-01T14:15')
  await page.setViewportSize({ width: 390, height: 860 })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(1)
  await view.getByText('Confirm in Desk').click()
  await expect(view.getByText('Review Telegram suggestion')).toHaveCount(0)
  expect(writes).toEqual([
    {
      op: 'confirm',
      kind: 'Follow-up',
      text: 'Call Robin about signage',
      person: people[1]!.id,
      request: p.id,
      due: '2027-02-01T14:15',
      owner: 'owner',
    },
  ])
})
