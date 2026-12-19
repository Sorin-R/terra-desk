import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'

test('Website Chat qualifies before AI, stays separate from Quote Forms and needs a safe target', async ({
  page,
  baseURL,
}) => {
  const project = process.env.COMPOSE_PROJECT_NAME ?? ''
  test.skip(
    !/^terra-test-chat-[a-f0-9]{8}$/.test(project) ||
      process.env.PILOT_TEST_PROJECT !== project ||
      baseURL !== 'http://127.0.0.1:14336',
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
  expect(sql('select count(*) from agent_config where consent')).toBe('0')
  sql(
    "INSERT INTO shadow_watch(status,scope,folder,last_ok) VALUES('online','inbox','INBOX',now()) ON CONFLICT DO NOTHING",
  )
  dc(
    'run',
    '--rm',
    '--no-deps',
    '-T',
    '--entrypoint',
    'node',
    'shadow-test',
    '--import',
    'tsx',
    '--input-type=module',
    '-e',
    `
    import {scan} from './apps/hostinger/scan.ts'
    import {pool} from './packages/database/runtime.ts'
    const subjects=['[Chat] New quote request from Alex Example','[CHAT] Check pricing','New quote request from Alex Example','Message [Chat]']
    const client={
      mailboxOpen:async()=>({readOnly:true,path:'INBOX',uidNext:5,uidValidity:123}),
      async *fetch(){
        for(const [i,subject] of subjects.entries()){
          const body=['From: relay@example.test', 'Subject: '+subject, 'Reply-To: '+(i===1?'mismatch':'buyer')+'@example.test','Content-Type: text/plain; charset=utf-8','','Please quote for a landing page in three months.','Sent by Pip from the website chat.','*Email:* buyer@example.test','*Phone:*','*Company:*','*Service:*','*Budget:*','*Timeline:* 3-6-months','*Page:*'+(i===2?' https://studio.test/get-a-quote/':''),'https://studio.test/'].join('\\r\\n')
          yield {uid:i+1,source:Buffer.from(body)}
        }
      }
    }
    for(let i=0;i<2;i++)await scan(client,{folder:'INBOX',validity:'123',baseline:0})
    await pool.end()
  `,
  )
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/#hostinger')
  await page
    .getByLabel('Access code')
    .fill(dc('exec', '-T', 'api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await expect(button('Website Chat')).toBeVisible()
  await expect(button('Qualified')).toContainText('2')
  await expect(button('All messages')).toContainText('4')
  await expect(button('Quote Forms')).toContainText('1')
  await button('Website Chat').click()
  await expect(page.locator('.ledger.inbox button')).toHaveCount(2)
  await expect(page.locator('.ledger.inbox')).toContainText('buyer@example.test')
  const chat = await (await page.request.get('/v1/shadow?channel=chat')).json()
  expect(chat.qualified).toBe(2)
  expect(chat.counts.chat).toBe(2)
  expect(chat.receivedByChannel.chat.retained).toBe(2)
  expect(chat.receivedByChannel.email.retained).toBe(1)
  expect(chat.receivedByChannel.quote.retained).toBe(1)
  expect(chat.entries.filter((r: { eligible: boolean }) => r.eligible)).toHaveLength(1)
  const sales = await (await page.request.get('/v1/agent/sales')).json()
  expect(sales.deals.filter((d: { source: string }) => d.source === 'chat')).toHaveLength(2)
  for (const width of [1510, 1100, 760, 390]) {
    await page.setViewportSize({ width, height: 880 })
    expect(
      await page
        .locator('.inbox-sources button')
        .evaluateAll((bs) => bs.every((b) => b.scrollWidth <= b.clientWidth + 1)),
    ).toBeTruthy()
  }
  expect(sql('select count(*) from pilot_reply')).toBe('0')
})
