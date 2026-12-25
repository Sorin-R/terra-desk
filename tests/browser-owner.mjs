// Run against an isolated disposable Compose project only, with synthetic credentials.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:https'
import { request } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { TOTP, Secret } from 'otpauth'
import { chromium } from '@playwright/test'
const project = process.env.OWNER_TEST_PROJECT
const live = process.env.TEST_LIVE === 'yes'
assert.match(
  project || '',
  live ? /^terra-test-live-[a-f0-9]{8}$/ : /^terra-test-owner-[a-f0-9]{8}$/,
)
const port = live ? 14326 : 14323
const origin = 'https://desk.example.test'
const args = [
  'compose',
  '-p',
  project,
  '--env-file',
  'scripts/trial.env',
  '-f',
  'compose.yaml',
  '-f',
  live ? 'compose.live.yaml' : 'compose.trial.yaml',
]
const dc = (cmd, input) =>
  execFileSync('docker', [...args, ...cmd.split(' ')], {
    env: { ...process.env, DESK_PORT: String(port) },
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim()
assert.equal(dc('port api 3000'), '127.0.0.1:' + port)
const setup = 'exec -T api node --import tsx apps/api/owner.ts '
const email = 'owner@example.test',
  password = randomBytes(24).toString('hex')
const secret = new Secret({ size: 20 }),
  totp = new TOTP({ secret })
const token = () => totp.generate()
const pair = execFileSync(
  process.platform === 'win32' ? process.env.ProgramFiles + '/Git/usr/bin/openssl.exe' : 'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
    '-keyout',
    '-',
    '-out',
    '-',
  ],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
)
const proxy = createServer({ key: pair, cert: pair }, (req, res) => {
  const headers = { ...req.headers, host: 'desk.example.test', 'x-forwarded-proto': 'https' }
  if (headers.origin === local) headers.origin = origin
  const call = request(
    { hostname: '127.0.0.1', port, method: req.method, path: req.url, headers },
    (up) => {
      res.writeHead(up.statusCode, up.headers)
      up.pipe(res)
    },
  )
  call.on('error', () => {
    res.writeHead(502)
    res.end()
  })
  req.pipe(call)
})
proxy.listen(0, '127.0.0.1')
await once(proxy, 'listening')
const local = 'https://127.0.0.1:' + proxy.address().port
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'chrome' } : {})
try {
  const page = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
  })
  const client = page.request
  const enroll = (cmd) => dc(setup + cmd, [email, password, secret.base32, token(), ''].join('\n'))
  if (dc(setup + 'status') === 'tunnel') {
    assert.equal((await client.get(local + '/v1/cases')).status(), 403)
    if (Date.now() % 30000 > 25000) await wait(5100)
    enroll('owner')
  } else {
    enroll('reset-owner')
  }
  dc('restart api')
  dc('up -d --no-deps --wait api')
  assert.equal(dc(setup + 'status'), 'browser')
  assert.equal((await client.get('http://127.0.0.1:' + port + '/v1/cases')).status(), 403)
  assert.equal((await client.get(local + '/v1/cases')).status(), 401)
  const login = (data, from = local) =>
    client.post(local + '/v1/login', { headers: { origin: from, 'x-desk': '1' }, data })
  const data = { email, password, otp: token(), remember: true }
  assert.equal((await login(data, 'https://other.example')).status(), 403)
  assert.equal((await login({ code: '1234567890123456' })).status(), 401)
  assert.equal((await login({ ...data, password: password + 'wrong' })).status(), 401)
  assert.equal((await login({ ...data, otp: 'not-an-otp' })).status(), 401)
  console.log('PASS owner provisioning and host, origin, password and OTP checks')
  await page.goto(local + '/')
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Keep me signed in for 30 days').check()
  await wait(31000 - (Date.now() % 30000))
  data.otp = token()
  await page.getByLabel('Authenticator code').fill(data.otp)
  await page.getByRole('button', { name: 'Open desk' }).click()
  await page.locator(live ? 'button.shadow-link' : '.trial-banner').waitFor({ timeout: 10000 })
  if (live) {
    assert.equal((await client.get(local + '/v1/cases')).headers()['x-desk-stage'], 'live')
    assert.equal(
      (
        await client.post(local + '/v1/fixtures', {
          headers: { origin: local, 'x-desk': '1' },
          data: { source: 'form' },
        })
      ).status(),
      403,
    )
    assert.equal((await client.get(local + '/v1/agent/settings')).status(), 200)
    assert.equal((await client.get(local + '/v1/agent/accounts')).status(), 200)
    assert.equal(await page.getByRole('button', { name: 'Add sample' }).count(), 0)
    console.log('PASS live settings, owner session and sample restrictions')
  }
  const cookie = (await page.context().cookies()).find((c) => c.name === '__Host-terra-desk')
  assert.ok(
    cookie?.httpOnly &&
      cookie.secure &&
      cookie.sameSite === 'Strict' &&
      cookie.expires > Date.now() / 1000 + 29 * 86400,
  )
  assert.equal((await client.get(local + '/v1/cases')).status(), 200)
  assert.equal((await login(data)).status(), 401)
  if (process.env.TEST_RECOVERY === 'yes') {
    const freshOtp = async () => {
      await wait(31000 - (Date.now() % 30000))
      return token()
    }
    const headers = { origin: local, 'x-desk': '1' }
    const issue = local + '/v1/session/recovery-code'
    const reset = local + '/v1/password-reset'
    const visitor = await browser.newPage({
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 844 },
    })
    assert.equal((await visitor.request.post(issue, { headers, data: {} })).status(), 401)
    assert.equal((await visitor.request.post(reset, { data: {} })).status(), 403)
    const first = await client.post(issue, {
      headers,
      data: { email, password, otp: await freshOtp() },
    })
    assert.equal(first.status(), 200)
    const previous = (await first.json()).code
    assert.ok(typeof previous === 'string' && previous.length === 43)

    await page.getByRole('button', { name: 'Account', exact: true }).click()
    await page.getByRole('button', { name: 'Password recovery', exact: true }).click()
    const enrol = page.getByRole('dialog', { name: 'Password recovery' })
    await enrol.getByLabel('Owner email').fill(email)
    await enrol.getByLabel('Current password').fill(password)
    const issuedOtp = await freshOtp()
    await enrol.getByLabel('Authenticator code').fill(issuedOtp)
    await enrol.getByRole('button', { name: 'Generate code' }).click()
    const code = await enrol.locator('code').innerText()
    assert.ok(code.length === 43 && code !== previous)
    await enrol.getByRole('button', { name: 'Done' }).click()
    const next = randomBytes(24).toString('hex')
    const replace = (saved, otp) =>
      visitor.request.post(reset, {
        headers,
        data: { email, code: saved, otp, password: next },
      })
    assert.equal((await replace(code, issuedOtp)).status(), 401)
    await visitor.goto(local + '/')
    await visitor.getByRole('button', { name: 'Forgot password?' }).click()
    const form = visitor.getByRole('dialog', { name: 'Reset password' })
    await form.getByLabel('Owner email').fill(email)
    await form.getByLabel('Recovery code').fill(code)
    await form.getByLabel(/^New password/).fill(next)
    await form.getByLabel('Confirm new password').fill(next)
    const resetOtp = await freshOtp()
    assert.equal((await replace(previous, resetOtp)).status(), 401)
    assert.equal((await client.get(local + '/v1/cases')).status(), 200)
    await form.getByLabel('Authenticator code').fill(resetOtp)
    await form.getByRole('button', { name: 'Change password' }).click()
    await form.getByRole('button', { name: 'Back to sign in' }).waitFor()
    assert.equal((await visitor.request.get(local + '/v1/cases')).status(), 401)
    assert.equal((await client.get(local + '/v1/cases')).status(), 401)
    data.otp = await freshOtp()
    assert.equal((await replace(code, data.otp)).status(), 401)
    assert.equal((await login(data)).status(), 401)
    data.password = next
    assert.equal((await login(data)).status(), 200)
    await visitor.close()
    console.log(
      'PASS saved code rotation, owner password reset, session revocation, replay checks and retained MFA',
    )
  }
  if (process.env.TEST_PREPARATION === 'yes') {
    // Same synthetic owner, session, data and API port. No public routing.
    args.push('-f', 'compose.prepare.yaml')
    dc('up -d --no-deps --wait api')
    const ready = await client.get(local + '/v1/cases')
    assert.equal(ready.status(), 200)
    assert.equal(ready.headers()['x-desk-stage'], 'prepare')
    assert.equal(ready.headers()['x-desk-trial'], undefined)
    await page.reload()
    await page.getByText(/VPS preparation · Read-only/).waitFor({ timeout: 10000 })
    assert.equal(await page.getByRole('button', { name: 'Add sample' }).count(), 0)
    await page.goto(local + '/#settings')
    await page.getByText('Account changes are paused during VPS preparation.').waitFor()
    for (const route of [
      'fixtures',
      'session/recovery-code',
      'password-reset',
      'agent/accounts',
      'agent/setup',
      'agent/test',
      'connections/openai/check',
      'mail/abf8ae0f-9f9e-41be-8835-02e8d17d4a15/send',
      'delivery-check/approve',
    ]) {
      const result = await client.post(local + '/v1/' + route, {
        headers: { origin: local, 'x-desk': '1' },
        data: {},
      })
      assert.equal(result.status(), 403, route)
      assert.match((await result.json()).error, /read-only/)
    }
    assert.equal((await client.get('http://127.0.0.1:' + port + '/v1/cases')).status(), 403)
    console.log('PASS existing session and read-only VPS preparation with external actions blocked')
  }
  assert.equal(
    (
      await client.post(local + '/v1/logout', { headers: { origin: local, 'x-desk': '1' } })
    ).status(),
    200,
  )
  assert.equal((await client.get(local + '/v1/cases')).status(), 401)
  if (process.env.TEST_PREPARATION === 'yes') {
    assert.equal((await login({ code: '1234567890123456' })).status(), 401)
    await wait(31000 - (Date.now() % 30000))
    assert.equal((await login({ ...data, otp: token() })).status(), 200)
    args.splice(-2)
    dc('up -d --no-deps --wait api')
    const back = await client.get(local + '/v1/cases')
    assert.equal(back.status(), 200)
    assert.equal(back.headers()['x-desk-trial'], '1')
    console.log('PASS fresh owner MFA in preparation and return to trial')
  }
  console.log(
    'PASS browser login over local TLS, remembered session, OTP replay rejection and logout',
  )
} finally {
  await browser.close()
  proxy.close()
}
