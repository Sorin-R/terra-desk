import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { portable } from '../terra-forms/project.ts'
import { preset, type Directory } from '../terra-forms/model.ts'

test('Desk receivers, live form, existing website, private agent and isolated inbox delivery', async ({
  page,
  baseURL,
  browser,
}) => {
  test.setTimeout(100000)
  const project = process.env.COMPOSE_PROJECT_NAME ?? ''
  test.skip(
    !/^terra-test-forms-[0-9a-f]{8}$/.test(project) ||
      process.env.PILOT_TEST_PROJECT !== project ||
      baseURL !== 'http://127.0.0.1:14337' ||
      process.env.MAILPIT_PORT !== '18337',
    'Isolated Docker only',
  )
  const dc = (...args: string[]) =>
    execFileSync('docker', ['compose', '--env-file', 'scripts/trial.env', '-p', project, ...args], {
      encoding: 'utf8',
    }).trim()
  const sql = (q: string) =>
    dc(
      'exec',
      '-T',
      'db',
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      'desk',
      '-Atq',
      '-c',
      q,
    )
  expect(sql('SELECT count(*) FROM agent_config WHERE consent')).toBe('0')
  sql(
    "INSERT INTO shadow_watch(status,scope,folder,last_ok) VALUES('online','inbox','INBOX',now()) ON CONFLICT DO NOTHING; DELETE FROM terra_forms.links;",
  )
  const api = '/v1/agent/forms'
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const post = (path: string, data: unknown, business = 'main') =>
    page.request.post(path, {
      data,
      headers: { origin: baseURL!, 'x-desk': '1', 'x-desk-business': business },
    })
  const dir = async () => (await (await page.request.get(api)).json()) as Directory
  expect((await page.request.get(api)).status()).toBe(401)
  await page.goto('/')
  await page
    .getByLabel('Access code')
    .fill(dc('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await page.getByTitle('Open Terra Forms').click()
  await button('Connect Terra Desk').click()
  await expect(page.getByText('Connected mailbox')).toBeVisible()
  expect(await page.getByRole('link', { name: 'Open Terra Forms' }).getAttribute('href')).toBe(
    'https://forms.terraconnect.co.uk/',
  )
  const name = 'Quote ' + randomUUID().slice(0, 8)
  const web = preset('Contact')
  web.title = name
  web.origin = 'http://127.0.0.1:18338'
  web.background = 'rgb(15 32 50 / 85%)'
  web.accent = 'hsl(180 100% 50%)'
  web.fields.push({
    label: 'File upload',
    key: 'file',
    type: 'file',
    hint: '',
    half: false,
    options: [],
    required: false,
  })
  // Seed the same immutable publication a pre-upgrade Desk would have stored.
  const webId = randomUUID()
  const json = JSON.stringify(web).replaceAll("'", "''")
  sql(
    `INSERT INTO terra_forms.forms(id,business,draft,published,version,publication,link) SELECT '${webId}',business,'${json}','${json}',1,1,link FROM terra_forms.links WHERE business='main'`,
  )
  expect((await post(api, { id: webId, version: 1, action: 'publish', draft: web })).status()).toBe(
    422,
  )
  await button('Refresh').click()
  await expect(page.getByText(name, { exact: true })).toBeVisible()
  const downloading = page.waitForEvent('download')
  await button('Receiver JSON').click()
  const file = await (await downloading).path()
  expect(JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'))).toEqual(
    portable(webId, web),
  )
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 800 })
  const f = (await dir()).forms.find((f) => f.draft.title === name)!
  const path = '/f/' + f.id
  const visitor = await browser.newPage()
  const hosted = await visitor.goto(baseURL + path)
  expect(hosted?.headers()['x-frame-options']).toBeUndefined()
  expect(hosted?.headers()['content-security-policy']).toContain('frame-ancestors https:')
  await expect(visitor.locator('body')).toHaveCSS('background-color', 'rgba(15, 32, 50, 0.85)')
  await expect(visitor.locator('button')).toHaveCSS('background-color', 'rgb(0, 255, 255)')
  await visitor.getByLabel('Full name').fill('Alex Example')
  await visitor.getByLabel('Email address').fill('visitor@example.test')
  await visitor.getByLabel('How can we help?').fill('A new website')
  await visitor.getByLabel('File upload').setInputFiles({
    name: 'brief.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 sample'),
  })
  await visitor.getByRole('button', { name: 'Send enquiry' }).click()
  await expect(visitor.getByRole('status')).toContainText('Thank you')
  const inbox = await (await page.request.get('/v1/shadow?channel=quote')).json()
  const row = inbox.entries.find((r: { subject: string }) => r.subject === name)
  expect(row.eligible).toBe(true)
  const detail = await (await page.request.get('/v1/shadow/' + row.id)).json()
  expect(detail.customer.email).toBe('visitor@example.test')
  expect(detail.reply.state).toBe('ready')
  expect(await (await page.request.get(api + '/file/' + row.id)).text()).toBe('%PDF-1.7 sample')
  const other = randomUUID()
  sql(`INSERT INTO businesses(id,name) VALUES('${other}','Other')`)
  expect((await post(api + '/connection', { account: 'email' }, other)).status()).toBe(409)
  expect((await post(api, { id: f.id, action: 'pause', version: f.version }, other)).status()).toBe(
    409,
  )
  expect(
    (
      await page.request.get(api + '/file/' + row.id, { headers: { 'x-desk-business': other } })
    ).status(),
  ).toBe(404)
  const fields = JSON.stringify(
    web.fields.map((x) => [x.key, x.key === 'email' ? 'contact_email' : x.key, x.type]),
  )
  const code = `<script src="${baseURL}/forms/existing.js" data-selector="#contact-form" data-fields='${fields}' data-success="Thank you" data-endpoint="${baseURL}${path}"></script>`
  const server = createServer((_, r) => {
    r.setHeader('content-type', 'text/html')
    r.end(
      '<form id="contact-form"><input name="name" value="Taylor"><input name="contact_email" value="taylor@example.test"><input name="details" value="Customer enquiry"><button>Submit</button></form>' +
        code,
    )
  })
  await new Promise<void>((ok) => server.listen(18338, '127.0.0.1', ok))
  try {
    await visitor.goto('http://127.0.0.1:18338/')
    await visitor.getByRole('button').click()
    await expect(visitor.getByRole('status')).toContainText('Thank you')
  } finally {
    server.close()
  }
  const projectJson = portable(randomUUID(), preset('Website chat'))
  expect((await post(api + '/receivers', projectJson, other)).status()).toBe(409)
  const registered = await post(api + '/receivers', projectJson)
  expect(registered.status()).toBe(200)
  const { id, token: key } = await registered.json()
  expect(id).not.toBe(projectJson.formId)
  // Existing chat receivers also notify the mailbox, unlike new server forwards.
  sql(
    `UPDATE terra_forms.forms SET published=jsonb_set(published,'{delivery}','"both"') WHERE id='${id}'`,
  )
  expect(!!key).toBe(true)
  const headers = { authorization: 'Bearer ' + key }
  const url = baseURL + '/f/' + id
  expect((await visitor.request.get(url)).status()).toBe(401)
  expect((await visitor.request.get(url, { headers })).status()).toBe(200)
  const data = {
    submissionId: randomUUID(),
    answers: {
      name: 'A',
      email: 'new@example.test',
      details: 'New website',
      service: 'Consultation',
    },
  }
  for (let i = 0; i < 2; i++)
    expect((await visitor.request.post(url, { headers, data })).status()).toBe(200)
  expect(
    (
      await visitor.request.post(url, {
        headers,
        data: { ...data, answers: { ...data.answers, name: 'B' } },
      })
    ).status(),
  ).toBe(409)
  expect(
    (
      await visitor.request.post(url, {
        headers,
        data: { ...data, answers: { ...data.answers, email: 'bad' } },
      })
    ).status(),
  ).toBe(422)
  await expect
    .poll(
      async () =>
        (await dir()).forms
          .filter((v) => v.id === id || v.id === f.id)
          .map((v) => v.total - v.pending - v.attention)
          .sort(),
      { timeout: 18000 },
    )
    .toEqual([1, 2])
  const mail = (
    await (await page.request.get('http://127.0.0.1:18337/api/v1/messages')).json()
  ).messages.find((m: { Subject: string }) => m.Subject === '[Terra Forms] ' + name)
  expect(mail.To[0].Address).toBe('hello@studio.test')
  const raw = await (
    await page.request.get('http://127.0.0.1:18337/api/v1/message/' + mail.ID + '/raw')
  ).body()
  expect(
    dc(
      'exec',
      '-T',
      'api',
      'node',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `import {ownNotification} from './packages/database/form-notices.ts';console.log(ownNotification(Buffer.from('${raw.toString('base64')}','base64'),'email'))`,
    ),
  ).toBe('true')
  expect(
    sql(
      `SELECT count(*) FROM shadow_enquiries e JOIN terra_forms.receipts r ON r.id=e.id JOIN agent_tasks t ON t.id=e.id WHERE r.form='${id}' AND t.category='lead'`,
    ),
  ).toBe('1')
  const destination = (delivery: string) =>
    sql(
      `UPDATE terra_forms.forms SET published=jsonb_set(published,'{delivery}','"${delivery}"') WHERE id='${webId}'`,
    )
  destination('desk')
  const deskOnly = {
    submissionId: randomUUID(),
    answers: { name: 'Desk Only', email: 'only@example.test', details: 'Inbox only' },
  }
  for (let i = 0; i < 2; i++) {
    const res = await visitor.request.post(baseURL + path, {
      headers: { origin: 'http://127.0.0.1:18338' },
      data: deskOnly,
    })
    expect(res.status()).toBe(200)
  }
  expect(
    sql(
      `SELECT count(*) FROM terra_forms.receipts r JOIN shadow_enquiries e ON e.id=r.id WHERE r.form='${f.id}' AND r.state='desk_only' AND r.notification IS NULL AND e.eligible`,
    ),
  ).toBe('1')
  expect((await dir()).forms.find((v) => v.id === f.id)).toMatchObject({
    total: 3,
    accepted: 2,
    attention: 0,
    pending: 0,
  })
  destination('email')
  const emailOnly = {
    submissionId: randomUUID(),
    answers: {
      name: 'Email Only',
      email: 'only@example.test',
      details: 'Email only delivery',
      file: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.7 sample').toString('base64'),
    },
  }
  for (let i = 0; i < 2; i++) {
    const res = await visitor.request.post(baseURL + path, {
      headers: { origin: 'http://127.0.0.1:18338' },
      data: emailOnly,
    })
    expect(res.status()).toBe(200)
  }
  await expect
    .poll(async () => (await dir()).forms.find((v) => v.id === f.id), { timeout: 16000 })
    .toMatchObject({ total: 4, desk: 3, accepted: 3, pending: 0, attention: 0 })
  expect(
    sql(
      `SELECT count(*) FROM terra_forms.receipts r LEFT JOIN shadow_enquiries e ON e.id=r.id LEFT JOIN agent_tasks t ON t.id=r.id WHERE r.form='${f.id}' AND r.submission='${emailOnly.submissionId}' AND r.enquiry IS NULL AND r.state='accepted' AND r.notification IS NULL AND r.attachment IS NULL AND e.id IS NULL AND t.id IS NULL`,
    ),
  ).toBe('1')
  const copies = (
    await (await page.request.get('http://127.0.0.1:18337/api/v1/messages')).json()
  ).messages.filter((m: { Subject: string }) => m.Subject === '[Terra Forms] ' + name)
  expect(copies.length).toBe(3)
  const delivered = await (
    await page.request.get('http://127.0.0.1:18337/api/v1/message/' + copies[0].ID)
  ).json()
  expect(delivered.Text).toContain('Email only delivery')
  expect(delivered.Text).not.toContain('Terra Desk')
  expect(delivered.Attachments[0].FileName).toBe('attachment.pdf')
  const availability = async () =>
    (await (await visitor.request.get(baseURL + path + '?status=1')).json()).available
  expect(await availability()).toBe(true)
  expect((await post(api, { id: webId, version: 1, action: 'pause' })).ok()).toBe(true)
  await expect.poll(availability).toBe(false)
  expect(
    (
      await visitor.request.post(baseURL + path, {
        headers: { origin: 'http://127.0.0.1:18338' },
        data: emailOnly,
      })
    ).status(),
  ).toBe(404)
  await post(api + '/connection', { account: null })
  expect((await visitor.request.get(url, { headers })).status()).toBe(404)
  expect((await visitor.request.get(baseURL + path)).status()).toBe(404)
  await visitor.close()
})
