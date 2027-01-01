import { strict as assert } from 'node:assert'
import { createHmac, randomUUID } from 'node:crypto'

// A disposable installation with a simulated read-only shop and three isolated currencies.
export async function verifyCommerce({ call, feed, emit, expire, person, invoice, day, token }) {
  const period = { mode: 'live', from: day, to: day }
  const ledger = async () => (await call({ op: 'ledger', period })).books
  await call(null, 401, 'none')
  await call(null, 403, 'staff')
  await call({ op: 'ledger', period }, 403, 'staff')
  const statement = [
    'date,type,invoice_id,reference,currency,amount',
    day + ',Payment,' + invoice + ',ip_one,GBP,100.00',
    day + ',Refund,' + invoice + ',re_three,GBP,30.00',
    day + ',Fee,' + invoice + ',fee_1,GBP,2.50',
  ].join('\n')
  const input = { op: 'import', mode: 'live', csv: statement }
  await call({ ...input, mode: 'sandbox' }, 422)
  const imports = await Promise.all([call(input), call(input)])
  assert.equal(
    imports.reduce((n, x) => n + x.added, 0),
    1,
  )
  assert.equal(imports[0].matched, 2)
  await call({ ...input, csv: statement.replace('2.50', '2.75') }, 409)
  const data = await ledger()
  assert.equal(data.rows.length, 9)
  assert.deepEqual(data.issues, [])
  assert.deepEqual(
    data.totals.map((g) => [g.currency, g.invoiced, g.paid, g.refunded, g.fees, g.net]),
    [
      ['GBP', 30000, 17000, 3000, 250, 13750],
      ['EUR', 49000, 49000, 0, 0, 49000],
      ['USD', 25000, 25000, 0, 0, 25000],
    ],
  )
  assert.equal((await call({ op: 'ledger', period }, 200, 'other')).books.rows.length, 0)
  const shop = 'oak-market'
  await call({ op: 'connect', shop, token })
  await call({
    op: 'policy',
    policy: {
      days: 30,
      until: '2099-01-01',
      instruction: 'Arrange inspection of the item and packaging.',
    },
  })
  const lookup = { op: 'lookup', order: '1042', person }
  await call({ ...lookup, order: '88' }, 409)
  await call({ ...lookup, person: randomUUID() }, 409)
  const { order } = await call(lookup)
  const request = {
    op: 'return',
    kind: 'Exchange',
    id: order.id,
    line: order.items[0].id,
    reason: 'Colour mismatch',
    evidence: 'Photo attached to case 12',
  }
  await call({ ...request, line: '789' }, 409)
  const [a, b] = await Promise.all([call(request), call(request)])
  assert.equal(a.id, b.id)
  const board = await call()
  assert.equal(board.cases.length, 1)
  assert.equal(board.cases[0].decision, 'Pending')
  assert.match(board.cases[0].advice, /Arrange inspection/)
  assert.ok(!JSON.stringify(board).includes(token))
  await call({ op: 'refund', id: a.id }, 422)
  const decision = {
    op: 'decide',
    id: a.id,
    version: 1,
    note: 'Please check the photo',
    outcome: 'More information',
  }
  await call(decision, 409, 'other')
  await call(decision)
  await call(decision, 409)
  assert.deepEqual((await ledger()).totals, data.totals)
  const s = await call({ op: 'subscribe', name: 'CRM updates', scopes: ['customer'], url: null })
  const next = { op: 'next' }
  await emit('other')
  await feed(s.token, next, 204)
  await emit('main')
  const first = await feed(s.token, next)
  const signature = createHmac('sha256', s.signing)
    .update(first.headers['x-desk-time'] + '.' + first.raw)
    .digest('hex')
  assert.ok(first.headers['x-desk-signature'] === signature)
  assert.equal(first.event.type, 'customer.created')
  assert.equal(first.event.data.company, undefined)
  await feed(s.token, next, 204)
  const ack = { op: 'ack', id: first.event.id, receipt: first.event.receipt }
  await expire(first.event.id)
  const replay = await feed(s.token, next)
  assert.equal(first.event.id, replay.event.id)
  assert.notEqual(first.event.receipt, replay.event.receipt)
  await feed(s.token, ack, 409)
  const retry = { ...ack, receipt: replay.event.receipt }
  await feed(s.token, retry)
  await feed(s.token, retry, 409)
  await feed(s.token, next, 204)
  await call({ op: 'revoke', id: s.id })
  await feed(s.token, next, 403)
}
