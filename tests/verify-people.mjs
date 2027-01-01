import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { TOTP } from 'otpauth'

// Only use a disposable installation. The caller supplies a local request adapter
// and IDs for a seeded main-business enquiry, billing client and second business.
export async function verifyPeople(call, owner, { org, message, client }) {
  const people = '/v1/agent/people'
  const login = '/v1/login/team'
  async function check(body = null, code = 200, cookie = owner, business = 'main', path = people) {
    const result = await call(path, body, cookie, business)
    assert.equal(
      result.code,
      code,
      [path, body?.op, code, result.code, result.data?.error].join(' '),
    )
    return result
  }
  const view = async (...args) => (await check(null, 200, ...args)).data
  const profile = { name: 'Robin Jones', email: 'shared@example.test', company: 'Bay Signs' }
  const add = async (name, business = 'main') =>
    (await check({ op: 'create', profile: { ...profile, name } }, 200, owner, business)).data.id
  const person = await add(profile.name),
    target = await add('Alex Jones'),
    other = await add('Harbour Team', org)
  assert.equal(
    (await view()).people.filter((x) => [person, target].includes(x.id) && !x.joined).length,
    2,
  )
  await check({ op: 'link', source: 'message', reference: message, person: other }, 403, owner, org)
  await check({ op: 'link', source: 'client', reference: client, person: other }, 403, owner, org)
  const merge = { op: 'merge', person, target, confirmed: true }
  await check({ ...merge, confirmed: false }, 400)
  await check({ ...merge, target: other }, 409)
  const link = { op: 'link', source: 'message', person, reference: message }
  await check(link)
  await check({ ...link, person: target }, 409)
  await check({ op: 'link', source: 'client', person: target, reference: client })
  await check(merge)
  assert.equal((await view()).people.find((x) => x.id === person).joined, target)
  await check({ ...merge, person: target, target: person }, 409)
  await check({ op: 'undo', person, target })
  assert.equal((await view()).people.find((x) => x.id === person).joined, null)
  const invite = async (role, business) => {
    const email = randomUUID() + '@example.test'
    const body = { op: 'invite', name: 'Test ' + role, email, role }
    const { invite } = (await check(body, 200, owner, business)).data
    assert.ok(invite)
    await check(body, 409, owner, business)
    const { secret } = (await check({ email, invite }, 200, '', business, login)).data
    const credentials = {
      email,
      otp: new TOTP({ secret }).generate(),
      password: randomBytes(24).toString('hex'),
    }
    const { cookie } = await check({ ...credentials, invite }, 200, '', business, login)
    assert.ok(cookie)
    await check({ email, invite }, 401, '', business, login)
    await check(credentials, 401, '', business, login)
    const id = (await view(owner, business)).team.find((u) => u.email === email).id
    return { id, cookie }
  }
  const finance = await invite('finance', 'main')
  const v = await view(finance.cookie)
  assert.equal(v.role, 'finance')
  assert.ok(v.events.some((e) => e.title.includes('Payment recorded')))
  assert.ok(v.events.every((e) => e.source === 'client'))
  assert.deepEqual(v.team, [])
  assert.deepEqual(v.history, [])
  await check(null, 403, finance.cookie, org)
  await check(null, 403, finance.cookie, 'main', '/v1/agent/accounts')
  await check(merge, 403, finance.cookie)
  await check({ op: 'access', id: finance.id, role: 'manager' }, 403, finance.cookie)
  await check({ op: 'access', id: finance.id, role: null })
  await check(null, 401, finance.cookie)
  const service = await invite('service', org)
  const session = await view(service.cookie, 'main', '/v1/cases')
  assert.deepEqual(
    session.staff.businesses.map((b) => b.id),
    [org],
  )
  assert.equal(session.cases, undefined)
  const restricted = await view(service.cookie, org)
  assert.ok(restricted.people.some((p) => p.id === other))
  assert.ok(!restricted.people.some((p) => p.id === person))
  assert.deepEqual(restricted.events, [])
  await check(null, 403, service.cookie)
  await check({ op: 'create', profile }, 403, service.cookie, org)
  const policy = {
    op: 'policy',
    agent: 'Sign assistant',
    tools: ['classify'],
    cap: 10,
    confirmed: true,
  }
  await check(policy, 403, service.cookie, org)
  await check(policy)
  assert.equal((await view(owner, org)).policy, null)
  const history = (await view()).history.map((h) => h.event)
  for (const name of ['Confirmed merge', 'Reversed merge', 'Access revoked', 'Approved AI policy'])
    assert.ok(history.includes(name))
  return { service, person, target }
}

// Supply the real policy runner and a disposable main workspace configured
// by verifyPeople. No provider request is made.
export async function verifyBudget(runTool) {
  let calls = 0
  const test = async () => {
    calls++
    await new Promise((resolve) => setTimeout(resolve, 120))
    return { cost: null }
  }
  await assert.rejects(runTool('main', 'draft', 'Blocked draft', test), /Tool disabled/)
  const outcomes = await Promise.allSettled([
    runTool('main', 'classify', 'First test', test),
    runTool('main', 'classify', 'Second test', test),
  ])
  assert.equal(calls, 1)
  assert.equal(outcomes.filter((r) => r.status === 'fulfilled').length, 1)
  const blocked = outcomes.find((r) => r.status === 'rejected')
  assert.match(blocked.reason.message, /Budget limit/)
  await assert.rejects(runTool('main', 'classify', 'Missing usage', test), /Budget limit/)
  assert.equal(calls, 1)
}
