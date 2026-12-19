import assert from 'node:assert/strict'
import { ImapFlow } from 'imapflow'
import { randomUUID } from 'node:crypto'
import { pool } from '../packages/database/runtime.ts'
import { liveFolder } from '../packages/contracts/shadow.ts'
import { scan } from '../apps/hostinger/scan.ts'
import { open } from '../packages/database/shadow.ts'
assert.match(process.env.TEST_PROJECT ?? '', /^terra-test-[a-z0-9-]+$/)
const connect = () =>
  new ImapFlow({
    host: 'imap',
    port: 3143,
    auth: { user: 'inbox', pass: 'fixture' },
    secure: false,
    doSTARTTLS: false,
    disableAutoIdle: true,
    logger: false,
  })
const writer = connect(),
  reader = connect()
const sample = (subject: string) =>
  Buffer.from(
    [
      'From: Sky <test@example.test>',
      'To: inbox@terra.test',
      'Message-ID: <' + randomUUID() + '@example.test>',
      'Subject: ' + subject,
      'Content-Type: text/plain; charset=utf-8',
      '',
      'We need a website for our studio. Please reply.',
      '',
    ].join('\r\n'),
  )
try {
  await writer.connect()
  await reader.connect()
  if (process.argv.includes('--secondary')) {
    const id = process.argv.at(-1)!
    const box = await reader.mailboxOpen(liveFolder, { readOnly: true })
    const start = {
      folder: liveFolder,
      validity: String(box.uidValidity),
      baseline: box.uidNext - 1,
    } as const
    const key = sample('New secondary request')
    await writer.append(liveFolder, key)
    await reader.noop()
    assert.equal(await scan(reader, start, id), 'online')
    assert.equal(await scan(reader, start, id), 'online')
    const {
      rows: [pos],
    } = await pool.query("SELECT * FROM shadow_positions WHERE folder LIKE 'hello@%'")
    assert.equal(await scan(reader, { ...start, baseline: Number(pos.baseline) }), 'online')
    const { rows } = await pool.query(
      'SELECT account FROM shadow_enquiries WHERE uid=$1 AND folder LIKE $2',
      [start.baseline + 1, '%/INBOX'],
    )
    assert.equal(new Set(rows.map((r) => r.account)).size, 2)
  } else if (process.argv.includes('--burst')) {
    const {
      rows: [pos],
    } = await pool.query("SELECT * FROM shadow_positions WHERE folder LIKE '%/INBOX'")
    const config = {
      folder: liveFolder,
      validity: pos.validity,
      baseline: Number(pos.baseline),
    } as const
    for (let i = 0; i < 25; i++) await writer.append(liveFolder, sample('New project ' + i))
    await writer.append(
      liveFolder,
      Buffer.from(
        sample('New quote request from Alex Example')
          .toString()
          .replace(
            'test@example.test>',
            'notifications@example.test>\r\nReply-To: alex@example.test',
          )
          .replace(
            'Please reply.',
            [
              'Please reply.',
              '*Email:* alex@example.test',
              '*Phone:*',
              '*Company:* Example Studio',
              '*Service:* web-development',
              '*Budget:* 5k-15k',
              '*Timeline:* 2-3-months',
              '*Page:* https://studio.test/get-a-quote/',
            ].join('\r\n'),
          ),
      ),
    )
    await writer.append(
      liveFolder,
      Buffer.concat([sample('Large attachment'), Buffer.alloc(530000, 65)]),
    )
    await writer.append(liveFolder, sample('Delivery failure'))
    await writer.append(
      liveFolder,
      Buffer.from(
        sample('Get a Quote form submission')
          .toString()
          .replace('test@example.test>', 'no-reply@example.test>\r\nReply-To: visitor@example.test')
          .replace('Please reply.', 'Budget: GBP 3000. Timeline: 6 weeks.'),
      ),
    )
    await writer.append(
      liveFolder,
      Buffer.from(
        sample('Family note')
          .toString()
          .replace('We need a website for our studio. Please reply.', 'Happy birthday mum!'),
      ),
    )
    await reader.noop()
    assert.equal(await scan(reader, config), 'online')
    assert.equal(await scan(reader, config), 'online')
    const { rows: all } = await pool.query('SELECT * FROM shadow_enquiries ORDER BY uid')
    assert.equal(all.length, 28)
    assert.equal(
      (await pool.query('SELECT count(fingerprint) AS n FROM filter_pending')).rows[0].n,
      '3',
    )
    assert.equal(all.filter((e) => e.eligible).length, 27)
    const quote = open(all[26].payload, all[26].id)
    assert.equal(quote.customer.email, 'alex@example.test')
    assert.equal(quote.route, 'lead')
    assert.match(quote.draft, /Hello Alex/)
    assert.doesNotMatch(quote.draft, /when would|budget range/i)
    assert.equal(open(all[27].payload, all[27].id).source.subject, 'Delivery failure')
    assert.deepEqual(await reader.search({ seen: true }), [])
    console.log(
      'PASS new inbox batch, quote notification, oversized mail, automatic mail, unread state and replay',
    )
  } else {
    await writer.mailboxCreate('Terra Pilot')
    await writer.append(liveFolder, sample('Before baseline'))
    const box = await reader.mailboxOpen(liveFolder, { readOnly: true })
    const config = {
      folder: liveFolder,
      validity: String(box.uidValidity),
      baseline: box.uidNext - 1,
    } as const
    assert.equal(await scan(reader, config), 'online')
    assert.equal((await pool.query('SELECT count(*) n FROM shadow_enquiries')).rows[0].n, '0')
    await writer.append('Terra Pilot', sample('Outside inbox'))
    const mail = sample('Selected test request')
    await writer.append(liveFolder, mail)
    await reader.noop()
    assert.equal(await scan(reader, config), 'online')
    assert.equal((await pool.query('SELECT count(*) n FROM shadow_enquiries')).rows[0].n, '1')
    await writer.append(liveFolder, mail)
    await reader.noop()
    assert.equal(await scan(reader, config), 'online')
    assert.equal(await scan(reader, { ...config, validity: '0' }), 'folder_changed')
    await assert.rejects(
      scan(reader, { ...config, folder: 'Terra Pilot' } as unknown as typeof config),
    )
    const { rows } = await pool.query('SELECT * FROM shadow_enquiries')
    assert.equal(rows.length, 1)
    assert.equal(rows[0].eligible, true)
    const value = open(rows[0].payload, rows[0].id)
    assert.equal(value.source.subject, 'Selected test request')
    assert.match(value.draft, /website/)
    assert(!rows[0].payload.includes('test@example.test'))
    const record = await reader.fetchOne(String(rows[0].uid), { flags: true }, { uid: true })
    assert(record && record.flags && !record.flags.has('\\Seen'))
    for (const table of ['mail_outbox', 'crm_contacts', 'lead_reviews', 'usage_events']) {
      await assert.rejects(pool.query('SELECT 1 FROM ' + table + ' LIMIT 1'), { code: '42501' })
    }
    await pool.query(
      "INSERT INTO shadow_watch(status,scope,folder,last_ok) VALUES('online','inbox',$1,now())",
      [liveFolder],
    )
    console.log(
      'PASS shadow folder isolation, no historical import, read flags preserved, duplicate handling, encrypted draft, UID change hold and role isolation',
    )
  }
} finally {
  reader.close()
  writer.close()
  await pool.end()
}
