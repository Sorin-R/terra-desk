import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

// Only for disposable local installations. The adapter supplies loopback API calls,
// two isolated businesses, three MFA sessions and a simulated mail worker heartbeat.
export async function verifyShared({ call, owner, service, manager, member, org, ids, heartbeat }) {
  const route = '/v1/agent/shared'
  async function request(
    body = null,
    status = 200,
    cookie = owner,
    business = 'main',
    url = route,
  ) {
    const res = await call(url, body, cookie, business)
    assert.equal(res.code, status, [url, body?.op, res.code, res.data?.error].join(' '))
    return res.data
  }
  const api = (url) => request(null, 200, owner, 'main', url)
  const init = await request()
  assert.equal(init.threads.length, 4)
  assert.equal((await api('/v1/agent/sales')).deals.length, 4)
  assert.equal((await request({ op: 'export', kind: 'Deals' })).csv.trim().split('\r\n').length, 5)
  await request(null, 403, service, org)
  await request({ op: 'export', kind: 'Customers' }, 403, manager)
  const cfg = {
    op: 'settings',
    ...init.settings,
    calendar: { ...init.settings.calendar, enabled: true, normal: 90, holidays: ['2026-12-21'] },
    replies: [{ name: 'Thanks', text: 'Thank you {{name}} at {{company}}.' }],
    views: [{ name: 'Quotes to check', status: 'Open', tag: 'sign', priority: false }],
  }
  await request(cfg)
  await request(cfg, 409)
  const writers = [owner, manager]
  const reserve = { op: 'start', id: ids[0] }
  const attempts = await Promise.all(writers.map((cookie) => call(route, reserve, cookie, 'main')))
  assert.deepEqual(attempts.map((a) => a.code).sort(), [200, 409])
  const winner = attempts.findIndex((a) => a.code === 200)
  const release = { op: 'release', id: ids[0] }
  await request(release, 409, writers[1 - winner])
  await request(release, 200, writers[winner])
  await request(reserve, 200, writers[1 - winner])
  await request(release, 200, writers[1 - winner])
  const id = ids[3]
  const assign = {
    op: 'assign',
    id,
    version: 0,
    assignee: member,
    cover: 'owner',
    status: 'Open',
    tags: ['sign'],
    handover: 'Private handover for the sign',
  }
  const today = await api('/v1/agent/today')
  assert.equal(
    today.items.find((i) => i.id === 'reply:' + id).due,
    Date.parse('2026-12-22T10:30:00Z'),
  )
  await request(assign)
  const mine = await request(null, 200, service)
  assert.deepEqual(
    mine.threads.map((t) => t.id),
    [id],
  )
  assert.equal(mine.threads[0].due, '2026-12-22T10:30:00.000Z')
  assert.equal(mine.threads[0].notes.length, 1)
  assert.deepEqual(mine.people, [])
  await request({ op: 'start', id: ids[0] }, 403, service)
  await request({ ...assign, version: 1, assignee: 'owner', cover: member }, 200, manager)
  const updated = await request()
  assert.equal(updated.threads.find((t) => t.id === id).due, mine.threads[0].due)
  await request(
    { op: 'note', id, version: 2, text: 'Internal price limit', mention: 'owner' },
    200,
    service,
  )
  await request({ op: 'note', id, version: 2, text: 'Stale note', mention: null }, 409, service)
  await request({ op: 'start', id }, 200, service)
  await request({ op: 'start', id }, 409, manager)
  const url = '/v1/shadow/' + id + '/preview'
  const customer = 'Thanks for the new sign details. We will be in touch shortly.'
  await request({ body: customer, version: 0 }, 409, owner, 'main', url)
  await request({ op: 'draft', id, version: 3, text: 'Hello {{name}}' }, 422, service)
  await request({ op: 'draft', id, version: 3, text: customer }, 200, service)
  const thread = (await request()).threads.find((t) => t.id === id)
  assert.ok(thread.notes.some((n) => n.text === 'Internal price limit'))
  assert.equal(thread.draft, customer)
  await heartbeat()
  const preview = await request({ body: thread.draft, version: 0 }, 200, owner, 'main', url)
  assert.equal(preview.body.trim(), customer)
  assert.ok(!JSON.stringify(preview).includes('Internal price'))
  await request({ body: 'Hello {{name}}', version: 0 }, 422, owner, 'main', url)
  const upload = {
    kind: 'Customers',
    csv: 'Address,Client,Firm\nrobin@example.org,Robin Finch,North Print\nrobin@example.org,Robin Finch,North Print\ninvalid,Bad row,Example',
    mapping: { Name: 1, Email: 0, Company: 2 },
  }
  const check = await request({ ...upload, op: 'preview' })
  assert.equal(check.count, 1)
  assert.match(check.rows[1].result, /Duplicate/)
  assert.match(check.rows[2].result, /email/)
  const imported = await request({ ...upload, op: 'import', confirm: check.confirm })
  await request({ ...upload, op: 'import', confirm: check.confirm }, 409)
  assert.equal((await request({ ...upload, op: 'preview' })).count, 0)
  assert.ok(
    !(await request({ op: 'export', kind: 'Customers' }, 200, owner, org)).csv.includes('Robin'),
  )
  const person = (await request()).people[0].id
  for (const [kind, head, details, mapping] of [
    ['Follow-ups', 'Details,Due UK', 'Call back,2027-01-20 11:30', { Details: 1, 'Due UK': 2 }],
    ['Deals', 'Title,Value GBP', 'Shop sign,120', { Title: 1, 'Value GBP': 2 }],
  ]) {
    const source = {
      kind,
      csv: 'Email,' + head + '\nrobin@example.org,' + details,
      mapping: { Email: 0, ...mapping },
    }
    const { confirm, count } = await request({ op: 'preview', ...source })
    assert.equal(count, 1)
    const receipt = await request({ op: 'import', ...source, confirm })
    assert.ok((await request({ op: 'export', kind })).csv.includes('robin@example.org'))
    await request({ op: 'undo', id: imported.batch }, 409)
    await request({ op: 'undo', id: receipt.batch })
  }
  const reverse = { ...upload, csv: 'Address,Client,Firm\nundo@example.org,Test Only,Fixture' }
  const confirmation = await request({ ...reverse, op: 'preview' })
  const batch = await request({ ...reverse, op: 'import', confirm: confirmation.confirm })
  await request({ op: 'undo', id: batch.batch })
  assert.equal((await request()).people.length, 1)
  const purchase = {
    op: 'deal',
    id: randomUUID(),
    version: 0,
    revision: 1,
    data: {
      title: 'Shop sign',
      person,
      value: 120,
      stage: 'won',
      messages: ids,
      remind: null,
      reason: '',
      fields: [],
    },
  }
  await request(purchase)
  await request({ ...purchase, id: randomUUID() }, 409)
  const sales = (await api('/v1/agent/sales')).deals
  assert.equal(sales.length, 1)
  assert.equal(sales[0].deal.value, 120)
  assert.equal((await api('/v1/agent/stats')).won, 1)
  await request({
    ...purchase,
    id: randomUUID(),
    data: { ...purchase.data, title: 'Second order', messages: [], value: 75 },
  })
  const repeat = (await api('/v1/agent/sales')).deals
  assert.equal(repeat.length, 2)
  assert.equal(repeat.filter((d) => d.manual).length, 1)
  assert.equal((await request({ op: 'export', kind: 'Deals' })).csv.trim().split('\r\n').length, 3)
  assert.equal((await api('/v1/agent/stats')).wonValue, 195)
  await request({
    ...cfg,
    revision: 1,
    pipeline: {
      ...cfg.pipeline,
      labels: { ...cfg.pipeline.labels, won: 'Job approved' },
      fields: [{ name: 'Visit address', required: true }],
    },
  })
  assert.equal((await request()).deals[0].label, 'Won')
  await request({ ...purchase, revision: 2, version: 1 }, 422)
  await request({ op: 'undo', id: imported.batch }, 409)
}
