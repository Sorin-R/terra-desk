import assert from 'node:assert/strict'

// Adapter for the isolated loopback fixture. No production credentials or real destinations.
export async function verifySocial({ call, api, org, edit, events, wake }) {
  const board = await call()
  const find = (b, key) => b.comments.find((m) => m.remote === key)
  const sale = find(board, 'cc1'),
    gift = find(board, 'cc2'),
    ig = find(board, 'cc3')
  const expected = {
    cc1: 'Qualified',
    cc2: 'Resource',
    cc3: 'Qualified',
    cc4: 'Review',
    yt1: 'Follow-up',
    yt2: 'Review',
  }
  assert.equal(board.comments.length, 6)
  for (const row of board.comments) assert.equal(row.finding.route, expected[row.remote])
  assert.equal(JSON.stringify(board).includes('fixture-token-only'), false)
  assert.equal(find(board, 'cc4').parentText, ig.body)
  assert.ok((await api('/v1/agent/today')).items.some((i) => i.kind === 'Follow-up'))
  const metrics = async (n) => {
    const inbox = await api('/v1/shadow?category=lead')
    assert.equal(inbox.qualified, n)
    assert.equal(inbox.socialQualified, n)
    assert.equal((await api('/v1/agent/sales')).deals.length, n)
    assert.equal((await api('/v1/agent/stats')).sales, n)
  }
  await metrics(2)
  const other = await call(null, 200, org)
  for (const key of ['connections', 'comments', 'direct', 'deals'])
    assert.equal(other[key].length, 0)
  const team = { id: sale.id, revision: 1 }
  await call({ ...team, op: 'review', route: 'Other', reason: 'Wrong business' }, 409, org)
  await call({ op: 'settings', revision: 0, policy: board.policy }, 409)
  const sync = { op: 'sync', id: sale.source }
  const original = events()
  assert.equal(original.filter((l) => l.startsWith('alert')).length, 2)
  assert.ok(!original.some((l) => l.startsWith('delivery')))
  await wake()
  await call(sync)
  assert.deepEqual(events(), original)
  assert.equal(find(await call(), 'cc1').revision, 1)
  edit('I don’t need a website')
  await call(sync)
  await metrics(1)
  assert.equal(find(await call(), 'cc1').finding.route, 'Other')
  edit('WEBSITE please')
  await call(sync)
  await metrics(2)
  const updated = find(await call(), 'cc1')
  assert.equal(updated.id, sale.id)
  assert.equal(updated.revision, 3)
  const both = board.direct
  assert.equal(both.length, 2)
  const link = { op: 'follow', id: sale.id, revision: 3, sameIntent: true }
  await call({ ...link, message: both.find((d) => d.identity === '4567').id }, 409)
  await call({ ...link, message: both.find((d) => d.identity === '1234').id })
  await call({ ...link, message: both[0].id }, 409)
  await metrics(2)
  assert.equal(
    (await api('/v1/agent/sales')).deals.find((d) => d.id === updated.purchase).accountLabel,
    'Facebook',
  )
  const review = {
    op: 'review',
    id: ig.id,
    revision: 1,
    route: 'Review',
    reason: 'More information needed',
  }
  await call(review)
  await metrics(1)
  await call({ ...review, revision: 2, route: 'Qualified' })
  await metrics(2)
  await call({ op: 'link', id: ig.id, revision: 3, purchase: updated.purchase, sameIntent: true })
  await metrics(1)
  assert.equal(events().filter((l) => l.startsWith('alert')).length, 2)
  assert.equal(events().filter((l) => l.startsWith('delivery')).length, 0)
  const message = { id: gift.id, revision: 1, mode: 'Public reply', text: 'Example reply' }
  const preview = await call({ ...message, op: 'preview' })
  assert.ok(preview.destination.includes('gift'))
  assert.equal(preview.text, message.text)
  const approve = { ...message, confirmation: preview.confirmation, op: 'approve' }
  await call({ ...approve, text: 'Different' }, 409)
  await call({ ...approve, mode: 'Private message' }, 409)
  await call({ ...approve, id: sale.id }, 409)
  const yt = find(board, 'yt1')
  await call({ ...message, id: yt.id, op: 'preview', mode: 'Private message' }, 409)
  assert.equal(events().filter((l) => l.startsWith('delivery')).length, 0)
  await call(approve)
  await call(approve, 409)
  assert.equal(events().filter((l) => l.startsWith('delivery')).length, 1)
  await call({ op: 'disconnect', id: gift.source })
  assert.equal(find(await call(), 'cc2').actions.length, 0)
  await call({ op: 'sync', id: gift.source }, 409)
}
