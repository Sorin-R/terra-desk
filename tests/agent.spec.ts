import { waitForBudget } from './request-budget.ts'
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('Private skills, five shadow channels, reviews, outcomes, errors and retention', async ({
  page,
  baseURL,
  request,
}) => {
  const project = process.env.COMPOSE_PROJECT_NAME
  test.skip(
    !project?.startsWith('terra-test-agent-') ||
      process.env.PILOT_TEST_PROJECT !== project ||
      baseURL !== 'http://127.0.0.1:14312',
    'Isolated Docker only',
  )
  test.setTimeout(280000)
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  const sql = (q: string) =>
    compose(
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
      '-At',
      '-c',
      q,
    )
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const url = '/v1/agent/'
  let active = 'main'
  const get = async (path: string) =>
    (await page.request.get(url + path, { headers: { 'x-desk-business': active } })).json()
  const post = (path: string, data: object) =>
    page.request.post(url + path, {
      headers: { origin: baseURL!, 'x-desk': '1', 'x-desk-business': active },
      data,
    })
  const seed = (
    n: number,
    channel: string,
    pending = false,
    details = 'Please quote for a booking website within six weeks. Contact test@example.org or 07890 123456.',
    account = 'email',
  ) => {
    const id = '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
    const source = {
      subject: 'Test enquiry ' + n,
      details,
      name: 'Fixture',
      email:
        n === 901
          ? 'donotreply@upwork.com'
          : n === 902
            ? 'upwork@t.upwork.com'
            : n === 9 || n === 1 || n === 15
              ? 'buyer@example.test'
              : 'other' + n + '@example.test',
      messageId: '<sale-' + n + '@example.test>',
      flags: [],
    }
    const seal = compose(
      'exec',
      '-T',
      'api',
      'node',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `import {seal} from './packages/database/shadow.ts';console.log(seal({source:${JSON.stringify(source)},brief:'Brief',draft:'Draft',route:'lead'},'${id}').toString('hex'))`,
    )
    sql(
      `INSERT INTO ${pending ? 'filter_pending' : 'shadow_enquiries'}(account,id,fingerprint,channel,folder,validity,uid,received,due,eligible,payload${pending ? ',identities,reason,has_draft' : ''}) VALUES('${account}','${id}','fixture-${n}','${channel}','INBOX','1',${n},now(),now()+interval '1 hour',true,decode('${seal}','hex')${pending ? ",ARRAY['a'],'review',false" : ''})`,
    )
    return id
  }
  expect((await request.get(url + 'upwork')).status()).toBe(401)
  expect((await request.get(url + 'settings')).status()).toBe(401)
  sql(
    "INSERT INTO shadow_watch(status,scope,folder,last_ok) VALUES('online','folder','INBOX',now())",
  )
  const previous = seed(9, 'email')
  expect(sql('SELECT count(*) FROM agent_tasks')).toBe('0')
  await page.goto('/#skills')
  await page
    .getByLabel('Access code')
    .fill(compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await expect(button('New skill')).toBeVisible()
  await page.screenshot({ path: join(tmpdir(), 'terra-g-skills.png') })
  await button('Channels').click()
  await page.getByLabel('Allow OpenAI', { exact: false }).check()
  await button('My skills').click()
  await button('Library').click()
  await button('Add Subscriptions').click()
  await button('New skill').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name', { exact: true }).fill('Bookings')
  await dialog.getByLabel('When to use this skill').fill('Booking enquiries')
  await dialog.getByLabel('Instructions').fill('Include booking advice')
  await button('Apply changes').click()
  await button('Edit Bookings').click()
  await dialog.getByLabel('Name', { exact: true }).fill('Scheduling')
  await button('Apply changes').click()
  await page.locator('.ag input[type=file]').setInputFiles({
    name: 'SKILL.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('---\nname: Existing\ndescription: Test file\n---\nCheck access.'),
  })
  await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Existing')
  await button('Apply changes').click()
  await button('Catalogue').click()
  await button('Edit Website development').click()
  await dialog.getByLabel('Pricing').fill('Estimate only')
  await button('Apply changes').click()
  await button('Save changes').click()
  await expect(page.getByText(/Saved · Changes/)).toBeVisible()
  const saved = await get('settings')
  expect(saved.config.skills).toHaveLength(6)
  expect(saved.config.skills.at(-1).enabled).toBe(false)
  expect(saved.config.products[0].price).toBe('Estimate only')
  expect((await post('settings', { config: saved.config, revision: 0 })).status()).toBe(409)
  expect(sql("SELECT position('Scheduling' in encode(payload,'escape')) FROM agent_config")).toBe(
    '0',
  )
  await button('Test lab').click()
  await button('Test analysis').click()
  await expect(page.getByText('Custom skill applied')).toBeVisible()
  expect(sql('SELECT count(*) FROM agent_tasks')).toBe('0')
  const ids = ['email', 'quote', 'messenger', 'instagram', 'whatsapp'].map((c, i) =>
    seed(i + 1, c, c === 'whatsapp', i === 1 ? 'We offer web design' : undefined),
  )
  await expect.poll(async () => (await get('stats')).total, { timeout: 25000 }).toBe(5)
  expect(sql("SELECT count(*) FROM agent_tasks WHERE sorted OR mode!='shadow'")).toBe('0')
  expect(sql('SELECT count(*) FROM shadow_enquiries WHERE archived OR read_at IS NOT NULL')).toBe(
    '0',
  )
  expect(sql('SELECT count(*) FROM inbox_delivery')).toBe('0')
  expect(sql('SELECT count(*) FROM filter_pending')).toBe('1')
  expect((await get('stats')).sales).toBe(4)
  await page.goto('/#hostinger')
  const qualified = button('Qualified')
  await expect(qualified).toHaveAttribute('aria-pressed', 'true')
  await expect(qualified.locator('strong')).toHaveText('3')
  await expect(page.getByLabel('AI category')).toHaveValue('lead')
  await expect(page.locator('.ledger button')).toHaveCount(3)
  await expect(page.locator('.ledger')).not.toContainText('Test enquiry 2')
  const assessed = page.locator('.message-trigger').filter({ hasText: 'Test enquiry 1' })
  await expect(assessed.locator('.uw-reason')).not.toBeEmpty()
  await page.setViewportSize({ width: 1160, height: 830 })
  await page.screenshot({ path: join(tmpdir(), 'terra-qualified.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: join(tmpdir(), 'terra-qualified-mobile.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 800 })
  await button('All messages').click()
  await expect(page.locator('.ledger button')).toHaveCount(5)
  await expect(qualified.locator('strong')).toHaveText('3')
  await qualified.click()
  await button('Quote Forms').click()
  await expect(page.locator('.ledger')).toContainText('Test enquiry 2')
  await expect(page.getByLabel('AI category')).toHaveValue('all')
  await page.reload()
  await expect(qualified).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.ledger button')).toHaveCount(3)
  await page.locator('.ledger button').filter({ hasText: 'Test enquiry 1' }).click()
  await expect(page.getByText('Custom skill applied')).toBeVisible()
  await expect(button('Draft reply')).toBeVisible()
  await button('Draft reply').click()
  await expect(page.locator('.sales-output')).toContainText('six-week target')
  await expect(page.locator('.sales-output')).toContainText('1 earlier exchange')
  await button('Estimate').click()
  await expect(button('Draft estimate')).toBeDisabled()
  await page.getByLabel('Unit price').fill('875')
  await page.getByLabel('Quantity').fill('2')
  await button('Draft estimate').click()
  await expect(page.locator('.sales-letter').last()).toContainText('£1,750')
  await expect(button('Use in local draft')).toBeDisabled()
  await page.getByLabel('I have checked the').check()
  await expect(button('Use in local draft')).toBeEnabled()
  await button('Use in local draft').click()
  await expect(page.getByLabel('Local draft')).toHaveValue(/Estimated total: £1,750/)
  await button('Preview reply').click()
  await expect(page.locator('.reply-preview')).toContainText('buyer@example.test')
  await expect(page.locator('.reply-preview')).toContainText('£1,750')
  await expect(button('Send')).toBeDisabled()
  await button('Back to edit').click()
  await button('Quotation').click()
  await page.getByLabel('Unit price').fill('395')
  await button('Draft quotation').click()
  await expect(page.locator('.sales-output')).toContainText('Quoted total: £395')
  await expect(button('Use in local draft')).toBeDisabled()
  expect(sql('SELECT count(*) FROM inbox_delivery')).toBe('0')
  await button('Confirm or correct').click()
  await page.getByLabel('Deal outcome').selectOption('won')
  await page.getByLabel('Deal value').fill('1750')
  await page.getByLabel('Use the masked quote').check()
  await button('Save AI review').click()
  await expect(button('Edit review')).toBeVisible()
  expect(await get('stats')).toMatchObject({
    reviewed: 1,
    agree: 1,
    won: 1,
    wonValue: 1750,
  })
  const decision = {
    category: 'support',
    product: '',
    reuse: false,
    note: 'Prior order',
    outcome: 'open',
    value: null,
  }
  expect((await post('messages/' + ids[0] + '/feedback', { version: 1, decision })).status()).toBe(
    409,
  )
  expect((await post('messages/' + ids[1] + '/feedback', { version: 1, decision })).status()).toBe(
    200,
  )
  expect(await get('stats')).toMatchObject({
    reviewed: 2,
    agree: 1,
    categories: { support: 1 },
  })
  const inbox = await (await page.request.get('/v1/shadow')).json()
  const corrected = inbox.entries.find((e: { id: string }) => e.id === ids[1])
  expect(corrected).toMatchObject({ classification: 'support', reason: null })
  expect(JSON.stringify(inbox)).not.toContain('Prior order')
  expect(corrected).not.toHaveProperty('verdict')
  const changeLead = (category: string, version: number) =>
    post('messages/' + ids[1] + '/feedback', {
      version,
      decision: { ...decision, category },
    })
  expect((await changeLead('lead', 2)).status()).toBe(200)
  const leads = async () => (await page.request.get('/v1/shadow?category=lead')).json()
  expect(await leads()).toMatchObject({ qualified: 4, total: 4 })
  expect((await changeLead('product', 3)).status()).toBe(200)
  expect(await leads()).toMatchObject({ qualified: 3, total: 3 })
  await page.goto('/#sales')
  await expect(page.locator('.deal-card')).toHaveCount(4)
  await page.setViewportSize({ width: 1360, height: 915 })
  await page.screenshot({ path: join(tmpdir(), 'terra-sales.png') })
  const assistantButton = page.getByRole('button', {
    name: 'Sales assistant',
    exact: true,
  })
  await expect(assistantButton).toHaveCount(4)
  const launch = page
    .locator('.sales-column article')
    .filter({ hasText: 'Messenger' })
    .getByRole('button', { name: 'Sales assistant' })
  const checkAssistant = async () => {
    const count = sql('SELECT count(*) FROM sales_requests')
    await launch.click()
    await expect(page.locator('.sales-editor')).toHaveCount(1)
    await expect(
      page.locator('.sales-first').getByRole('button', { name: 'Draft reply' }),
    ).toBeInViewport()
    await expect(page.locator('.sales-editor')).toContainText('Sales assistant')
    expect(sql('SELECT count(*) FROM sales_requests')).toBe(count)
    await page.getByRole('link', { name: 'Sales pipeline' }).click()
    await expect(launch).toBeVisible()
  }
  await checkAssistant()
  const board = await get('sales')
  expect(
    board.deals.filter((d: { deal: { stage: string } }) => d.deal.stage === 'won'),
  ).toHaveLength(1)
  const third = board.deals.find((d: { id: string }) => d.id === ids[2])
  const old = {
    revision: third.revision,
    assessment: third.assessment,
    settings: third.settings,
    deal: { ...third.deal, note: 'PRIVATE_NOTE', remind: '2020-01-01' },
  }
  expect((await post('sales/' + ids[2], old)).ok()).toBe(true)
  expect((await post('sales/' + ids[2], old)).status()).toBe(409)
  expect(sql("SELECT position('PRIVATE_NOTE' in encode(payload,'escape')) FROM sales_deals")).toBe(
    '0',
  )
  await page.reload()
  const target = page.locator('[data-stage=quoted]')
  await page.locator('.deal-card').filter({ hasText: 'Messenger' }).dragTo(target)
  await expect(target.locator('.deal-card')).toHaveCount(1)
  await page.locator('.sales .ag-nav button').filter({ hasText: 'Follow-ups' }).click()
  await expect(page.locator('.sales-row [data-due=true]')).toHaveCount(1)
  await page
    .locator('.sales-row')
    .filter({ hasText: '2020' })
    .getByRole('button', { name: 'Done' })
    .click()
  await expect(page.locator('.sales-row [data-due=true]')).toHaveCount(0)
  await button('Customers').click()
  await expect(page.locator('.sales-customer')).toHaveCount(4)
  await button('Performance').click()
  await expect(page.getByText('Revenue by channel')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.sales .ag-nav button').filter({ hasText: 'Pipeline' }).click()
  await page.screenshot({ path: join(tmpdir(), 'terra-sales-mobile.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await checkAssistant()
  await button('Preferences').click()
  await page.getByLabel('Use masked conversation history').uncheck()
  await page.getByLabel('Estimate approval').selectOption('catalogue')
  await button('Save preferences').click()
  await expect.poll(async () => (await get('settings')).config.sales.memory).toBe(false)
  const fresh = await get('sales/' + ids[2])
  const draftInput = {
    kind: 'estimate',
    revision: fresh.item.revision,
    assessment: fresh.item.assessment,
    settings: fresh.item.settings,
    rate: 125,
    units: 1,
    memory: true,
  }
  expect((await post('sales/' + ids[2] + '/draft', draftInput)).status()).toBe(400)
  const noMemory = await post('sales/' + ids[2] + '/draft', {
    ...draftInput,
    kind: 'followup',
    rate: null,
  })
  expect(await noMemory.json()).toMatchObject({ context: 0, kind: 'followup' })
  await waitForBudget(page)
  await page.goto('/#reports')
  await expect(
    page.getByRole('button', { name: 'Booked sales £1,750.00 1 record', exact: true }),
  ).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#skills')
  await expect(button('New skill')).toBeVisible()
  await page.screenshot({ path: join(tmpdir(), 'terra-g-mobile.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await button('Edit Scheduling').click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect((await post('messages/' + previous + '/analyse', {})).ok()).toBe(true)
  await expect.poll(async () => (await get('stats')).total, { timeout: 12000 }).toBe(6)
  sql("SELECT filter_admit('" + ids[4] + "')")
  expect(sql('SELECT count(*) FROM agent_tasks')).toBe('6')
  sql("DELETE FROM shadow_enquiries WHERE id='" + ids[4] + "'")
  expect(sql('SELECT count(*) FROM agent_tasks')).toBe('5')
  saved.config.modes.email = 'off'
  saved.config.modes.instagram = 'automatic'
  expect((await post('settings', { config: saved.config, revision: 2 })).ok()).toBe(true)
  seed(10, 'email')
  seed(11, 'instagram')
  const failure = seed(12, 'quote', false, 'FAIL')
  await expect
    .poll(() => sql('SELECT count(*) FROM agent_tasks WHERE sorted'), {
      timeout: 15000,
    })
    .toBe('1')
  await expect
    .poll(() => sql("SELECT attempt FROM agent_tasks WHERE id='" + failure + "'"), {
      timeout: 12000,
    })
    .toBe('1')
  sql("UPDATE agent_tasks SET available=now() WHERE id='" + failure + "'")
  await expect.poll(async () => (await get('stats')).failed, { timeout: 16000 }).toBe(1)
  expect(sql('SELECT count(*) FROM agent_tasks')).toBe('7')
  sql("DELETE FROM shadow_enquiries WHERE id='" + ids[2] + "'")
  expect(sql("SELECT count(*) FROM sales_deals WHERE id='" + ids[2] + "'")).toBe('0')
  expect(sql("SELECT count(*) FROM sales_requests WHERE enquiry='" + ids[2] + "'")).toBe('0')
  expect(sql('SELECT count(*) FROM inbox_delivery')).toBe('0')
  await page.goto('/#settings')
  await button('Add business').click()
  await page.locator('.accounts').getByLabel('Business name').fill('Blue Studio')
  await button('Create business').click()
  await expect(button('Blue Studio')).toHaveAttribute('aria-pressed', 'true')
  active = (await get('accounts')).businesses.find(
    (b: { name: string }) => b.name === 'Blue Studio',
  ).id
  const isolatedHeaders = { 'x-desk-business': active, origin: baseURL!, 'x-desk': '1' }
  const readOther = (path: string) => page.request.get('/v1/' + path, { headers: isolatedHeaders })
  await expect(page.getByLabel('Active business')).toHaveValue(active)
  await expect(page.locator('.connect-layout').getByText('Saved', { exact: true })).toHaveCount(0)
  await expect(page.locator('.connect-layout')).not.toContainText('Messenger')
  expect((await get('accounts')).accounts).toEqual([])
  expect((await get('settings')).ready).toBe(false)
  expect((await get('stats')).total).toBe(0)
  expect((await get('sales')).deals).toEqual([])
  expect(await (await readOther('shadow')).json()).toMatchObject({
    total: 0,
    entries: [],
    meta: [],
    receivedByChannel: {},
  })
  expect(await (await readOther('mail')).json()).toEqual([])
  expect(await (await readOther('shadow/metrics')).json()).toEqual({})
  for (const path of [
    'shadow?scope=main',
    'shadow?scope=email',
    'shadow/' + previous,
    'agent/upwork',
    'agent/messages/' + previous,
    'agent/sales/' + previous,
    'agent/settings?business=main',
    'delivery-check',
  ]) {
    expect((await readOther(path)).status(), path).toBe(404)
  }
  expect(
    (
      await page.request.post('/v1/shadow/' + previous + '/labels', {
        headers: isolatedHeaders,
        data: { read: true },
      })
    ).status(),
  ).toBe(404)
  expect(
    (
      await page.request.post('/v1/mail/' + previous + '/preview', {
        headers: isolatedHeaders,
        data: {},
      })
    ).status(),
  ).toBe(404)
  expect(
    (
      await page.request.post('/v1/connections/messenger/save', {
        headers: isolatedHeaders,
        data: {},
      })
    ).status(),
  ).toBe(404)
  expect(
    (await (await readOther('connections')).json()).every(
      (c: { saved: string[]; legacy: boolean }) => !c.saved.length && !c.legacy,
    ),
  ).toBe(true)
  await page.locator('.connections').screenshot({ path: join(tmpdir(), 'terra-empty-studio.png') })
  await page.goto('/#hostinger')
  await expect(page.getByText('No accounts connected to Blue Studio.')).toBeVisible()
  await page.goto('/#settings')
  await button('Add account').click()
  const region = page.locator('.accounts')
  await region.getByLabel('Account label').fill('Studio enquiries')
  await region.getByLabel('Mailbox address').fill('team@studio.test')
  await region.getByLabel('Mailbox password').fill('fixture-credentials-only')
  await button('Verify and save').click()
  await expect(region.getByText('Studio enquiries')).toBeVisible()
  await region.scrollIntoViewIfNeeded()
  await region.screenshot({ path: join(tmpdir(), 'terra-account-mobile.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1360, height: 912 })
  await region.screenshot({ path: join(tmpdir(), 'terra-account.png') })
  const directory = await get('accounts')
  expect(JSON.stringify(directory)).not.toContain('fixture-credentials-only')
  const acc = directory.accounts.find((a: { label: string }) => a.label === 'Studio enquiries')
  const business = acc.business
  const otherSettings = 'settings?business=' + business
  const blank = await get(otherSettings)
  expect(blank.config).toMatchObject({
    consent: false,
    business: 'Blue Studio',
    products: [],
    skills: [],
  })
  expect(business).toBe(active)
  expect(directory.accounts).toHaveLength(1)
  expect(
    (
      await page.request.post(url + 'accounts', {
        headers: { ...isolatedHeaders, 'x-desk-business': 'main' },
        data: {
          business: 'main',
          provider: 'hostinger',
          address: 'TEAM@studio.test',
          label: 'Duplicate',
          token: 'fixture-credentials-only',
        },
      })
    ).status(),
  ).toBe(409)
  expect(
    (
      await page.request.post(url + 'accounts/state', {
        headers: { ...isolatedHeaders, 'x-desk-business': 'main' },
        data: { id: acc.id, active: false },
      })
    ).status(),
  ).toBe(404)
  const held = seed(16, 'email', true, undefined, acc.id)
  expect((await (await readOther('inbox-filter/email/review')).json()).total).toBe(1)
  expect(
    (
      await page.request.post('/v1/inbox-filter/email/review', {
        headers: { ...isolatedHeaders, 'x-desk-business': 'main' },
        data: { id: held, action: 'admit' },
      })
    ).status(),
  ).toBe(404)
  expect(
    (
      await page.request.post('/v1/inbox-filter/email/review', {
        headers: isolatedHeaders,
        data: { id: held, action: 'discard' },
      })
    ).ok(),
  ).toBe(true)
  const filterUrl = '/v1/inbox-filter/email/filters'
  expect(
    (
      await page.request.post(filterUrl, {
        headers: isolatedHeaders,
        data: {
          action: 'add',
          revision: 0,
          account: acc.id,
          address: 'rule@example.test',
          decision: 'approve',
          label: 'Studio rule',
        },
      })
    ).ok(),
  ).toBe(true)
  expect((await (await readOther('inbox-filter/email/filters')).json()).contacts).toHaveLength(1)
  expect(JSON.stringify(await (await page.request.get(filterUrl)).json())).not.toContain(
    'Studio rule',
  )
  compose(
    'exec',
    '-T',
    'api',
    'node',
    '--import',
    'tsx',
    '--input-type=module',
    '-e',
    `import {writeSettings} from './packages/workflows/connection-env.ts';writeSettings('/connections/businesses/${business}/openai',{OPENAI_API_KEY:'synthetic-studio'})`,
  )
  expect((await get('settings')).ready).toBe(true)
  const before = seed(14, 'email', false, undefined, acc.id)
  expect(sql("select count(*) from agent_tasks where id='" + before + "'")).toBe('0')
  const alt = {
    ...saved.config,
    business: 'Blue Studio',
    modes: { ...saved.config.modes, email: 'shadow' },
    sales: { ...saved.config.sales, memory: true },
  }
  expect((await post(otherSettings, { revision: 0, config: alt })).status()).toBe(200)
  expect((await (await page.request.get(url + 'settings')).json()).config.business).not.toBe(
    'Blue Studio',
  )
  const key = seed(15, 'email', false, undefined, acc.id)
  await expect
    .poll(async () => (await get('messages/' + key))?.result?.category, { timeout: 18000 })
    .toBe('lead')
  const summary = await (await readOther('shadow?scope=' + business)).json()
  expect(summary.total).toBe(2)
  expect(summary.qualified).toBe(1)
  const sale = (await get('sales/' + key)).item
  expect(sale.business).toBe(business)
  const out = await post('sales/' + key + '/draft', {
    ...draftInput,
    kind: 'reply',
    rate: null,
    revision: sale.revision,
    settings: sale.settings,
    assessment: sale.assessment,
  })
  expect(await out.json()).toMatchObject({ context: 0 })
  expect((await page.request.get('/v1/shadow/' + key)).status()).toBe(404)
  expect((await page.request.get('/v1/shadow?scope=' + acc.id)).status()).toBe(404)
  const headers = isolatedHeaders
  const path = '/v1/shadow/' + key + '/'
  const preview = await (
    await page.request.post(path + 'preview', {
      headers,
      data: { body: 'Studio reply test', version: 0 },
    })
  ).json()
  expect(preview.from).toBe('team@studio.test')
  compose(
    'exec',
    '-T',
    'api',
    'node',
    '--input-type=module',
    '-e',
    `import {ImapFlow} from 'imapflow';const c=new ImapFlow({host:'imap',port:3143,auth:{user:'desk',pass:'fixture'},secure:false,doSTARTTLS:false,logger:false});await c.connect();await c.mailboxCreate('Sent');await c.logout()`,
  )
  const approved = { ...preview, confirm: true, version: 0 }
  expect(
    (
      await page.request.post(path + 'send', {
        headers,
        data: { ...approved, from: 'hello@studio.test' },
      })
    ).status(),
  ).toBe(412)
  expect((await post('accounts/state', { id: acc.id, active: false })).ok()).toBe(true)
  expect((await page.request.post(path + 'send', { headers, data: approved })).status()).toBe(409)
  expect((await post('accounts/state', { id: acc.id, active: true })).ok()).toBe(true)
  expect((await page.request.post(path + 'send', { headers, data: approved })).ok()).toBe(true)
  await expect
    .poll(() => sql("SELECT state FROM pilot_reply WHERE enquiry='" + key + "'"), {
      timeout: 12000,
    })
    .toBe('accepted')
  await expect
    .poll(
      () =>
        sql(
          "SELECT s.account FROM sent_copies s JOIN pilot_reply p ON p.id=s.id WHERE p.enquiry='" +
            key +
            "' AND s.state='saved'",
        ),
      { timeout: 25000 },
    )
    .toBe(acc.id)
  await page.goto('/#hostinger')
  await page
    .getByRole('combobox', { name: 'Business or account' })
    .selectOption(acc.id, { timeout: 9000 })
  await expect(page.locator('.ledger button')).toHaveCount(1)
  await expect(page.locator('.ledger')).toContainText('Studio enquiries')
  await button('New email').click()
  await page
    .getByRole('combobox', { name: 'From', exact: true })
    .selectOption(acc.id, { timeout: 9000 })
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toHaveValue(acc.id)
  await page.getByLabel('Active business').selectOption('main')
  await expect(page.getByLabel('Active business')).toHaveValue('main')
  await expect(page.locator('.inbox-health')).toContainText('hello@studio.test')
  await expect(page.locator('.ledger')).not.toContainText('Studio enquiries')
  active = 'main'
  const upwork = await page.request.get(url + 'upwork')
  expect(upwork.status()).toBe(200)
  expect(upwork.headers()['cache-control']).toContain('no-store')
  expect((await page.request.get(url + 'upwork?view=invalid')).status()).toBe(400)
  expect((await upwork.json()).counts.all).toBe(0)
  const admitted = seed(901, 'email')
  const upHeld = seed(902, 'email', true)
  const prefs = await get('settings')
  prefs.config.modes.email = 'shadow'
  expect((await post('settings', { config: prefs.config, revision: prefs.revision })).ok()).toBe(
    true,
  )
  const index = () =>
    compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'scripts/upwork-history.ts', 'index')
  expect(index()).toContain('marked: 2')
  expect(index()).toContain('marked: 0')
  await expect.poll(async () => (await get('upwork')).counts.qualified, { timeout: 30000 }).toBe(2)
  const offers = await get('upwork?view=qualified')
  expect(offers.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: admitted,
        held: false,
        skills: expect.arrayContaining(['Upwork opportunity fit']),
      }),
      expect.objectContaining({ id: upHeld, held: true }),
    ]),
  )
  expect(sql("SELECT filter_admit('" + upHeld + "')")).toBe('t')
  expect((await get('upwork')).counts.all).toBe(2)
  const combined=await (await page.request.get('/v1/shadow')).json()
  expect(combined.receivedByChannel.upwork.retained).toBe(2)
  expect(combined.entries.filter((v:{upwork:boolean})=>v.upwork)).toHaveLength(2)
  const ordinary=await (await page.request.get('/v1/shadow?channel=email')).json()
  expect(ordinary.entries.some((v:{upwork:boolean})=>v.upwork)).toBe(false)
  expect((await get('upwork')).items.every((m: { held: boolean }) => !m.held)).toBe(true)
  expect(
    sql(
      "SELECT count(*) FROM inbox_delivery WHERE enquiry IN ('" + upHeld + "','" + admitted + "')",
    ),
  ).toBe('0')
})
