import { test, expect, vi } from 'vitest'
import type { ImapFlow } from 'imapflow'
import { mailbox, liveFolder } from '../packages/contracts/shadow.ts'
import { importUpwork, scan, analyse } from '../apps/hostinger/scan.ts'

const tracking = vi.hoisted(() => ({ keys: new Set<string>(), saved: [] as number[], cursor: 10 }))
vi.mock('../packages/database/runtime.ts', () => ({
  pool: {
    query: async (sql: string, values: unknown[]) => {
      if (sql.startsWith('UPDATE shadow_positions')) tracking.cursor = Number(values[1])
      if (sql.startsWith('SELECT * FROM shadow_positions'))
        return { rows: [{ validity: '9', baseline: 10, through_uid: tracking.cursor }] }
      return { rows: [] }
    },
  },
  transaction: async (work: (db: object) => Promise<boolean>) => work({}),
}))
vi.mock('../packages/database/shadow.ts', () => ({ fingerprint: (v: string) => v }))
vi.mock('../packages/database/form-notices.ts', () => ({ ownNotification: () => false }))
vi.mock('../packages/database/inbox-filter.ts', () => ({
  lockFilters: async () => {},
  senderFor: () => ({ keys: ['sender'] }),
  routeMessage: async (
    _db: unknown,
    channel: string,
    _keys: string[],
    _text: string,
    key: string,
  ) => {
    if (tracking.keys.has(key)) return null
    tracking.keys.add(key)
    return { channel }
  },
  saveIncoming: async (
    _db: unknown,
    plan: { channel: string },
    row: { uid: number; content: { draft: string } },
  ) => {
    expect(plan.channel).toBe('email')
    expect(row.content.draft).toBe('')
    tracking.saved.push(row.uid)
  },
}))
const config = { folder: liveFolder, validity: '9', baseline: 10 } as const
const input = (from: string, n: number) =>
  Buffer.from(
    'From: Upwork <' +
      from +
      '>\r\nTo: ' +
      mailbox +
      '\r\nSubject: Quote request ' +
      n +
      '\r\n\r\nPlease quote for a booking website.',
  )
test('older mail uses read-only envelope search and deduplicates without changing the live cursor', async () => {
  const fetched: number[] = []
  const client = {
    mailboxOpen: async (_folder: string, opts: { readOnly: boolean }) => ({
      path: liveFolder,
      readOnly: opts.readOnly,
      uidValidity: 9,
      uidNext: 12,
    }),
    search: async () => [1, 2, 3, 4, 11],
    fetch: async function* (range: string | number[], what: { source?: object }) {
      for (const uid of typeof range === 'string' ? [11] : range) {
        const address = uid === 2 ? 'upwork@t.upwork.com.invalid' : 'upwork@t.upwork.com'
        const envelope = {
          from: [{ address }],
          to: [{ address: uid === 3 ? 'other@example.test' : mailbox }],
        }
        if (what.source) fetched.push(uid)
        yield {
          uid,
          envelope,
          source: what.source
            ? input(uid === 4 ? 'not-upwork@example.test' : address, uid)
            : undefined,
        }
      }
    },
  } as unknown as ImapFlow
  expect(await importUpwork(client, config)).toBe(1)
  expect(fetched).toEqual([1, 4])
  expect(await importUpwork(client, config)).toBe(0)
  expect(tracking.cursor).toBe(10)
  expect(await scan(client, config)).toBe('online')
  expect(tracking.cursor).toBe(11)
  expect(tracking.saved).toEqual([1, 11])
  await expect(importUpwork(client, { ...config, validity: '10' })).rejects.toThrow('identity')
})
test('ambiguous From headers are held for manual review', async () => {
  const raw = Buffer.from(
    'From: Upwork <upwork@t.upwork.com>, Other <other@example.test>\r\nSubject: Job\r\n\r\nHello',
  )
  const mail = await analyse(raw)
  expect(mail.source.email).toBe('')
  expect(mail.draft).toBe('')
})
