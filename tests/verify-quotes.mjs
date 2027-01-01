import assert from 'node:assert/strict'

// Use a disposable, two-business fixture with a fixed GBP catalogue and a fake Stripe gateway.
export async function verifyQuotes({
  check,
  input,
  report,
  requests,
  payment,
  refund,
  expire,
  groupedEnquiries,
}) {
  const board = await check()
  const draft = { op: 'save', catalogue: board.catalogue, previous: null, input }
  await check(null, 401, 'unsigned')
  await check({ ...draft, input: { ...input, discount: 10 } }, 422)
  await check({ ...draft, input: { ...input, scope: 'Price £1 only' } }, 422)
  await check({ ...draft, input: { ...input, expires: '2025-04-03' } }, 422)
  await check({ ...draft, input: { ...input, lines: [{ ...input.lines[0], unit: 1 }] } }, 422)
  const a = {
    op: 'suggest',
    brief: 'We need a website and an AI assistant',
    source: null,
    ai: true,
  }
  const proposal = await check(a)
  assert.equal(proposal.lines.length, 2)
  await check({ ...a, brief: 'injected price' }, 503)
  const { id } = await check(draft)
  const ref = { id, version: 1 }
  const approve = { ...ref, op: 'approve', maximum: 145000, confirmLive: false }
  await check({ ...approve, maximum: 1 }, 409)
  await check(approve, 409, 'second')
  await check(approve)
  const v1 = (await check()).quotes.find((q) => q.id === id)
  assert.equal(v1.token.length, 64)
  const view = { op: 'view', token: v1.token }
  const pub = await check(view, 200, 'public')
  assert.ok(
    !JSON.stringify(pub).includes(input.email) &&
      !JSON.stringify(pub).includes(input.deposit.client),
  )
  await check({
    ...draft,
    previous: ref,
    input: { ...input, scope: input.scope + ' Supply an illustrated guide.' },
  })
  await check(view, 410, 'public')
  await check({ ...draft, previous: ref }, 409)
  await check({ ...approve, version: 2 })
  const q = (await check()).quotes.find((q) => q.id === id && q.version === 2)

  assert.equal((await check(null, 200, 'second')).quotes.length, 0)
  const accept = {
    op: 'accept',
    name: 'Robin Finch',
    extras: ['ai'],
    confirmed: true,
    token: q.token,
    total: 145000,
  }
  await check({ ...accept, total: 1 }, 409, 'public')
  await check({ ...accept, extras: ['ai', 'ai'] }, 422, 'public')
  assert.equal(requests(), '')

  const results = await Promise.all([check(accept, 200, 'public'), check(accept, 200, 'public')])
  assert.ok(results.every((x) => x.status === 'Accepted'))
  const viewer = await check({ op: 'view', token: q.token }, 200, 'public')
  assert.ok(viewer.link)
  await check(accept, 200, 'public')
  assert.equal(requests(), 'create\nitem\nfinalise\n')
  const get = async () => (await check()).quotes.find((q) => q.id === id && q.version === 2)
  assert.equal((await get()).balance, 145000)
  const live = await report('live')
  assert.equal(live.sales.length, 1)
  assert.equal(live.sales[0].value, 60000)
  assert.equal(live.cash.length, 0)
  await payment()
  assert.equal((await get()).balance, 115000)
  await refund()
  await refund()
  const b = await report('sandbox')
  assert.equal(b.cash.length, 2)
  assert.equal(
    b.cash.reduce((a, x) => a + x.value, 0),
    25000,
  )
  assert.equal(b.sales.length, 1)
  assert.equal(b.sales[0].value, 145000)
  assert.equal((await get()).balance, 120000)
  const standalone = async (title, source = null) => {
    const draft = {
      op: 'save',
      catalogue: (await check()).catalogue,
      previous: null,
      input: { ...input, deposit: null, title, source },
    }
    const { id } = await check(draft)
    const ref = { id, version: 1 }
    await check({ ...ref, op: 'approve', maximum: 145000, confirmLive: false })
    const token = (await check()).quotes.find((q) => q.id === id).token
    return { ref, token }
  }
  const expired = await standalone('Expiry example')
  await expire(expired.ref.id)
  const decision = { op: 'accept', name: 'Robin Finch', extras: [], confirmed: true, total: 120000 }
  await check({ ...decision, token: expired.token }, 410, 'public')
  const withdrawn = await standalone('Withdrawal example')
  await check({ ...withdrawn.ref, op: 'withdraw' })
  await check({ ...decision, token: withdrawn.token }, 410, 'public')
  const regular = await standalone('Independent website')
  await check({ ...decision, token: regular.token }, 200, 'public')
  const before = await report('live')
  assert.equal(before.sales.length, 2)
  assert.equal(
    before.sales.reduce((a, x) => a + x.value, 0),
    180000,
  )
  assert.equal(before.cash.length, 0)
  const source = await groupedEnquiries()
  const group = await standalone('Grouped website', source)
  await check({ ...decision, token: group.token }, 200, 'public')
  const after = await report('live')
  assert.equal(after.leads.length, before.leads.length + 1)
  assert.equal(after.replies.length, before.replies.length + 2)
  assert.ok(after.replies.some((row) => row.value === 15 * 60 * 1000))
  assert.equal(after.sales.length, 3)
  assert.equal(after.decisions.length, 2)
  assert.equal(after.cash.length, 0)
}
