import { afterEach, expect, it, vi } from 'vitest'
import Fastify from 'fastify'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { channelSummary, healthRoutes, readMonitor } from '../apps/api/health.ts'
import { monitorState, type MonitorSample } from '../packages/contracts/health.ts'

const query = vi.hoisted(() => vi.fn())
vi.mock('../packages/database/runtime.ts', () => ({ pool: { query } }))
vi.mock('../apps/api/deployment.ts', () => ({ trial: false, preparing: false, live: false }))

const now = 1810000000
const sample: MonitorSample = {
  checkedAt: now,
  freeKiB: 6291456,
  backupAt: now - 390,
  copyAt: now - 120,
  failed: [],
}
const checked = new Date(now * 1000)
const mail = {
  channel: 'email',
  primary: true,
  status: 'online',
  checked,
  configured: false,
  received: false,
  verified: false,
  issue: false,
} as const
const wa = { ...mail, channel: 'whatsapp', configured: true, status: null } as const
afterEach(() => {
  query.mockReset()
})

it('reports only current monitor data, rejecting absent, expired and future checks', () => {
  expect(monitorState(null, now).status).toBe('missing')
  expect(monitorState(sample, now + 900).status).toBe('stale')
  expect(monitorState(sample, now - 31).status).toBe('stale')
  expect(monitorState(sample, now)).toMatchObject({
    status: 'current',
    copied: true,
    backup: true,
    disk: true,
  })
})
it('requires matching copy evidence and a fresh working archive', () => {
  for (const copyAt of [null, now - 400, now + 90]) {
    expect(monitorState({ ...sample, copyAt }, now)).toMatchObject({ backup: true, copied: false })
  }
  for (const backupAt of [null, now - 108000, now + 10]) {
    expect(monitorState({ ...sample, backupAt }, now)).toMatchObject({
      backup: false,
      copied: false,
    })
  }
  expect(monitorState({ ...sample, failed: ['archive', 'disk'] }, now)).toMatchObject({
    backup: false,
    copied: false,
    disk: false,
  })
  expect(monitorState({ ...sample, freeKiB: 5242880 }, now)).toMatchObject({ disk: false })
})
it('handles damaged, oversized or unexpected monitor data without disclosing it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desk-monitor-test-'))
  const file = join(root, 'status.json')
  try {
    expect(await readMonitor(file)).toBeNull()
    for (const input of [
      '{',
      JSON.stringify({ ...sample, extra: 'private' }),
      JSON.stringify({ ...sample, failed: ['unknown'] }),
      JSON.stringify(sample) + ' '.repeat(2100),
    ]) {
      await writeFile(file, input)
      expect(await readMonitor(file)).toBeNull()
    }
    await writeFile(file, JSON.stringify(sample))
    expect(await readMonitor(file)).toEqual(sample)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
it('keeps faults and missed polling visible across multiple mailboxes', () => {
  const report = (rows: Parameters<typeof channelSummary>[0]) => channelSummary(rows, now * 1000)
  expect(report([])).toBe('unconfigured')
  expect(report([mail])).toBe('collecting')
  expect(report([mail, { ...mail, checked: new Date((now - 123) * 1000) }])).toBe('stale')
  expect(report([mail, { ...mail, status: 'authentication_required' }])).toBe('attention')
  expect(report([wa])).toBe('waiting')
  expect(report([{ ...wa, verified: true }])).toBe('verified')
  expect(report([{ ...wa, received: true }])).toBe('received')
  expect(report([{ ...wa, issue: true }])).toBe('attention')
  expect(report([{ ...wa, checked: null }])).toBe('waiting')
})
it('binds the selected business and returns no account identifiers, messages or provider errors', async () => {
  const app = Fastify()
  const business = 'd27057ce-9866-472a-9106-65d97c0c4150'
  query.mockResolvedValue({
    rows: [
      { ...mail, checked: new Date(), extra: 'private' },
      { ...wa, checked: new Date(), issue: true, status: 'raw-provider-detail' },
    ],
  })
  healthRoutes(app)
  try {
    const r = await app.inject({
      url: '/v1/agent/health',
      headers: { 'x-desk-business': business },
    })
    expect(r.statusCode).toBe(200)
    expect(query).toHaveBeenCalledWith(expect.stringContaining('a.business=$1'), [business])
    expect(r.json()).toMatchObject({ email: 'collecting', whatsapp: 'attention', monitor: null })
    expect(r.headers['cache-control']).toContain('no-store')
    expect(r.body).not.toContain(business)
    expect(r.body).not.toContain('raw-provider-detail')
    expect(r.body).not.toContain('private')
  } finally {
    await app.close()
  }
})
