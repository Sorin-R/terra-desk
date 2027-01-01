import assert from 'node:assert/strict'
// Adapter for a disposable two-business installation. All provider calls must use local fakes.
export async function verifyVisits({
  visit,
  pub,
  job,
  check,
  fixture,
  ref,
  input,
  input6,
  google,
  date,
  setCalendar,
  compete,
  noticeCount,
  markPaid,
  requests,
  expire,
}) {
  const board = await visit()
  await visit(null, 403, 'service')
  await visit({ op: 'calendar', person: 'owner', google })
  const make = async (title) => {
    await visit({ op: 'invite', input: { ...input6, title, sender: board.senders[0].id } })
    return (await visit()).visits[0]
  }
  const a = await make('Site visit'),
    b = await make('Pump inspection'),
    c = await make('Inspection at Rose Court')
  const view = (v) => pub({ op: 'view', token: v.token })
  const times = (await view(a)).times
  assert.equal(times.length, 14)
  setCalendar(
    JSON.stringify([
      { start: new Date(times[0]).toISOString(), end: new Date(times[1]).toISOString() },
    ]),
  )
  assert.equal((await view(b)).times[0], times[2])
  const cmd = (v, at, version = 1) => ({
    op: 'book',
    version,
    at,
    zone: 'America/New_York',
    notify: true,
    token: v.token,
  })
  await pub(cmd(a, times[0]), 409)
  const race = [a, b].map((v) => compete(cmd(v, times[2])))
  const out = await Promise.all(race)
  assert.deepEqual(out.map((x) => x.code).sort(), [200, 409])
  const [win, other] = out[0].code === 200 ? [a, b] : [b, a]
  const later = await view(other)
  assert.ok(!later.times.includes(times[3]))
  await pub({ op: 'wait', token: other.token, version: 1, zone: 'Europe/Paris', notify: false })
  await pub(cmd(win, times[5]), 409)
  await pub(cmd(win, times[5], 2))

  const count = () => noticeCount(win.id)
  assert.ok((await count()) >= 1)
  setCalendar('{"fail":true}')
  assert.equal((await view(other)).unavailable, true)
  await pub(cmd(other, times[3], 2), 503)
  await pub({ op: 'cancel', version: 3, token: win.token })
  assert.equal(await count(), 0)
  await pub({ op: 'view', token: win.token }, 410)
  setCalendar('[]')
  const booked = await pub(cmd(c, times[0]))
  assert.equal(booked.zone, 'America/New_York')
  const pay = {
    op: 'deposit',
    id: c.id,
    version: 2,
    confirmed: true,
    mode: 'sandbox',
    client: fixture.client,
    total: 120000,
    amount: 30000,
  }
  await visit(pay, 409, 'second')
  await visit(pay)
  await visit(pay, 409)
  assert.equal(requests(), 'create\nitem\nfinalise\n')
  assert.ok((await view(c)).link)
  await markPaid()
  await markPaid()
  assert.match((await view(c)).payment, /paid/i)
  assert.equal((await view(c)).link, '')
  assert.equal((await view(other)).payment, '')

  const project = {
    member: 'owner',
    site: null,
    asset: '',
    title: 'Pump inspection',
    tasks: ['Review visit'],
    appointment: c.id,
    due: date(4),
    access: '',
  }
  await job({ op: 'save', previous: null, input: project }, 409, 'second')
  await job({ op: 'save', previous: null, input: project })
  assert.ok((await job()).appointments.some((v) => v.id === c.id))
  {
    const board = await check()
    const { id } = await check({
      op: 'save',
      catalogue: board.catalogue,
      previous: null,
      input: { ...input, title: 'Rose Court pump service', deposit: null },
    })
    await check({ op: 'approve', id, version: 1, maximum: 145000, confirmLive: false })
    const token = (await check()).quotes.find((q) => q.id === id).token
    const confirm = {
      op: 'accept',
      token,
      name: input.recipient,
      total: 120000,
      extras: [],
      confirmed: true,
    }
    await Promise.all([check(confirm, 200, 'public'), check(confirm, 200, 'public')])
    const base = await job()
    assert.equal(base.jobs.filter((j) => j.origin === id).length, 1)
    let j = base.jobs.find((j) => j.origin === id)
    const load = async () => (j = (await job()).jobs.find((x) => x.id === j.id))
    const person = base.members.find((s) => s.name === 'Alex Reed').id
    const site = (
      await job({
        op: 'site',
        input: { name: 'Rose Court', address: '24 Example Way', assets: ['Pump 04'] },
      })
    ).id
    const otherSite = (
      await job({
        op: 'site',
        input: { name: 'Beacon Lane', address: '45 Demo Street', assets: ['Pump 05'] },
      })
    ).id
    const task = {
      member: person,
      title: j.title,
      due: date(6),
      access: 'Collect keys at reception',
      site,
      asset: 'Pump 04',
      tasks: j.tasks,
    }
    await job({ op: 'save', previous: ref(j), input: task })
    await load()
    await job(null, 403, 'finance')
    assert.equal((await job(null, 200, 'manager')).jobs.length, 0)
    assert.deepEqual(
      (await job(null, 200, 'service')).sites.map((s) => s.id),
      [site],
    )
    await job({ op: 'close', ...ref(j) }, 409)
    const perform = async (op, fields = {}, role = 'service') => {
      await job({ op, ...ref(j), ...fields }, 200, role)
      await load()
    }
    await perform('maintenance', { note: 'Flow and pressure checked.' })
    const addr = {
      op: 'attach',
      name: 'record.txt',
      type: 'text/plain',
      proof: true,
      days: 30,
      bytes: Buffer.from('Customer sign-off recorded at reception.').toString('base64'),
    }
    await job({ ...addr, ...ref(j), name: '../record.txt' }, 422, 'service')
    await job({ ...addr, ...ref(j), name: 'record.png', type: 'image/png' }, 422, 'service')
    await perform('attach', addr)
    const assigned = await job(null, 200, 'service')
    assert.equal(assigned.appointments.length, 0)
    assert.ok(assigned.scopes[id].includes(input.scope))
    assert.ok(!JSON.stringify(assigned).includes(token))
    const file = { op: 'file', id: j.id, file: j.files[0].id }
    assert.equal((await job(file, 200, 'service')).bytes, addr.bytes)
    await job(file, 401, 'public')
    await job(file, 403, 'second')
    await job(file, 403, 'manager')
    await job({ op: 'save', previous: ref(j), input: { ...task, site: otherSite, asset: '' } }, 409)

    await expire(file.file)
    await job(file, 410, 'service')
    for (let i = 0; i < j.tasks.length; i++) await perform('task', { index: i, done: true })
    const sample = Buffer.alloc(32044)
    sample.write('RIFF')
    sample.write('WAVEfmt ', 8)
    sample.write('data', 36)
    for (const [n, x] of [
      [4, 32036],
      [16, 16],
      [24, 16000],
      [28, 32000],
      [40, 32000],
    ])
      sample.writeUInt32LE(x, n)
    for (const [n, x] of [
      [20, 1],
      [22, 1],
      [32, 2],
      [34, 16],
    ])
      sample.writeUInt16LE(x, n)
    const { text } = await job(
      { op: 'dictate', ...ref(j), bytes: sample.toString('base64'), type: 'wav' },
      200,
      'service',
    )
    await perform('draft', { text, ai: true })
    assert.equal(j.report.items[1].price, '')
    assert.equal(j.report.items[1].quantity, '')
    const report = j.report
    await perform('draft', { text, ai: false })
    assert.deepEqual(j.report, report)
    await job({ op: 'approve', ...ref(j), confirmed: true }, 403)
    await perform('review')
    await job({ op: 'approve', ...ref(j), confirmed: true }, 403, 'service')
    const old = ref(j)
    await perform('approve', { confirmed: true }, 'owner')
    await job({ op: 'approve', ...old, confirmed: true }, 409)
    await job({ op: 'close', ...ref(j) }, 409)
    await perform('attach', addr)
    await job({ op: 'close', ...ref(j) }, 403, 'service')
    await perform('close', {}, 'owner')
    assert.ok(j.closed)

    await job(
      { op: 'dictate', ...ref(j), bytes: sample.toString('base64'), type: 'wav' },
      403,
      'service',
    )
    return { win, other, c, jobId: j.id }
  }
}
