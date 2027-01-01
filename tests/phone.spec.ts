import { test, expect } from '@playwright/test'
import { phonePath } from '../packages/contracts/phone.ts'
test('practise after hours and review a callback without connecting a phone', async ({ page }) => {
  const data = {
    available: false,
    open: false,
    hours: 'Mon–Fri',
    active: null,
    choices: [],
    count: 0,
    calls: [
      {
        id: 'ac86cb1a',
        topic: 'Support request',
        uncertain: true,
        reason: 'Check',
        words: 'My order is broken',
        number: '+447700900111',
        created: Date.now(),
        due: Date.now(),
      },
    ],
  }
  const ops: string[] = []
  await page.route('https://api.github.com/**', (r) => r.abort())
  await page.route('**/v1/**', (r) => {
    const req = r.request(),
      p = new URL(req.url()).pathname
    if (p === '/v1/cases')
      return r.fulfill({
        json: {
          owner: 'Owner',
          cases: [],
          shadow: true,
          dead: 0,
          pending: 0,
          worker: true,
          mail: true,
        },
      })
    if (p === '/v1/agent/accounts')
      return r.fulfill({ json: { businesses: [{ id: 'main', name: 'Studio' }], accounts: [] } })
    if (p !== phonePath) return r.fulfill({ json: {} })
    if (req.method() === 'GET') return r.fulfill({ json: data })
    const a = req.postDataJSON()
    ops.push(a.op)
    if (a.op === 'preview') {
      expect(a).toMatchObject({ entry: '1', open: false, confidence: null, confirm: true })
      return r.fulfill({ json: { lines: ['Simulated'], callback: true, note: null } })
    }
    data.calls = []
    return r.fulfill({ json: {} })
  })
  await page.goto('/#receptionist')
  const panel = page.getByRole('region', { name: 'Telephone receptionist' })
  const click = (name: string) => panel.getByRole('button', { name, exact: true }).click()
  await expect(panel).toContainText('Test line off')
  await panel.getByLabel('Speech confidence').selectOption({ label: 'Unknown' })
  await click('Run simulation')
  await expect(panel).toContainText('Would request a callback')
  await click('Test line')
  await expect(panel).toContainText('Practice only')
  await expect(panel.getByLabel('Auth token')).toHaveCount(0)
  await page.setViewportSize({ width: 320, height: 850 })
  await click('Callbacks · 1')
  await expect(panel).toContainText('Check uncertain details')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(
    true,
  )
  page.once('dialog', (d) => d.dismiss())
  await click('Close and erase')
  await expect(panel).toContainText('My order is broken')
  page.once('dialog', (d) => d.accept())
  await click('Close and erase')
  await expect(panel).toContainText('No callbacks waiting')
  expect(ops).toEqual(['preview', 'close'])
})
