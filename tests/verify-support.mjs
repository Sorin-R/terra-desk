import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
// Supply a disposable Desk with two businesses, fictional customers and offline bot and model adapters.
export async function verifySupport({
  support,
  portal,
  source,
  report,
  register,
  staffBot,
  ref,
  send,
  until,
  deliveries,
  record,
}) {
  const pre = await report('live')
  const state = await support()
  await support(null, 401, 'public')
  await support(null, 403, 'finance')
  assert.equal((await support(null, 200, 'service')).people.length, 0)
  const p = state.people.find((p) => p.name === 'Robin Finch'),
    other = state.people.find((p) => p.name === 'Casey Hill')
  const shared = p.available.filter(
    (i) => !i.label.includes('Private') && !i.label.includes('Staff'),
  )
  assert.deepEqual([...new Set(shared.map((i) => i.kind))].sort(), [
    'Booking',
    'File',
    'Invoice',
    'Milestone',
    'Quote',
  ])
  const publish = {
    op: 'publish',
    person: p.id,
    version: 0,
    confirmed: true,
    days: 14,
    items: shared.map((i) => i.key),
  }
  await support(publish, 409, 'second')
  await support({ ...publish, person: other.id }, 409)
  const first = await support(publish)
  const otherKey = await support({ ...publish, person: other.id, items: [] })
  const auth = await support({ ...publish, version: 1 })
  const view = { op: 'view', ...auth }
  await portal({ ...first, op: 'view' }, 403)
  await portal({ ...view, code: otherKey.code }, 403)
  const page = await portal(view)
  assert.equal(page.items.length, shared.length)
  assert.ok(!/PRIVATE ACCESS|Staff log|Private internal|robin@example/.test(JSON.stringify(page)))
  const file = { op: 'file', item: shared.find((i) => i.kind === 'File').key }
  assert.equal(
    Buffer.from((await portal({ ...auth, ...file })).file.bytes, 'base64').toString(),
    'Project brief for the studio',
  )
  await portal({ ...otherKey, ...file }, 403)
  await portal(
    { ...auth, ...file, item: p.available.find((i) => i.label === 'Staff log.txt').key },
    403,
  )
  const create = {
    op: 'create',
    ...auth,
    item: null,
    title: 'Moving my appointment',
    text: source.question,
    request: randomUUID(),
  }
  await Promise.all([portal(create), portal(create)])
  assert.equal((await portal(view)).tickets.length, 1)
  const id = (await portal(view)).tickets[0].id
  const get = async () => (await support()).tickets.find((t) => t.id === id)
  const change = async (op, fields = {}, code = 200, role = 'owner') =>
    support({ op, ...ref(await get()), ...fields }, code, role)
  const follow = {
    op: 'follow',
    id,
    request: randomUUID(),
    text: 'Could we also discuss the project timeline?',
  }
  await portal({ ...follow, ...otherKey }, 404)
  await change('note', { text: 'Hidden information' }, 403, 'service')
  await change('assign', { member: state.team.find((m) => m.name === 'Alex Reed').id })
  await change('note', { text: 'Hidden information' }, 200, 'service')
  await change('priority', { level: 'Urgent' })
  const draft = { ai: true, audience: 'Customers' }
  await support({ op: 'source', input: source })
  const article = (await support()).sources.find((a) => a.title === source.title)
  assert.equal((await change('draft', draft)).suggestion.text, '')
  await support({ op: 'approve', id: article.id, approved: true })
  await support({
    op: 'source',
    input: {
      ...source,
      audience: 'Staff',
      title: 'Internal procedure',
      answer: 'Only for colleagues',
    },
  })
  const staff = (await support()).sources.find((a) => a.audience === 'Staff')
  await support({ op: 'approve', id: staff.id, approved: true })
  const proposal = (await change('draft', draft)).suggestion
  assert.equal(proposal.text, source.answer)
  assert.equal(proposal.engine, 'AI checked')
  await change('reply', { confirmed: true, source: staff.id, text: staff.answer }, 422)
  await support({ op: 'approve', id: article.id, approved: false })
  await change('reply', { confirmed: true, source: article.id, text: source.answer }, 409)
  await support({ op: 'approve', id: article.id, approved: true })
  await change('reply', { confirmed: true, source: article.id, text: source.answer })
  await change('resolve', { text: 'Internal resolution' })
  const closed = await get()
  assert.ok(closed.closed)
  await portal({ ...auth, ...follow })
  const open = await get()
  assert.equal(open.closed, null)
  assert.equal(open.level, 'Urgent')
  assert.equal(open.due - open.opened, 14400000)
  assert.equal(open.events.length, closed.events.length + 2)
  assert.equal((await change('draft', draft)).suggestion.text, '')
  const publicText = JSON.stringify((await portal(view)).tickets)
  assert.ok(!/Hidden information|Internal resolution|Only for colleagues/.test(publicText))
  assert.ok(publicText.includes(source.answer))
  await portal({
    op: 'create',
    ...auth,
    request: randomUUID(),
    title: 'Booking change',
    text: 'Please move this visit to Friday.',
    item: shared.find((i) => i.kind === 'Booking').key,
  })
  assert.equal((await portal(view)).tickets.length, 2)
  await support({
    op: 'revoke',
    ...ref((await support()).portals.find((v) => v.person === other.id)),
  })
  await portal({ ...otherKey, op: 'view' }, 403)
  await staffBot(712341)
  await support(register(712341), 409)
  await support(register(712342))
  await staffBot(712342, 409)
  const chats = async () => (await support()).tickets.filter((t) => t.channel === 'Telegram')
  await send(1)
  await until(async () => (await chats())[0]?.events.length === 2)
  const ticket = (await chats())[0]
  assert.equal(ticket.handoff, true)
  assert.equal((await chats()).length, 1)
  assert.equal(deliveries().length, 0)
  const doc = ticket.events.find((e) => e.attachment)
  assert.ok(doc)
  const fetchFile = { op: 'attachment', id: ticket.id, message: doc.id }
  await support(fetchFile, 403, 'service')
  assert.equal(
    Buffer.from((await support(fetchFile)).file.bytes, 'base64').toString(),
    'Example file',
  )
  const approved = {
    op: 'reply',
    ...ref(ticket),
    confirmed: true,
    text: 'Which day suits you best?',
    source: null,
  }
  await support(approved)
  await support(approved, 409)
  assert.equal(deliveries().length, 1)
  const current = (await chats())[0]
  await support({ op: 'resolve', ...ref(current), text: 'Assisted' })
  await send(2)
  await until(async () => (await chats()).length === 2)
  const again = (await chats()).find((t) => t.id === ticket.id)
  assert.ok(!again.closed && again.events.some((e) => e.type === 'Resolution'))
  const after = await report('live')
  assert.deepEqual(after.leads, pre.leads)
  assert.deepEqual(after.sales, pre.sales)
  record(auth)
}
