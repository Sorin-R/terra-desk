import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { change, rights, similar, timeline, type PeopleView } from '../packages/contracts/people.ts'
const a = {
  id: randomUUID(),
  name: 'Robin',
  email: 'team@example.test',
  company: 'Bay Signs',
  joined: null,
}
const b = { ...a, name: 'Alex', id: randomUUID() }
it('suggests shared addresses without automatically combining customers', () => {
  expect(similar(a, b)).toBe(true)
  expect(similar(a, a)).toBe(false)
  expect(similar(a, { ...b, joined: a.id })).toBe(false)
  expect(similar({ ...a, email: '' }, { ...b, email: '' })).toBe(false)
  expect(similar({ ...a, email: '' }, { ...b, name: 'ROBIN', email: '' })).toBe(true)
  expect(change.safeParse({ op: 'merge', person: a.id, target: b.id }).success).toBe(false)
})
it('combines links reversibly and separates invoice and enquiry references', () => {
  const reference = randomUUID()
  const view: PeopleView = {
    teamEnabled: true,
    role: 'owner',
    people: [a, b],
    team: [],
    usage: [],
    history: [],
    spent: 0,
    policy: null,
    links: [
      { source: 'message', reference, person: a.id },
      { source: 'client', reference, person: b.id },
    ],
    events: [
      { source: 'message', reference, title: 'Quote', info: '', at: '' },
      { source: 'client', reference, title: 'Deposit', info: '', at: '' },
    ],
  }
  expect(timeline(view, a.id).map((e) => e.title)).toEqual(['Quote'])
  expect(timeline({ ...view, people: [a, { ...b, joined: a.id }] }, a.id)).toEqual(view.events)
  expect(timeline(view, b.id).map((e) => e.title)).toEqual(['Deposit'])
})
it('separates staff data and responsibilities from owner controls', () => {
  expect(rights('owner').admin).toBe(true)
  for (const user of ['manager', 'sales', 'service', 'finance'] as const)
    expect(rights(user).admin).toBe(false)
  expect(rights('manager')).toMatchObject({ merge: true, invoices: false })
  expect(rights('sales')).toMatchObject({ edit: true, quotes: true, merge: false, invoices: false })
  expect(rights('service')).toMatchObject({ edit: false, quotes: false, invoices: false })
  expect(rights('finance')).toMatchObject({ messages: false, quotes: false, invoices: true })
  expect(
    change.safeParse({ op: 'invite', email: a.email, name: a.name, role: 'owner' }).success,
  ).toBe(false)
})
it('requires explicit approval and rejects unknown tools, scope overrides and fractional cents', () => {
  const p = { op: 'policy', agent: 'Assistant', cap: 10, tools: ['classify'], confirmed: true }
  expect(change.safeParse(p).success).toBe(true)
  for (const extra of [
    { confirmed: false },
    { business: 'other' },
    { tools: ['send'] },
    { cap: -1 },
    { cap: 1.1 },
    { op: 'execute' },
  ])
    expect(change.safeParse({ ...p, ...extra }).success).toBe(false)
})
