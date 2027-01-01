import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'

// Run against a disposable HTTPS fixture with one pre-approved phone FAQ.
export async function verifyPhone({ call, post, tasks, unpublish, makeOpen }) {
  const sid = () => randomBytes(16).toString('hex')
  await call(null, 401, 'none')
  await call(null, 403, 'staff')
  const board = await call()
  assert.equal(board.active, null)
  const settings = {
    op: 'enable',
    account: 'AC' + sid(),
    token: sid(),
    line: '+442079460100',
    tester: '+447700900111',
    staff: '+442079460102',
    faqs: [board.choices[0].key],
    reviewed: true,
  }
  await call({ ...settings, reviewed: false }, 422)
  await call({ ...settings, staff: settings.tester }, 422)
  await call(settings, 403, 'staff')
  await call(settings)
  await call(settings, 409)
  const enabled = await call()
  assert.ok(!JSON.stringify(enabled).includes(settings.token))
  assert.equal((await call(null, 200, 'other')).active, null)
  const prefix = enabled.active.url.slice(0, -5)
  let id = 'CA' + sid()
  const send = async (step, params = {}, code = 200, headers = {}, suffix = '') => {
    const url = prefix + step
    const fields = {
      AccountSid: settings.account,
      CallSid: id,
      Direction: 'inbound',
      From: settings.tester,
      To: settings.line,
      ...params,
    }
    const sig = createHmac('sha1', settings.token).update(url)
    for (const k of Object.keys(fields).sort()) sig.update(k).update(fields[k])
    const { status, xml } = await post(
      url,
      new URLSearchParams(fields).toString() + suffix,
      sig.digest('base64'),
      headers,
    )
    assert.equal(status, code, step + ' HTTP ' + status)
    return xml
  }
  assert.equal((await post(prefix + 'start', '', 'bad')).status, 403)
  await send('start', { From: settings.staff }, 403)
  await send('start', { To: settings.staff }, 403)
  await send('start', { Direction: 'outbound-api' }, 403)
  await send('start?x=1', {}, 403)
  await send('start', {}, 403, { 'x-desk-business': 'main' })
  await send('start', {}, 403, {}, '&Digits=0&Digits=1')
  assert.equal((await call()).count, 0)
  const end = '<Response><Hangup/></Response>'
  assert.equal(await send('confirm', { Digits: '1' }), end)
  const welcome = await send('start')
  assert.match(welcome, /input="dtmf"/)
  assert.doesNotMatch(welcome, /Record|input="speech/)
  assert.equal(await send('speech', { SpeechResult: 'skip' }), end)
  assert.match(await send('menu', { Digits: '1' }), /input="speech dtmf"/)
  const question = { SpeechResult: board.choices[0].question, Confidence: '0.95' }
  assert.match(await send('speech', question), /Oak &amp; Pine/)
  const results = await Promise.all([
    send('confirm', { Digits: '1' }),
    send('confirm', { Digits: '1' }),
  ])
  assert.equal(results.filter((x) => x === end).length, 1)
  assert.equal(results.filter((x) => x.includes('saved')).length, 1)
  const { calls } = await call()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].number, settings.tester)
  assert.equal(calls[0].uncertain, false)
  assert.equal((await call(null, 200, 'other')).calls.length, 0)
  const close = { op: 'close', id: calls[0].id }
  await tasks(close.id, false)
  await call(close, 409, 'other')
  await call(close)
  await call(close, 409)
  await tasks(close.id, true)
  assert.equal(await send('start'), end)
  await unpublish()
  id = 'CA' + sid()
  await send('start')
  await send('menu', { Digits: '1' })
  assert.doesNotMatch(await send('speech', question), /Oak/)
  await send('confirm', { Digits: '2' })
  assert.equal((await call()).calls.length, 0)
  await makeOpen()
  id = 'CA' + sid()
  await send('start')
  const transfers = await Promise.all([
    send('menu', { Digits: '0' }),
    send('menu', { Digits: '0' }),
  ])
  assert.equal(transfers.filter((x) => x.includes('<Dial')).length, 1)
  assert.ok(transfers.join('').includes(settings.staff))
  assert.match(await send('transfer', { DialCallStatus: 'busy' }), /callback/)
  await send('confirm', { Digits: '1' })
  assert.equal((await call()).calls[0].uncertain, true)
  id = 'CA' + sid()
  await send('start')
  await send('menu', { Digits: '0' })
  assert.doesNotMatch(await send('transfer', { DialCallStatus: 'completed' }), /Gather/)
  assert.equal((await call()).calls.length, 1)
  for (let i = 4; i < 10; i++) {
    id = 'CA' + sid()
    assert.match(await send('start'), /Gather/)
  }
  id = 'CA' + sid()
  assert.equal(await send('start'), end)
  await call({ op: 'stop' })
  assert.equal((await call()).active, null)
  await send('start', {}, 403)
  assert.equal((await call()).calls.length, 1)
}
