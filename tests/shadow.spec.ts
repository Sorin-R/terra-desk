import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { PilotReport } from '../packages/contracts/pilot.ts'
import { controlled } from '../packages/contracts/pilot.ts'
import type { Review } from '../packages/contracts/review.ts'

test('Selected IMAP shadow pilot, 20 synthetic reviews and ambiguous submission recovery', async ({
  page,
  baseURL,
  request,
}) => {
  test.skip(
    !process.env.COMPOSE_PROJECT_NAME?.startsWith('terra-test-') ||
      process.env.DESK_PORT !== '14311' ||
      process.env.MAILPIT_PORT !== '18311',
    'Disposable project only',
  )
  test.setTimeout(215000)
  const docker = (...args: string[]) =>
    execFileSync('docker', ['compose', 'exec', '-T', ...args], { encoding: 'utf8' }).trim()
  const sql = (stmt: string) =>
    docker('db', 'psql', '-U', 'postgres', '-d', 'desk', '-At', '-v', 'ON_ERROR_STOP=1', '-c', stmt)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const post = (path: string, data: object) =>
    page.request.post('/v1/' + path, {
      data,
      headers: { origin: baseURL!, 'x-desk': '1', 'idempotency-key': randomUUID() },
    })
  // The preceding browser tests share this disposable API's per-IP request window.
  // Reserve a new window for the 20 reviews, without relaxing the server limit.
  const probe = await request.get('/health')
  const left = Number(probe.headers()['x-ratelimit-remaining'])
  const reset = Number(probe.headers()['x-ratelimit-reset'])
  if (left < 160 && reset > 0 && reset <= 60) {
    console.log('Waiting for the shared request window to reset', { left, reset })
    await new Promise((resolve) => setTimeout(resolve, reset * 1000 + 250))
  }
  const read = async <T>(url: string): Promise<T> => {
    const result = await page.request.get(url)
    await expect(result).toBeOK()
    return result.json()
  }
  const report = () => read<PilotReport>('/v1/pilot')
  const review = (id: string) => read<Review>('/v1/cases/' + id)
  const inbox = async () => (await request.get('http://127.0.0.1:18311/api/v1/messages')).json()
  const before = (await inbox()).total
  await page.goto('/')
  await page
    .getByLabel('Access code')
    .fill(docker('api', 'node', '--import', 'tsx', 'apps/api/issue.ts'))
  await button('Open desk').click()
  await page.locator('.tabs').getByText('Enquiries').click()
  await button('Pilot').click()
  await button('Start shadow pilot').click()
  await expect(page.getByText(/Folder online/)).toBeVisible({ timeout: 20000 })
  await button('Add 20 samples').click()
  await expect
    .poll(async () => (await report()).cases.filter((r) => r.revision === 1).length, {
      timeout: 45000,
      intervals: [2000],
    })
    .toBe(20)
  const snapshot = await report()
  expect(snapshot.mode).toBe('shadow')
  expect(snapshot.cases.every((row) => row.requested && Number(row.cost) === 0)).toBe(true)
  const first = snapshot.cases[0]!.case_id
  const approval = 'approvals/' + first + '/decision'
  const initial = await review(first)
  const original = initial.drafts[0]!
  const send = {
    action: 'approve',
    hash: original.digest,
    recipient: controlled,
    policy: snapshot.version,
  }
  expect((await post(approval, send)).status()).toBe(409)
  expect(
    (
      await post('pilot/policy', {
        mode: 'controlled',
        version: snapshot.version,
        confirm: true,
        selected: first,
        hash: original.digest,
      })
    ).status(),
  ).toBe(409)
  await expect(page.locator('.ledger button')).toHaveCount(20, { timeout: 12000 })
  await page.locator('.ledger button').first().click()
  await expect(page.getByLabel('Recipient', { exact: true })).toHaveValue(controlled)
  await expect(button('Approve to Mailpit')).toHaveCount(0)
  await page
    .getByLabel('Reply body')
    .fill(original.body + '\n\nPlease let us know your preferred time for a call.')
  await button('Save revision').click()
  await expect(page.getByText('Reply · v2')).toBeVisible()
  await page.getByLabel('Review note').fill('Added a call scheduling question.')
  await button('Record correction').click()
  await expect(button('Allow this controlled reply')).toBeVisible()
  for (const row of snapshot.cases.slice(1)) {
    const r = await review(row.case_id)
    const d = r.drafts[0]!
    expect(d.to).toBe(controlled)
    expect(d.body).not.toMatch(/£|€|https?:|guarantee/i)
    expect(r.qualification?.scope.requirements.length).toBeGreaterThan(0)
    expect(
      (
        await post('pilot/' + row.case_id + '/notes', {
          action: 'checked',
          digest: d.digest,
          note: 'Automated fixture review of evidence, recipient and reply.',
        })
      ).ok(),
    ).toBe(true)
  }
  const reviewed = await report()
  expect(reviewed.cases.filter((r) => r.grade)).toHaveLength(20)
  expect(reviewed.cases[0]!.corrections).toBe(1)
  expect((await inbox()).total).toBe(before)
  await button('Allow this controlled reply').click()
  await expect(button('Approve to Mailpit')).toBeDisabled()
  const latest = (await review(first)).drafts[0]!
  expect((await post(approval, { ...send, hash: latest.digest })).status()).toBe(409)
  await page.getByLabel('I confirm the recipient').check()
  // Accept the SMTP transfer but lose the database acknowledgement.
  sql(
    "CREATE FUNCTION simulate_lost_ack() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated acknowledgement loss'; END $$; CREATE TRIGGER lost_ack BEFORE UPDATE ON mail_outbox FOR EACH ROW WHEN (NEW.state='accepted' AND OLD.state='sending') EXECUTE FUNCTION simulate_lost_ack()",
  )
  try {
    await button('Approve to Mailpit').click()
    await expect(page.getByText(/Outcome unknown/)).toBeVisible({ timeout: 20000 })
  } finally {
    sql('DROP TRIGGER lost_ack ON mail_outbox; DROP FUNCTION simulate_lost_ack()')
  }
  expect((await inbox()).total).toBe(before + 1)
  const uncertain = await review(first)
  expect(uncertain.pilot?.accepted).toBeNull()
  expect(
    (
      await post(approval, { ...send, hash: latest.digest, policy: uncertain.pilot!.version })
    ).status(),
  ).toBe(409)
  await page
    .getByLabel('Recovery evidence')
    .fill('Checked the stable Message-ID and original reply.')
  await button('Verify Mailpit acceptance').click()
  await expect(page.getByText('Captured by Mailpit', { exact: true })).toBeVisible({
    timeout: 10000,
  })
  expect((await review(first)).pilot?.events.some((e) => e.kind === 'reconciled')).toBe(true)
  await button('Pilot').click()
  await button('Return to shadow').click()
  await expect(button('Stop pilot')).toBeEnabled()
  const other = snapshot.cases[1]!
  const insert = (id: string, kind: string) =>
    docker(
      'api',
      'node',
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      "import {pilotFixtures} from './scripts/pilot-fixtures.ts';await pilotFixtures(1," +
        JSON.stringify(id) +
        ',' +
        JSON.stringify(kind) +
        ')',
    )
  insert(other.message_id, 'follow-up')
  insert(uncertain.pilot!.outbound!, 'bounce')
  await expect
    .poll(async () => (await review(other.case_id)).pilot?.pause, { timeout: 18000 })
    .toBe('follow-up')
  await expect
    .poll(async () => (await review(first)).pilot?.pause, { timeout: 18000 })
    .toBe('bounce')
  const otherDraft = (await review(other.case_id)).drafts[0]!
  expect(
    (
      await post('pilot/policy', {
        mode: 'controlled',
        version: (await report()).version,
        confirm: true,
        selected: other.case_id,
        hash: otherDraft.digest,
      })
    ).status(),
  ).toBe(409)
  sql("UPDATE cases SET due=now()-interval '1 minute' WHERE id='" + other.case_id + "'")
  expect(
    (
      await post('pilot/' + other.case_id + '/notes', {
        digest: otherDraft.digest,
        action: 'manual',
        note: 'Fixture owner confirmed a manual reply.',
      })
    ).ok(),
  ).toBe(true)
  const final = await report()
  expect(final.cases).toHaveLength(20)
  expect(final.cases.find((r) => r.case_id === other.case_id)).toMatchObject({
    missed: true,
    pause: 'follow-up',
  })
  expect(final.cases.filter((r) => r.responded)).toHaveLength(2)
  expect((await inbox()).total).toBe(before + 1)
  await expect(page.getByText('20 / 20')).toBeVisible({ timeout: 10000 })
  await expect(
    page.locator('.metric').filter({ hasText: 'Missed deadlines' }).locator('strong'),
  ).toHaveText('1', { timeout: 10000 })
  await expect(page.locator('.ledger')).toContainText('Thread update · bounce')
  await page.screenshot({ path: 'test-results/pilot.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await button('Stop pilot').click()
  await expect(button('Start shadow pilot')).toBeVisible()
})
