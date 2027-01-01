import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Isolated two-business fixture. The owner has activated all four rules and
// recorded a paid invoice, a completed shared job and an idle quote.
export async function verifyAutomation({
  get,
  act,
  check,
  route,
  portal,
  support,
  reply,
  update,
  totals,
  archive,
  ids,
}) {
  await check(route, null, 401, 'public')
  await check(route, null, 403, 'staff')
  await check(route, { command: { op: 'run' }, revision: 0 }, 403, 'staff')
  assert.equal((await check(route, null, 200, 'other')).runs.length, 0)
  const before = await totals()
  const run = () => act({ op: 'run' })
  const { revision } = await get()
  await act({ op: 'template', industry: 'Trades', apply: true }, 409, revision - 1)
  for (const industry of ['Trades', 'Support']) {
    await act({ op: 'template', industry, apply: true })
    assert.ok((await get()).industries.includes(industry))
    await act({ op: 'template', industry, apply: false })
  }
  assert.deepEqual((await get()).industries, [])
  assert.equal(
    (
      await act({
        op: 'preview',
        rule: { trigger: 'Payment received', title: 'Check', contains: 'inv', hours: 0 },
      })
    ).matches,
    1,
  )
  await Promise.all([run(), run(), run()])
  assert.deepEqual(await totals(), before)
  assert.equal((await get()).runs.filter((r) => r.key.startsWith('payment:')).length, 1)
  const state = async (prefix) =>
    (await get()).runs.find((r) => r.key.startsWith(prefix + ':'))?.state
  assert.equal(await state('quote'), 'Waiting')
  await reply()
  await run()
  assert.equal(await state('quote'), 'Stopped')
  assert.equal(await state('reply'), 'Created')
  await archive()
  await update('invoice', { refunded: 30000 })
  await run()
  assert.equal(await state('reply'), 'Stopped')
  assert.equal(await state('payment'), 'Stopped')
  await update('invoice', { refunded: 0 })
  await run()
  assert.equal(await state('payment'), 'Stopped')
  const id = randomUUID()
  await act({
    op: 'schedule',
    schedule: {
      id,
      title: 'Safety inspection',
      kind: 'Repeat job',
      first: '2090-01-31',
      months: 1,
      end: null,
      industry: null,
    },
  })
  for (const state of ['Paused', 'Active', 'Cancelled']) await act({ op: 'change', state, id })
  await act({ op: 'change', state: 'Active', id }, 409)
  const person = (await get()).feedback[0]
  const request = { op: 'invite', portal: person.portal, job: ids.job }
  await check(route, { revision: 0, command: request }, 409, 'other')
  await act(request)
  await act(request, 409)
  const view = () => portal({ op: 'view' })
  const invite = (await view()).feedback[0]
  const respond = {
    op: 'feedback',
    id: invite.id,
    score: 1,
    text: 'Unhappy with the finish',
    complaint: true,
  }
  await portal({ ...respond, id: randomUUID() }, 409)
  await portal(respond)
  await portal(respond, 409)
  assert.equal((await get()).feedback[0].blocked, true)
  const review = { op: 'review', id: invite.id }
  await act(review, 409)
  const ticket = (await support()).tickets.find((t) => t.title.startsWith('Customer complaint'))
  assert.ok(ticket.handoff && !ticket.closed && ticket.assigned === 'owner')
  const resolve = async () => {
    const t = (await support()).tickets.find((t) => t.id === ticket.id)
    await support({ op: 'resolve', id: t.id, version: t.version, text: 'Checked with client' })
  }
  await resolve()
  await act(review)
  assert.equal((await view()).feedback[0].review, true)
  await portal({ op: 'follow', request: randomUUID(), id: ticket.id, text: 'Please check again' })
  assert.equal((await view()).feedback.length, 0)
  await resolve()
  assert.equal((await view()).feedback[0].review, true)
  await portal({ op: 'optout' })
  assert.equal((await view()).feedback.length, 0)
  await portal({ ...review, text: 'Cannot submit after opt-out' }, 409)
  await act(review, 409)
}

// Run inside a rolled-back transaction in the empty secondary business.
export async function verifySchedules({ cycle, db, business, readChecklist }) {
  const base = {
    industry: 'Trades',
    first: '2028-01-31',
    next: '2028-01-31',
    months: 1,
    end: null,
    title: 'Test',
    state: 'Active',
  }
  const schedules = ['Repeat job', 'Contract review', 'Renewal reminder'].map((kind) => ({
    ...base,
    kind,
    id: randomUUID(),
  }))
  const data = { schedules, rules: [], industries: ['Trades'] }
  const tick = (day) => cycle(db, business, data, Date.parse(day))
  const counts = async () =>
    (
      await db.query(
        'SELECT (SELECT count(*)::int FROM field_jobs WHERE business=$1) jobs,(select count(*)::int from daily_items where business=$1 and not done) tasks,(select count(*)::int from billing_profiles where business=$1) bills',
        [business],
      )
    ).rows[0]
  assert.equal((await tick('2028-01-31T08:59Z')).created, 0)
  assert.equal((await tick('2028-01-31T09:00Z')).created, 3)
  assert.equal((await tick('2028-01-31T09:00Z')).created, 0)
  assert.deepEqual(await counts(), { jobs: 1, tasks: 2, bills: 0 })
  assert.equal(schedules[0].next, '2028-02-29')
  schedules[1].state = 'Paused'
  schedules[2].state = 'Cancelled'
  assert.equal((await tick('2028-02-29T12:00Z')).created, 1)
  assert.deepEqual(await counts(), { jobs: 2, tasks: 0, bills: 0 })
  assert.equal(schedules[0].next, '2028-03-31')
  assert.equal((await tick('2028-03-31T08:00Z')).created, 1)
  assert.equal((await readChecklist())[0], 'Confirm access and safety checks')
}
