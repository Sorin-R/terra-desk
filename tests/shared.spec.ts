import { test, expect } from '@playwright/test'
import { root } from '../packages/contracts/people.ts'
import { sharedPath, defaults, type Thread } from '../packages/contracts/shared.ts'

test('a service colleague drafts a saved reply without disclosing notes or entering sales', async ({
  page,
}) => {
  const id = '920de000-9094-44b3-a270-e046a568e422'
  const member = '920de000-9094-44b3-a270-e046a568e423'
  const thread: Thread = {
    id,
    name: 'Robin',
    company: '',
    subject: 'Shop sign',
    channel: 'email',
    received: '2026-12-18T18:00:00Z',
    eligible: true,
    priority: true,
    due: '2026-12-21T10:00:00Z',
    warning: 0,
    details: 'Could you quote?',
    version: 1,
    assignee: member,
    cover: null,
    status: 'Open',
    tags: [],
    notes: [
      { author: 'owner', at: '2026-12-18T18:01:00Z', text: 'Private margin', mention: member },
    ],
    writer: null,
    mine: false,
    draft: '',
    answered: false,
  }
  const actions: unknown[] = []
  await page.route('**/v1/**', async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (path === '/v1/cases')
      return route.fulfill({
        json: {
          staff: {
            name: 'Jamie',
            member,
            businesses: [{ id: 'main', name: 'Shop', role: 'service' }],
          },
        },
      })
    if (path === root)
      return route.fulfill({
        json: { role: 'service', teamEnabled: true, people: [], links: [], events: [] },
      })
    if (path !== sharedPath) return route.fulfill({ status: 403, json: {} })
    expect(req.headers()['x-desk-business']).toBe('main')
    if (req.method() === 'POST') {
      const a = req.postDataJSON()
      actions.push(a)
      thread.mine = a.op === 'start'
      thread.writer = thread.mine ? member : null
      if (a.op === 'draft') thread.draft = a.text
      return route.fulfill({ json: {} })
    }
    return route.fulfill({
      json: {
        role: 'service',
        actor: member,
        settings: {
          ...defaults,
          replies: [{ name: 'Answer', text: 'Hi {{name}}, thanks for asking.' }],
        },
        members: [{ id: member, name: 'Jamie', role: 'service' }],
        threads: [thread],
        people: [],
        deals: [],
        batches: [],
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Team inbox' }).click()
  const panel = page.getByLabel('Team workspace')
  await panel.getByRole('button', { name: 'Start reply' }).click()
  await expect(panel.getByRole('button', { name: /Deals|Configure|Spreadsheets/ })).toHaveCount(0)
  await panel.getByLabel('Saved reply').selectOption('0')
  await expect(panel.getByLabel('Reply for owner review')).toHaveValue(
    'Hi Robin, thanks for asking.',
  )
  await panel.getByRole('button', { name: 'Save team draft' }).click()
  await expect(panel.getByText('Team draft', { exact: true })).toBeVisible()
  expect(actions).toEqual([
    { op: 'start', id },
    { op: 'draft', id, version: 1, text: 'Hi Robin, thanks for asking.' },
  ])
})
