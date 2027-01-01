import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  slots,
  notices,
  invitation,
  windowOf,
  bookingCommand,
  type Invite,
} from '../packages/contracts/visits.ts'
import {
  extract,
  missing,
  summary,
  template,
  classification,
  reportText,
  type Job,
} from '../packages/contracts/jobs.ts'
import { recording, checkFile } from '../packages/workflows/evidence.ts'
import { busyTimes } from '../packages/workflows/calendar.ts'
import { crc32, deflateSync } from 'node:zlib'
const i: Invite = {
  title: 'Survey',
  name: 'Robin',
  person: 'owner',
  email: 'robin@example.org',
  zone: 'Europe/London',
  from: '2027-06-01',
  to: '2027-06-01',
  start: '09:00',
  end: '12:00',
  duration: 60,
  buffer: 15,
  sender: '',
}
const start = Date.parse('2027-06-01T08:00Z')
const minute = 60000
const job: Job = {
  title: 'Private',
  id: 'hidden',
  member: 'owner',
  site: 'id',
  origin: null,
  due: i.from,
  asset: 'Private serial',
  access: 'Private access',
  version: 1,
  tasks: template,
  done: [true, true, true],
  closed: null,
  notes: 'Private visit',
  files: [],
  report: null,
  reviewed: false,
  approved: false,
}
describe('Appointment windows', () => {
  it('resolves customer time zones to the same instant', () => {
    expect(slots(i, [], 0)[0]).toBe(start)
    expect(slots({ ...i, zone: 'America/New_York', start: '04:00', end: '07:00' }, [], 0)).toEqual(
      slots(i, [], 0),
    )
  })
  it('respects buffered edges and half-open intervals', () => {
    expect(slots(i, [{ start: start - minute, end: start + minute * 60 }], 0)).toEqual([
      start + minute * 120,
    ])
    expect(slots(i, [{ start: start - minute * 60, end: start - minute * 15 }], 0)).toHaveLength(3)
    expect(slots(i, [], start)).toHaveLength(2)
  })
  it('skips missing or repeated hours on UK clock changes', () => {
    for (const date of ['2027-03-28', '2027-10-31']) {
      const times = slots({ ...i, from: date, to: date, start: '00:00', end: '04:00' }, [], 0)
      expect(
        times.map((t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: i.zone })),
      ).not.toContain('01:00:00')
      expect(times.length).toBeGreaterThan(0)
    }
  })
  it('rejects excessive windows, invalid zones and non-positive durations', () => {
    expect(windowOf({ ...i, to: '2027-06-22' })).toBeNull()
    expect(invitation.safeParse({ ...i, zone: 'Bad/Zone' }).success).toBe(false)
    expect(invitation.safeParse({ ...i, duration: 0 }).success).toBe(false)
  })
  it('limits customer choices to the current invitation', () => {
    const a = {
      op: 'book',
      at: start,
      zone: 'UTC',
      version: 1,
      token: 'a'.repeat(64),
      notify: false,
    }
    expect(bookingCommand.safeParse(a).success).toBe(true)
    for (const field of [
      { person: 'owner' },
      { amount: 10 },
      { email: i.email },
      { version: 0 },
      { token: 'a' },
    ])
      expect(bookingCommand.safeParse({ ...a, ...field }).success).toBe(false)
  })
  it('sends only opted-in reminders for future appointments', () => {
    expect(notices(start, false, 0)).toEqual([])
    expect(notices(start, true, start)).toEqual([])
    expect(notices(start, true, start - minute)).toHaveLength(1)
    expect(notices(start, true, 0)[1]?.due).toBe(start - 86400000)
  })
  afterEach(() => vi.unstubAllGlobals())
  it('refreshes Google busy intervals and rejects a calendar error', async () => {
    const range = windowOf(i)!
    const cfg = { client: 'demo', refresh: 'demo', secret: 'demo', calendar: 'primary' }
    const fake = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'demo' }))
      .mockResolvedValueOnce(
        Response.json({
          calendars: {
            primary: { busy: [{ start: '2027-06-01T08:00:00Z', end: '2027-06-01T09:00:00Z' }] },
          },
        }),
      )
      .mockResolvedValueOnce(Response.json({ access_token: 'demo' }))
      .mockResolvedValueOnce(Response.json({ calendars: { primary: { errors: [{}], busy: [] } } }))
    vi.stubGlobal('fetch', fake)
    expect(await busyTimes(cfg, range)).toEqual([{ start, end: start + 60 * minute }])
    await expect(busyTimes(cfg, range)).rejects.toThrow()
  })
})
describe('Field reports and private evidence', () => {
  it('keeps each claim tied to its note and leaves missing prices and quantities blank', () => {
    const report = extract('Checked the pump. Materials: seals. Action: return tomorrow.')
    expect(report.items[1]).toEqual({ source: 2, kind: 'Material', price: '', quantity: '' })
    expect(report.missing[0]).toContain('quantity and price')
    expect(reportText(report)).toContain('Action · Action: return tomorrow.')
  })
  it('copies only explicitly stated values', () => {
    const r = extract('Used 2 washers at £1.50. Materials: pump £1,020.12. Materials: no quote.')
    expect(r.items.map((x) => [x.quantity, x.price])).toEqual([
      ['2', '£1.50'],
      ['', '£1,020.12'],
      ['', ''],
    ])
  })
  it('rejects invented, duplicate, missing and out-of-range AI claims', () => {
    expect(
      classification.safeParse({ items: [{ source: 1, kind: 'Material', price: 10 }] }).success,
    ).toBe(false)
    for (const sources of [[1], [1, 1], [0, 2], [1, 3]])
      expect(() =>
        extract('First. Second.', { items: sources.map((source) => ({ source, kind: 'Work' })) }),
      ).toThrow()
  })
  it('requires live proof, a site, review and every task', () => {
    const file = { id: 'a', name: 'file.txt', type: 'text/plain' as const, proof: true, expires: 2 }
    const done = { ...job, files: [file], reviewed: true }
    expect(missing(done, 1)).toEqual([])
    expect(missing(done, 2)).toHaveLength(1)
    expect(missing({ ...job, site: null, done: [] }, 1)).toHaveLength(template.length + 3)
  })
  it('speaks only counts even with sensitive report details', () => {
    const answer = summary({
      ...job,
      report: extract('Private details. Action: call 07888888888.'),
    })
    expect(answer).toContain('1 follow-up action.')
    expect(answer).not.toMatch(/Private|0788|hidden|access/)
  })
  it('rejects malformed or long recordings', () => {
    expect(() => recording(Buffer.from('RIFF').toString('base64'))).toThrow()
    expect(() => recording(Buffer.alloc(1920046).toString('base64'))).toThrow()
  })
  it('rejects active file types, traversal, binary text and fake photos', () => {
    const b = Buffer.from('Example').toString('base64')
    expect(checkFile('notes.txt', 'text/plain', b)).toBe(b)
    for (const n of ['../a.txt', 'a.html', 'a.js.txt'])
      expect(() => checkFile(n, 'text/plain', b)).toThrow()
    expect(() => checkFile('test.png', 'image/png', b)).toThrow()
    expect(() => checkFile('test.txt', 'text/plain', 'AA==')).toThrow()
  })
  it('checks PNG integrity, drops metadata and rejects trailing data', () => {
    const chunk = (name: string, data: Buffer) => {
      const b = Buffer.alloc(12 + data.length)
      b.writeUInt32BE(data.length)
      b.write(name, 4)
      data.copy(b, 8)
      b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4)
      return b
    }
    const png = Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
      chunk('tEXt', Buffer.from('private')),
      chunk('IDAT', deflateSync(Buffer.from([0, 1, 2, 3]))),
      chunk('IEND', Buffer.alloc(0)),
    ])
    const verify = (buf: Buffer) => checkFile('proof.png', 'image/png', buf.toString('base64'))
    expect(Buffer.from(verify(png), 'base64').includes('private')).toBe(false)
    expect(() => verify(Buffer.concat([png, Buffer.from('script')]))).toThrow()
    png[24] = 0
    expect(() => verify(png)).toThrow()
  })
})
