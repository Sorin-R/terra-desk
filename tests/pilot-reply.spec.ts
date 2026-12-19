import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('Isolated one-time reply, preview integrity, existing session and Mailpit receipt', async ({
  page,
  baseURL,
  request,
}) => {
  const project = process.env.COMPOSE_PROJECT_NAME
  test.skip(
    !project?.startsWith('terra-test-pilot-') ||
      process.env.PILOT_TEST_PROJECT !== project ||
      baseURL !== 'http://127.0.0.1:14310' ||
      process.env.MAILPIT_PORT !== '18310',
    'Dedicated disposable project only',
  )
  test.setTimeout(210000)
  const compose = (...args: string[]) =>
    execFileSync('docker', ['compose', ...args], { encoding: 'utf8' }).trim()
  const sql = (q: string) =>
    compose('exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'desk', '-At', '-c', q)
  const code = () => compose('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts')
  const imap = (body: string) =>
    compose(
      'exec',
      '-T',
      'sent-test',
      'node',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
    import {ImapFlow} from 'imapflow'
    import {simpleParser} from 'mailparser'
    const c=new ImapFlow({host:'imap',port:3143,secure:false,doSTARTTLS:false,auth:{user:'desk',pass:'fixture'},logger:false})
    await c.connect()
    try{${body}}finally{await c.logout()}
  `,
    )
  const id = '10000000-0000-4000-8000-000000000001'
  const url = '/v1/shadow/' + id
  const headers = { 'X-Desk': '1', origin: baseURL! }
  const body = 'Thank you. We have noted your six-week target.'
  const seed = `
 import {pool} from './packages/database/runtime.ts'
 import {seal} from './packages/database/shadow.ts'
 const id='${id}'
 const source={name:'Test',email:'pilot@example.test',subject:'Site estimate',details:'Website request',messageId:'<fixture@example.test>',flags:[]}
 const content={source,route:'lead',draft:'Original test',brief:'Test'}
 await pool.query("INSERT INTO shadow_watch(status,scope,folder,last_ok) VALUES('online','folder','Terra Pilot',now()) ON CONFLICT DO NOTHING")
 await pool.query("INSERT INTO shadow_enquiries(id,fingerprint,folder,validity,uid,received,due,eligible,payload) VALUES($1,'test','Terra Pilot','1',1,now(),now()+interval '8 hours',true,$2) ON CONFLICT DO NOTHING",[id,seal(content,id)])
 await pool.end()`
  compose('run', '--rm', '--no-deps', '-T', 'shadow-test', '--input-type=module', '-e', seed)
  expect(
    (await request.post(url + '/preview', { headers, data: { body, version: 0 } })).status(),
  ).toBe(401)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/#hostinger')
  await page.getByLabel('Access code').fill(code())
  await button('Open desk').click()
  await button('All messages').click()
  await page.locator('.ledger button').filter({ hasText: '10000000' }).click()
  await page.getByLabel('Local draft').fill(body)
  sql("UPDATE sessions SET authenticated_at=now()-interval '20 minutes'")
  await button('Preview reply').click()
  await expect(page.getByLabel(/Fresh access code/)).toHaveCount(0)
  await expect(button('Send')).toBeDisabled()
  await expect(page.locator('.reply-preview')).toContainText(body)
  expect(
    sql("SELECT count(*) FROM sessions WHERE remembered AND expires>now()+interval '29 days'"),
  ).toBe('1')
  expect(sql('SELECT count(*) FROM sessions')).toBe('1')
  await button('Back to edit').click()
  await expect(page.getByLabel('Local draft')).toHaveValue(body)
  const post = (path: string, data: object) => page.request.post(url + path, { headers, data })
  const preview = await (await post('/preview', { body, version: 0 })).json()
  const approval = { ...preview, version: 0, confirm: true }
  for (const change of [
    { confirm: false },
    { body: 'Different text' },
    { to: 'different@example.test' },
    { subject: 'Different' },
    { version: 2 },
    { expires: 1 },
    { bcc: 'other@example.test' },
  ]) {
    expect([412, 422]).toContain((await post('/send', { ...approval, ...change })).status())
  }
  // A new, unreviewed follow-up must still invalidate the earlier email preview.
  const pendingId = '30000000-0000-4000-8000-000000000003'
  compose(
    'run',
    '--rm',
    '--no-deps',
    '-T',
    'shadow-test',
    '--input-type=module',
    '-e',
    `
    import {pool,transaction} from './packages/database/runtime.ts'
    import {mailKey,saveIncoming} from './packages/database/inbox-filter.ts'
    const source={name:'Test',email:'pilot@example.test',subject:'Update',details:'Wait',flags:[]}
    await transaction(db=>saveIncoming(db,{channel:'email',keys:[mailKey('email',source.email)],reason:'Unclear topic'},
      {id:'${pendingId}',key:'held',folder:'INBOX',validity:'1',uid:2,received:new Date(),due:new Date(),content:{source,route:'manual',draft:'',brief:'Test'}}))
    await pool.end()
  `,
  )
  const blocked = await post('/send', approval)
  expect(blocked.status()).toBe(409)
  expect((await blocked.json()).error).toContain('Needs review')
  expect(
    (
      await page.request.post('/v1/inbox-filter/email/review', {
        headers,
        data: { id: pendingId, action: 'discard' },
      })
    ).ok(),
  ).toBeTruthy()
  expect(sql('select count(*) from pilot_reply')).toBe('0')
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Preview reply').click()
  await page.getByLabel(/I approve this one email/).check()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  // Withhold the simulated Sent folder until the worker has recorded a retry.
  await button('Send').click()
  await expect(page.getByRole('status')).toContainText('Reply accepted', { timeout: 16000 })
  await expect(button('Send')).toHaveCount(0)
  expect((await post('/send', approval)).status()).toBe(409)
  await expect.poll(() => sql('select state from sent_copies'), { timeout: 12000 }).toBe('retry')
  expect(sql('select (mime IS NOT NULL AND NOT verify_only)::int from sent_copies')).toBe('1')
  imap("await c.mailboxCreate('Sent')")
  compose('restart', 'sent-test')
  await expect(page.getByRole('status')).toContainText('Saved to Sent', { timeout: 35000 })
  expect(
    sql('select (mime IS NULL AND saved_at IS NOT NULL AND attempts>1)::int from sent_copies'),
  ).toBe('1')
  const mail = 'http://127.0.0.1:18310/api/v1/'
  const list = await (await request.get(mail + 'messages')).json()
  expect(list.total).toBe(1)
  const msg = await (await request.get(mail + 'message/' + list.messages[0].ID)).json()
  expect(msg.Text.trim()).toBe(body)
  expect(msg.Subject).toBe('Re: Site estimate')
  expect(msg.To.map((x: { Address: string }) => x.Address)).toEqual(['pilot@example.test'])
  const raw = await (await request.get(mail + 'message/' + list.messages[0].ID + '/raw')).text()
  expect(raw).toContain('In-Reply-To: <fixture@example.test>')
  expect(raw).toContain('References: <fixture@example.test>')
  const copy = JSON.parse(
    imap(`
    const box=await c.mailboxOpen('Sent',{readOnly:true})
    const item=await c.fetchOne('1',{source:true,flags:true})
    const m=await simpleParser(item.source)
    console.log(JSON.stringify({count:box.exists,seen:item.flags.has('\\\\Seen'),id:m.messageId,text:m.text.trim(),to:m.to.value[0].address,from:m.from.value[0].address,subject:m.subject,thread:m.inReplyTo,date:m.date}))
  `),
  )
  expect(copy).toMatchObject({
    count: 1,
    seen: true,
    to: 'pilot@example.test',
    from: 'hello@studio.test',
    subject: msg.Subject,
    text: body,
    thread: '<fixture@example.test>',
  })
  expect(raw).toContain('Message-ID: ' + copy.id)
  expect(new Date(raw.match(/^Date: (.*)$/im)![1]!).toISOString()).toBe(copy.date)
  expect(sql('select count(*) from mail_outbox')).toBe('0')
  await button('Back to Inbox').click()
  await button('New email').click()
  await page.getByLabel('To', { exact: true }).fill('new@example.test')
  await page.getByLabel('Subject', { exact: true }).fill('New conversation')
  await page.getByLabel('Message', { exact: true }).fill('Standalone message')
  const capture = page.waitForResponse(
    (r) => r.url().includes('/v1/mail/') && r.url().endsWith('/preview'),
  )
  await button('Preview email').click()
  const response = await capture
  const outbound = { ...(await response.json()), confirm: true, version: 0 }
  const sendUrl = response.url().replace('/preview', '/send')
  await expect(button('Send')).toBeDisabled()
  for (const change of [
    { to: 'wrong@example.test' },
    { body: 'Wrong body' },
    { subject: 'Other subject' },
    { confirm: false },
  ]) {
    const denied = await page.request.post(sendUrl, { headers, data: { ...outbound, ...change } })
    expect([412, 422]).toContain(denied.status())
  }
  await expect(page.locator('.reply-preview')).toContainText('new@example.test')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByLabel(/I approve this one email/).check()
  await button('Send').click()
  await expect(page.locator('.outgoing')).toContainText('Saved to Sent', { timeout: 20000 })
  expect((await page.request.post(sendUrl, { headers, data: outbound })).status()).toBe(409)
  const messages = await (await request.get(mail + 'messages')).json()
  expect(messages.total).toBe(2)
  expect(
    messages.messages.find((m: { Subject: string }) => m.Subject === 'New conversation').To[0]
      .Address,
  ).toBe('new@example.test')

  // Exercise the second receipt table using a synthetic already-claimed row.
  // This container has no Hostinger credentials and only an internal network.
  const checkId = '20000000-0000-4000-8000-000000000002'
  sql(
    `INSERT INTO delivery_check(id,digest,preview,state,approved,actor,started) VALUES('${checkId}','fixture','fixture','sending',now(),'fixture',now())`,
  )
  compose(
    'exec',
    '-T',
    'sent-test',
    'node',
    '--import',
    'tsx',
    '--input-type=module',
    '-e',
    `
    import {pool} from './packages/database/runtime.ts'
    import {deliverClaim} from './packages/database/dashboard-mail.ts'
    import nodemailer from 'nodemailer'
    const smtp=nodemailer.createTransport({host:'mailpit',port:1025,ignoreTLS:true})
    const mail={from:'hello@studio.test',to:'another@example.test',subject:'Local delivery check',text:'Test email'}
    await deliverClaim('delivery_check','${checkId}',mail,smtp)
    await pool.end()`,
  )
  await expect
    .poll(() => sql('SELECT state FROM sent_copies WHERE check_id IS NOT NULL'), { timeout: 15000 })
    .toBe('saved')
  expect(
    imap(`const box=await c.mailboxOpen('Sent',{readOnly:true})
    const ids=await c.search({header:{'Message-ID':'<${checkId}@studio.test>'}},{uid:true})
    console.log(box.exists,ids.length)`),
  ).toBe('3 1')
  expect((await (await request.get(mail + 'messages')).json()).total).toBe(3)

  // A website notification gets a fresh message to the form contact, never a threaded reply to the relay.
  const quoteId = '40000000-0000-4000-8000-000000000001'
  const quoteSeed = `
    import {pool} from './packages/database/runtime.ts'
    import {seal} from './packages/database/shadow.ts'
    import {quoteMail} from './packages/workflows/quote-mail.ts'
    const id='${quoteId}'
    const source={name:'Web',email:'relay@example.test',subject:'New quote request from Jamie Example',
      flags:['Check reply address'],messageId:'<web@example.test>',details:['We need a website.','Email: customer@example.test','Phone:','Company: Studio','Service: web-development','Budget: under-5k','Timeline: flexible','Page: https://studio.test/get-a-quote/'].join('\\n')}
    const content=quoteMail({...source,replyTo:'customer@example.test'},source)
    await pool.query("INSERT INTO shadow_enquiries(id,fingerprint,folder,validity,uid,received,due,eligible,payload,channel,has_draft) VALUES($1,'quote','INBOX','1',7,now(),now()+interval '8 hours',true,$2,'quote',true)",[id,seal(content,id)])
    await pool.end()`
  compose('run', '--rm', '--no-deps', '-T', 'shadow-test', '--input-type=module', '-e', quoteSeed)
  await page.goto('/#hostinger')
  await page.reload()
  await button('Quote Forms').click()
  await page.locator('.ledger button').filter({ hasText: 'Jamie Example' }).click()
  await expect(page.getByLabel('Local draft')).toHaveValue(/Hello Jamie/)
  await button('Preview reply').click()
  await expect(page.locator('.reply-preview')).toContainText('customer@example.test')
  await expect(page.locator('.reply-preview')).not.toContainText('relay@example.test')
  await expect(button('Send')).toBeDisabled()
  await page.getByLabel(/I approve this one email/).check()
  await button('Send').click()
  await expect(page.getByRole('status')).toContainText('Saved to Sent', { timeout: 25000 })
  const sent = (await (await request.get(mail + 'messages')).json()).messages
  expect(sent).toHaveLength(4)
  expect(
    sent.find((m: { Subject: string }) => m.Subject === 'Your quote request with Example Studio')
      .To[0].Address,
  ).toBe('customer@example.test')
  expect((await page.request.post('/v1/logout', { headers, data: {} })).ok()).toBe(true)
  await page.close()
})
