import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'

// Use only in a disposable two-business installation with simulated gateways.
// The adapter provides local API calls, Telegram deliveries and fake Stripe states.
export async function verifyToday({ call, owner, staff, org, member, deliver, invoiceState }) {
  const path = '/v1/agent/today'
  async function request(
    body = null,
    expected = 200,
    cookie = owner,
    business = 'main',
    url = path,
  ) {
    const res = await call(url, body, cookie, business)
    assert.equal(res.code, expected, [body?.op, res.code, res.data?.error].join(' '))
    return res.data
  }
  const list = () => request()
  const action = {
    op: 'add',
    request: randomUUID(),
    kind: 'Call',
    person: null,
    owner: 'owner',
    due: '2026-02-02T10:30',
    text: 'Call Bay Signs',
  }
  const { id } = await request(action)
  await request(action)
  assert.equal((await list()).items.filter((i) => i.id === id).length, 1)
  await request({ op: 'snooze', id, version: 1, until: '2090-12-10T09:30' })
  assert.ok((await list()).items.find((i) => i.id === id).snooze > Date.now())
  await request({ op: 'complete', id, version: 1 }, 409)
  await request({ op: 'snooze', id, version: 2, until: null })
  await request({ op: 'complete', id, version: 3 })
  await request({ op: 'complete', id, version: 3 }, 409)
  assert.ok(!(await list()).items.some((i) => i.id === id))
  await request(null, 403, staff)
  await request({ ...action, request: randomUUID(), owner: member }, 409)
  const assigned = await request(
    { ...action, request: randomUUID(), kind: 'Appointment', owner: member },
    200,
    owner,
    org,
  )
  const limited = await request(null, 200, staff, org)
  assert.deepEqual(
    limited.items.map((i) => i.id),
    [assigned.id],
  )
  assert.deepEqual(limited.team, [])
  assert.equal(limited.bot, null)
  await request({ op: 'revoke' }, 403, staff, org)
  await request({ op: 'complete', id: assigned.id, version: 1 }, 200, staff, org)
  const bill = (await list()).items.find((i) => i.kind === 'Invoice')
  const review = { op: 'review', id: bill.id, version: 0, balance: bill.balance }
  await request({ op: 'hold', id: bill.id, version: 0, reason: 'dispute', until: null })
  await request({ ...review, version: 1 }, 409)
  await request({
    op: 'hold',
    id: bill.id,
    version: 1,
    reason: 'promise',
    until: '2090-11-20T13:00',
  })
  await request({ ...review, version: 2 }, 409)
  await request({ op: 'hold', id: bill.id, version: 2, reason: null, until: null })
  await invoiceState('open')
  assert.match((await request({ ...review, version: 3 })).draft, /£80\.00/)
  await invoiceState('paid')
  assert.ok((await request({ ...review, version: 3 })).notice)
  assert.ok(!(await list()).items.some((i) => i.id === bill.id))
  const people = '/v1/agent/people'
  await request(
    { op: 'create', profile: { name: 'Robin Bell', company: 'Lake Signs', email: '' } },
    200,
    owner,
    'main',
    people,
  )
  await request(
    {
      op: 'policy',
      tools: ['transcribe', 'telegram'],
      agent: 'Private desk',
      cap: 500,
      confirmed: true,
    },
    200,
    owner,
    'main',
    people,
  )
  const token = '3100321:' + randomBytes(30).toString('base64url')
  const { link } = await request({ op: 'connect', token })
  const code = new URL(link).searchParams.get('start')
  const start = '/start ' + code
  await deliver([{ text: '/today' }, { text: start, group: true }, { text: start }])
  const pin = deliver.last().text.match(/\d{8}$/)[0]
  const chat = (await list()).bot.chat
  await request({ op: 'pair', chat, pin: '00000000' }, 409)
  await request({ op: 'pair', chat, pin })
  const baseline = deliver.count()
  await deliver(
    [{ text: '/today', group: true }, { text: '/overdue', other: true }, { voice: true }],
    'Which quotes need follow-up?',
  )
  assert.equal(deliver.count(), baseline + 1)
  assert.match(deliver.last().text, /Quotes due .*1\nhttps:\/\//)
  assert.ok(!deliver.last().text.includes('Robin'))
  await deliver([{ voice: true }, { text: '/quotes' }], null)
  assert.match(deliver.last().text, /Quotes due/)
  await deliver([{ voice: true, repeat: true }], 'Remind me to call Robin today at 10 am')
  const proposals = (await list()).proposals
  assert.equal(proposals.length, 1)
  const p = proposals[0]
  assert.equal(p.matches.length, 2)
  assert.match(p.due, /T10:00$/)
  const corrected = {
    ...action,
    op: 'confirm',
    person: p.matches[0],
    kind: 'Follow-up',
    request: p.id,
    due: p.due,
    text: 'Call Robin about the estimate',
  }
  const results = await Promise.all([call(path, corrected, owner), call(path, corrected, owner)])
  assert.deepEqual(results.map((r) => r.code).sort(), [200, 409])
  assert.equal((await list()).items.filter((i) => i.id === 'task:' + p.id).length, 1)
  await deliver([{ text: '/note Robin prefers morning calls' }])
  const note = (await list()).proposals[0]
  await request({ op: 'cancel', request: note.id })
  await request({ ...corrected, request: note.id }, 409)
  await deliver([{ text: 'What needs my attention?' }])
  assert.match(deliver.last().text, /Due by/)
  await request({ op: 'revoke' })
  assert.equal((await list()).bot, null)
  assert.equal((await list()).proposals.length, 0)
}
