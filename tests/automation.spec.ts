import { test, expect } from '@playwright/test'
import { automationPath, type Industry } from '../packages/contracts/automation.ts'
test('templates are reversible and the rule preview never enables a workflow', async ({ page }) => {
  const changes: string[] = []
  let industries: Industry[] = []
  await page.route('https://api.github.com/**', (r) => r.abort())
  await page.route('**/v1/**', (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname
    if (path === '/v1/cases')
      return r.fulfill({
        json: {
          owner: 'Owner',
          shadow: true,
          dead: 0,
          pending: 0,
          mail: true,
          worker: true,
          cases: [],
        },
      })
    if (path === '/v1/agent/accounts')
      return r.fulfill({ json: { businesses: [{ id: 'main', name: 'Studio' }], accounts: [] } })
    if (path !== automationPath) return r.fulfill({ json: {} })
    if (req.method() === 'POST') {
      const a = req.postDataJSON().command
      changes.push(a.op)
      if (a.op === 'template') industries = a.apply ? [a.industry] : []
      return r.fulfill({ json: { examples: [], matches: 0 } })
    }
    return r.fulfill({
      json: { rules: [], revision: 0, feedback: [], runs: [], industries, schedules: [] },
    })
  })
  await page.goto('/#automation')
  const view = page.getByRole('region', { name: 'Automation' })
  const click = (name: string) => view.getByRole('button', { name, exact: true }).click()
  await click('Templates')
  await expect(view).toContainText('Confirm access and safety checks')
  await view.getByRole('button', { name: /Support/ }).click()
  await expect(view).toContainText('Record the fix')
  expect(changes).toEqual([])
  await click('Add template')
  await click('Set up rule')
  await click('Preview rule')
  await expect(view).toContainText('0 current matches')
  expect(changes).toEqual(['template', 'preview'])
  await view.getByLabel('Task title').fill('Confirm details')
  await expect(view.getByText('Enable rule')).toHaveCount(0)
  await click('Templates')
  await click('Undo template')
  await expect(view.getByText('Add template')).toBeVisible()
  expect(changes).toEqual(['template', 'preview', 'template'])
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 860 })
    for (const tab of ['Repeat work', 'Templates', 'Rules', 'Feedback', 'Activity']) {
      await click(tab)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        tab + ' ' + width,
      ).toBe(true)
    }
  }
})
test('customers can report a problem even at the highest score', async ({ page }) => {
  const token = 'f'.repeat(64),
    code = 'A'.repeat(16)
  let done = false
  await page.route('**/v1/**', (r) => {
    const a = r.request().postDataJSON()
    if (a.op === 'feedback') {
      expect(a).toEqual({
        op: 'feedback',
        score: 5,
        complaint: true,
        text: 'Please call',
        token,
        code,
        id: 'demo',
      })
      done = true
    }
    return r.fulfill({
      json: {
        name: 'Casey',
        business: 'Studio',
        items: [],
        tickets: [],
        optedOut: false,
        feedback: done ? [] : [{ id: 'demo', label: 'Visit', review: false }],
      },
    })
  })
  await page.goto('/portal.html#' + token)
  await page.getByLabel('Access code').fill(code)
  await page.getByRole('button', { name: 'Open portal' }).click()
  await page.getByLabel('Rating').selectOption('5')
  await page.getByLabel('Comments').fill('Please call')
  await page.getByLabel(/I need someone/).check()
  await page.getByRole('button', { name: 'Send feedback' }).click()
  await expect(page.getByRole('status')).toContainText('Thank you')
  expect(done).toBe(true)
})
