import { waitForBudget } from './request-budget.ts'
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('Meta callbacks, encrypted inbox, manual approvals and isolated delivery', async ({
  page,
  baseURL,
}) => {
  test.skip(
    !/^terra-test-meta-[a-f0-9]+$/.test(process.env.COMPOSE_PROJECT_NAME ?? '') ||
      baseURL !== 'http://127.0.0.1:14310',
    'Dedicated stack only',
  )
  test.setTimeout(180000)
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  const sql = (q: string) =>
    compose('exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'desk', '-At', '-c', q)
  const inject = (code: string) =>
    compose(
      'exec',
      '-T',
      'api',
      'node',
      '--input-type=module',
      '-e',
      `
 import {createHmac} from 'node:crypto'
 import assert from 'node:assert/strict'
 const url='http://meta-test:3001/webhooks/meta'
 const send=async(ig,mid,text,options={})=>{
 const id=options.account??(ig?'1002':'1001'),body=JSON.stringify({object:ig?'instagram':'page',entry:[{id,messaging:[{sender:{id:'2222'},recipient:{id},timestamp:options.ts??Date.now(),message:{mid,text,is_echo:!!options.echo}}]}]})
 const signature=createHmac('sha256','fixture-meta-only-secret').update(body).digest('hex')
 const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+signature},body:options.tamper?body+' ':body})
 assert.equal(res.status,options.tamper?403:200)
 }
 ${code}`,
    )
  inject(`
 assert.equal((await fetch(url+'?hub.mode=subscribe&hub.verify_token=no&hub.challenge=123')).status,403)
 assert.equal(await (await fetch(url+'?hub.mode=subscribe&hub.verify_token=fixture-verify-token&hub.challenge=123')).text(),'123')
 await send(false,'forged','not accepted',{tamper:true})
 await send(true,'echo','not accepted',{echo:true})
 await send(false,'same','We need a website within six weeks.')
 await send(false,'same','We need a website within six weeks.')
 await send(true,'same','We want an Android app.')
 `)
  expect(sql('SELECT count(*) FROM shadow_enquiries')).toBe('2')
  expect(
    sql("SELECT count(*) FROM shadow_enquiries WHERE position('Android'::bytea IN payload)>0"),
  ).toBe('0')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/#hostinger')
  await page
    .getByLabel('Access code')
    .fill(compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await expect(button('Account')).toBeVisible()
  sql("UPDATE sessions SET authenticated_at=now()-interval '2 days'")
  const headers = { 'X-Desk': '1', origin: baseURL! }
  for (const name of ['Messenger', 'Instagram']) {
    await button(name).click()
    await expect(page.locator('.ledger button')).toHaveCount(1)
    await page.locator('.ledger button').click()
    const id = sql("SELECT id FROM shadow_enquiries WHERE channel='" + name.toLowerCase() + "'")
    const path = '/v1/shadow/' + id
    const draft = { body: 'Reviewed on ' + name, version: 0 }
    const post = (p: string, data: object) => page.request.post(path + p, { headers, data })
    expect((await post('/preview', draft)).status()).toBe(403)
    await page.getByLabel('Local draft').fill(draft.body)
    const preview = page.waitForResponse((r) => r.url().endsWith('/social/preview'))
    await button('Preview reply').click()
    const msg = { ...(await (await preview).json()), confirm: true, version: 0 }
    await expect(page.locator('.reply-preview')).toContainText(name + ' user · 2222')
    await expect(button('Send')).toBeDisabled()
    expect((await post('/social/send', { ...msg, to: 'changed' })).status()).toBe(412)
    expect((await post('/social/send', { ...msg, body: 'edited' })).status()).toBe(412)
    expect(sql("SELECT count(*) FROM meta_reply WHERE enquiry='" + id + "'")).toBe('0')
    await page.getByLabel(/I approve this one message/).check()
    await button('Send').click()
    await expect(page.getByRole('status')).toContainText('Reply accepted by ' + name, {
      timeout: 18000,
    })
    expect((await post('/social/send', msg)).status()).toBe(409)
    await button('Back to Inbox').click()
  }
  expect(sql('SELECT count(*) FROM pilot_reply')).toBe('0')
  expect(sql('SELECT count(*) FROM sent_copies')).toBe('0')
  expect(sql("SELECT count(*) FROM meta_reply WHERE state='accepted'")).toBe('2')
  await page.setViewportSize({ width: 390, height: 844 })
  inject("await send(true,'follow','When can we start?')")
  await expect(page.locator('.ledger button')).toHaveCount(1)
  await expect(page.locator('.ledger')).toContainText('When can we start?', { timeout: 20000 })
  const inbox = await (await page.request.get('/v1/shadow?channel=instagram')).json()
  expect(inbox.total).toBe(1)
  expect(inbox.counts.unread).toBe(1)
  expect(inbox.receivedByChannel.instagram.retained).toBe(2)
  expect(inbox.receivedByChannel.messenger.retained).toBe(1)
  await expect(page.locator('.ledger button')).toHaveAttribute('data-unread', 'true')
  await page.locator('.ledger button').click()
  await expect(page.locator('.chat-history')).toContainText('Reviewed on Instagram')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const follow = sql('SELECT id FROM shadow_enquiries ORDER BY received DESC LIMIT 1')
  const next = '/v1/shadow/' + follow + '/social/'
  const prepared = await (
    await page.request.post(next + 'preview', { headers, data: { version: 0, body: 'One moment' } })
  ).json()
  inject("await send(true,'follow2','We have an update')")
  expect(
    (
      await page.request.post(next + 'send', {
        headers,
        data: { ...prepared, version: 0, confirm: true },
      })
    ).status(),
  ).toBe(409)
  expect(sql('SELECT count(*) FROM meta_reply')).toBe('2')

  inject("await send(false,'promo','Claim your free prize now')")
  const queue = (channel: string) => '/v1/inbox-filter/' + channel + '/review'
  const insta = (await (await page.request.get(queue('instagram'))).json()).items
  expect(insta).toHaveLength(1)
  expect(insta[0].text).toContain('We have an update')
  const promo = (await (await page.request.get(queue('messenger'))).json()).items[0]
  expect(promo.text).toContain('Claim your free prize')
  const decide = (channel: string, id: string, action: string) =>
    page.request.post(queue(channel), { headers, data: { id, action } })
  expect((await decide('instagram', promo.id, 'discard')).status()).toBe(409)
  expect((await decide('messenger', promo.id, 'exclude')).ok()).toBeTruthy()
  inject("await send(false,'held','Can I get a quote?')")
  expect((await (await page.request.get(queue('messenger'))).json()).total).toBe(2)
  expect((await decide('instagram', insta[0].id, 'approve')).ok()).toBeTruthy()
  expect((await decide('messenger', promo.id, 'discard')).ok()).toBeTruthy()
  expect((await (await page.request.get(queue('messenger'))).json()).total).toBe(1)
  const metrics = await (await page.request.get('/v1/shadow/metrics')).json()
  expect(metrics.instagram.retained).toBe(3)
  expect(metrics.messenger.retained).toBe(2)
  for (const [provider, address] of [
    ['messenger', '5001'],
    ['instagram', '5002'],
  ] as const) {
    const response = await page.request.post('/v1/agent/accounts', {
      headers,
      data: {
        provider,
        address,
        label: 'Second ' + provider,
        business: 'main',
        token: 'fixture-credentials-only',
      },
    })
    expect(response.status()).toBe(200)
    const { id } = await response.json()
    inject(
      'await send(' +
        String(provider === 'instagram') +
        ",'same','We need a new website',{account:'" +
        address +
        "'})",
    )
    const entry = sql("SELECT id FROM shadow_enquiries WHERE account='" + id + "'")
    expect(entry).toHaveLength(36)
    const p = '/v1/shadow/' + entry
    expect((await (await page.request.get(p)).json()).history ?? []).toHaveLength(0)
    const preview = await (
      await page.request.post(p + '/social/preview', {
        headers,
        data: { body: 'Secondary response', version: 0 },
      })
    ).json()
    expect(preview.from).toContain(address)
    expect(
      (
        await page.request.post(p + '/social/send', {
          headers,
          data: { ...preview, confirm: true, version: 0 },
        })
      ).status(),
    ).toBe(200)
    await expect
      .poll(() => sql("SELECT state FROM meta_reply WHERE enquiry='" + entry + "'"), {
        timeout: 14000,
      })
      .toBe('accepted')
  }
  // Replace both defaults with a Unified Login account. The running receiver should drop Messenger.
  await page.goto('/#settings')
  await page.getByLabel('Choose connection').selectOption('instagram')
  await page.locator('#META_APP_SECRET').fill('a'.repeat(32))
  await expect(page.locator('#INSTAGRAM_MODE')).toHaveValue('unified')
  await page.locator('#INSTAGRAM_TOKEN').fill('local-instagram-fixture')
  await button('Check Instagram').click()
  await expect(page.getByText(/Instagram confirmed @terra_fixture/)).toBeVisible()
  await button('Save to .env').click()
  await expect(page.getByText(/Instagram saved to a private/)).toBeVisible()
  await expect
    .poll(
      () => sql('SELECT channel FROM meta_watch WHERE account_hash IS NOT NULL ORDER BY channel'),
      { timeout: 15000 },
    )
    .toBe('instagram')
})

test('WhatsApp number setup, isolated webhook, conversation and approved Cloud API reply', async ({
  page,
  baseURL,
}) => {
  test.skip(
    !/^terra-test-meta-[a-f0-9]+$/.test(process.env.COMPOSE_PROJECT_NAME ?? '') ||
      baseURL !== 'http://127.0.0.1:14310',
    'Dedicated stack only',
  )
  test.setTimeout(240000)
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  const sql = (q: string) =>
    compose('exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'desk', '-At', '-c', q)
  const inject = (code: string) =>
    compose(
      'exec',
      '-T',
      'api',
      'node',
      '--input-type=module',
      '-e',
      `
    import {createHmac} from 'node:crypto'
    import assert from 'node:assert/strict'
    const url='http://meta-test:3001/webhooks/whatsapp'
    const send=async(id,text,opts={})=>{
      const value={messaging_product:'whatsapp',metadata:{phone_number_id:opts.phone??'3001'},messages:[{id:'wamid.'+id,from:opts.hidden?undefined:opts.from??'447700900001',from_user_id:opts.alias??(opts.from?undefined:'GB.10000000000000001'),timestamp:String(Math.floor(Date.now()/1000)-(opts.age??0)),type:'text',text:{body:text}}]}
      const body=JSON.stringify({object:'whatsapp_business_account',entry:[{id:'3002',changes:[{field:'messages',value}]}]})
      const signature=createHmac('sha256',(opts.bad?'a':'b').repeat(32)).update(body).digest('hex')
      const r=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+signature},body})
      assert.equal(r.status,opts.bad?403:200)
    }
    ${code}`,
    )
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const headers = { 'X-Desk': '1', origin: baseURL! }
  await page.goto('/#settings')
  await page
    .getByLabel('Access code')
    .fill(compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await expect(button('Account')).toBeVisible()
  await waitForBudget(page, 145)
  sql("UPDATE sessions SET authenticated_at=now()-interval '2 days'")
  await button('WhatsApp').click()
  await page.locator('#WHATSAPP_BUSINESS_ID').fill('3002')
  await page.locator('#WHATSAPP_PHONE_ID').fill('3001')
  await page.locator('#WHATSAPP_TOKEN').fill('whatsapp-test-token-only')
  await page.locator('#WHATSAPP_APP_SECRET').fill('b'.repeat(32))
  await button('Check format').click()
  await button('Save to .env').click()
  await expect(page.getByText(/WhatsApp saved to a private/)).toBeVisible()
  expect(await (await page.request.get('/v1/connections')).text()).not.toContain(
    'whatsapp-test-token-only',
  )
  await expect
    .poll(
      () =>
        sql(
          "SELECT count(*) FROM meta_watch WHERE channel='whatsapp' AND account_hash IS NOT NULL AND verified IS NULL",
        ),
      { timeout: 15000 },
    )
    .toBe('1')
  inject(`
    assert.equal((await fetch(url+'?hub.mode=subscribe&hub.verify_token=no&hub.challenge=wa')).status,403)
    assert.equal(await (await fetch(url+'?hub.mode=subscribe&hub.verify_token=fixture-verify-token&hub.challenge=wa')).text(),'wa')
    await send('bad','forged',{bad:true})
    await send('other','foreign',{phone:'1111'})
    await send('local1','Looking for a website in six weeks.')
    await send('local1','Looking for a website in six weeks.')
  `)
  expect(sql("SELECT count(*) FROM shadow_enquiries WHERE channel='whatsapp'")).toBe('1')
  expect(
    sql(
      "SELECT count(*) FROM shadow_enquiries WHERE channel='whatsapp' AND position('447700900001'::bytea IN payload)>0",
    ),
  ).toBe('0')
  await page.goto('/#hostinger')
  await button('WhatsApp').click()
  await expect(page.locator('.social-status')).toContainText('Last received')
  await expect(page.locator('.ledger button')).toHaveCount(1)
  await page.locator('.ledger button').click()
  await page.getByLabel('Local draft').fill('Reviewed on WhatsApp')
  await button('Preview reply').click()
  await expect(page.locator('.reply-preview')).toContainText('WhatsApp user · 447700900001')
  await expect(page.getByLabel(/Fresh access code/)).toHaveCount(0)
  await expect(button('Send')).toBeDisabled()
  await page.getByLabel(/I approve this one message/).check()
  await button('Send').click()
  await expect(page.getByRole('status')).toContainText('Reply accepted by WhatsApp', {
    timeout: 18000,
  })
  await button('Back to Inbox').click()
  inject(`
    await send('local2','Do you offer ongoing support?')
    await send('expired','Older conversation about a website',{from:'447700900002',age:90000})
  `)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.ledger button')).toHaveCount(2, { timeout: 20000 })
  await page.locator('.ledger button').filter({ hasText: 'ongoing support' }).click()
  await expect(page.locator('.chat-history')).toContainText('Reviewed on WhatsApp')
  await page.getByLabel('Local draft').fill('Check rejection')
  await button('Preview reply').click()
  await page.getByLabel(/I approve this one message/).check()
  await button('Send').click()
  await expect(page.getByRole('status')).toContainText('Meta error 131030', { timeout: 18000 })
  await expect(page.getByRole('status')).not.toContainText('sensitive fixture detail')
  await expect(button('Send')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await button('Back to Inbox').click()
  await page.locator('.ledger button').filter({ hasText: 'Older conversation' }).click()
  await expect(page.getByText(/24-hour reply window has closed/)).toBeVisible()
  await expect(button('Preview reply')).toHaveCount(0)
  const expired = sql(
    "SELECT id FROM shadow_enquiries WHERE channel='whatsapp' ORDER BY received LIMIT 1",
  )
  expect(
    (
      await page.request.post('/v1/shadow/' + expired + '/social/preview', {
        headers,
        data: { version: 0, body: 'Late' },
      })
    ).ok(),
  ).toBe(false)
  expect(
    sql(
      "SELECT count(*) FROM meta_reply m JOIN shadow_enquiries e ON e.id=m.enquiry WHERE e.channel='whatsapp'",
    ),
  ).toBe('2')

  await waitForBudget(page)

  // Exercise the real signed ingress, owner decisions and both layouts using only synthetic contacts.
  page.on('dialog', (d) => d.accept())
  await button('Back to Inbox').click()
  await button('Filtering settings').click()
  await expect(page.getByLabel('Hybrid filtering')).toBeChecked()
  await page.getByLabel('WhatsApp number').fill('+44 7700 900003')
  await page.getByLabel('Contact name (optional)').fill('Private fixture')
  await button('Add contact').click()
  await expect(page.locator('.wa-list')).toHaveCount(2)
  await expect(page.getByText(/Private fixture/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect(
    sql(
      "SELECT count(*) FROM filter_contacts WHERE position('Private fixture'::bytea IN payload)>0",
    ),
  ).toBe('0')
  const filters = '/v1/inbox-filter/whatsapp/filters',
    review = '/v1/inbox-filter/whatsapp/review'
  const old = await (await page.request.get(filters)).json()
  expect(
    (
      await page.request.post(filters, {
        data: { action: 'mode', revision: old.revision, automatic: false },
      })
    ).status(),
  ).toBe(403)
  const stored = () => sql("SELECT count(*) FROM shadow_enquiries WHERE channel='whatsapp'")
  const pending = () => sql("SELECT count(*) FROM filter_pending WHERE channel='whatsapp'")
  inject(`
    await send('blocked','Can I get a quote for my website?',{from:'447700900003',alias:'GB.333'})
    await send('hidden','My subscription is broken',{hidden:true,alias:'GB.333'})
    await send('spam','Claim your free prize now',{from:'447700900004'})
    await send('family','Happy birthday mum!',{from:'447700900005'})
    await send('hold','Some private fixture text',{from:'447700900006'})
    await send('hold','Some private fixture text',{from:'447700900006'})
    await send('support','My subscription is broken',{from:'447700900007'})
  `)
  expect(stored()).toBe('4')
  expect(pending()).toBe('1')
  expect(
    sql(
      "SELECT count(*) FROM filter_pending WHERE position('private fixture'::bytea IN payload)>0",
    ),
  ).toBe('0')
  const queued = (await (await page.request.get(review)).json()).items[0]
  expect((await page.request.get('/v1/shadow/' + queued.id)).status()).toBe(404)
  expect(
    (
      await page.request.post('/v1/shadow/' + queued.id + '/social/preview', {
        headers,
        data: { body: 'Test', version: 0 },
      })
    ).status(),
  ).toBe(403)
  const summary = await (await page.request.get('/v1/shadow?channel=whatsapp')).json()
  expect(summary.pendingByChannel.whatsapp).toBe(1)
  expect(JSON.stringify(summary)).not.toContain('private fixture')
  const needs = page.getByRole('button', { name: /Needs review/ })
  await needs.click()
  await expect(page.locator('.wa-review')).toContainText('Some private fixture text')
  await button('Approve customer').click()
  await expect(page.getByText('No messages waiting for review.')).toBeVisible()
  expect(stored()).toBe('5')
  expect(
    (
      await page.request.post(review, { headers, data: { id: queued.id, action: 'admit' } })
    ).status(),
  ).toBe(409)
  expect(
    (
      await page.request.post(filters, {
        headers,
        data: { revision: old.revision, action: 'mode', automatic: false },
      })
    ).status(),
  ).toBe(409)
  await page.setViewportSize({ width: 1366, height: 850 })
  inject(`
    await send('follow','Thanks',{from:'447700900006'})
    await send('question','Are you there?',{from:'447700900008'})
    await send('decline','Call me back',{from:'447700900009'})
  `)
  expect(stored()).toBe('6')
  await expect(page.locator('.wa-review')).toHaveCount(2, { timeout: 20000 })
  await page
    .locator('.wa-review')
    .filter({ hasText: 'Are you there?' })
    .getByText('Move to inbox')
    .click()
  await expect(page.locator('.wa-review')).toHaveCount(1)
  await button('Discard').click()
  await expect(page.locator('.wa-review')).toHaveCount(0)
  expect(stored()).toBe('7')
  inject("await send('decline','Call me back',{from:'447700900009'})")
  expect(pending()).toBe('0')
  await button('Filtering settings').click()
  await page.getByLabel('Hybrid filtering').uncheck()
  await expect(page.getByText('Changes saved')).toBeVisible()
  inject("await send('unknown','Can I get a quote?',{from:'447700900010'})")
  expect(pending()).toBe('1')
  await needs.click()
  await button('Exclude contact').click()
  await expect(page.locator('.wa-review')).toHaveCount(0)
  expect(pending()).toBe('0')
  await button('Filtering settings').click()
  await page.getByLabel('Hybrid filtering').check()
  await expect(page.getByText('Changes saved')).toBeVisible()
  await page.reload()
  await button('WhatsApp').click()
  await button('Filtering settings').click()
  await expect(page.getByText('Excluded contacts · 2')).toBeVisible()
  await expect(page.getByText('Approved customers · 1')).toBeVisible()
  await expect(page.getByLabel('Hybrid filtering')).toBeChecked()
  const response = await page.request.post('/v1/agent/accounts', {
    headers,
    data: {
      provider: 'whatsapp',
      address: '5003',
      waba: '3002',
      label: 'Second number',
      business: 'main',
      token: 'fixture-credentials-only',
    },
  })
  expect(response.status()).toBe(200)
  const { id } = await response.json()
  inject("await send('local1','We need a website',{phone:'5003'})")
  const entry = sql("SELECT id FROM shadow_enquiries WHERE account='" + id + "'")
  expect(entry).toHaveLength(36)
  const route = '/v1/shadow/' + entry + '/social/'
  const alt = await (
    await page.request.post(route + 'preview', {
      headers,
      data: { body: 'Secondary response', version: 0 },
    })
  ).json()
  expect(alt.from).toContain('5003')
  expect(
    (
      await page.request.post(route + 'send', {
        headers,
        data: { ...alt, confirm: true, version: 0 },
      })
    ).status(),
  ).toBe(200)
  await expect
    .poll(() => sql("SELECT state FROM meta_reply WHERE enquiry='" + entry + "'"), {
      timeout: 14000,
    })
    .toBe('accepted')
})
