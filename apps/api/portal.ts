import { outstanding } from '../../packages/contracts/region.ts'
import { portalFeedback } from './feedback.ts'
import { randomBytes, randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { transaction } from '../../packages/database/runtime.ts'
import { open, seal, fingerprint } from '../../packages/database/shadow.ts'
import {
  portalCommand,
  customerTicket,
  type Support,
  type Contact,
  type Command,
  type SharedItem,
  type Portal,
} from '../../packages/contracts/support.ts'
import { gbp, safeLink, state } from '../../packages/contracts/billing.ts'
import { display, type Details } from '../../packages/contracts/visits.ts'
import type { Job, Evidence } from '../../packages/contracts/jobs.ts'
import { total } from '../../packages/contracts/quotes.ts'
import { customerList } from './purchases.ts'
import { dailyBilling } from './billing.ts'
import { snapshot, type QuoteRow } from './quotes.ts'
import { jobKey } from './job-store.ts'
import { deny, logAction } from './audit.ts'
import { intake, unpack, portalThread } from './support-store.ts'

type Grant = { identity: string; items: string[] }
type Link = {
  id: string
  business: string
  person: string
  version: number
  lookup: string | null
  expires: Date
  payload: Buffer
}
const key = (b: string, id: string) => 'portal:' + b + ':' + id
export const identity = (p: Contact) =>
  fingerprint(JSON.stringify([p.id, p.name, p.email.toLowerCase()]))
const lookup = (t: string) => fingerprint('portal-link:' + t)
const codeKey = (t: string, c: string) => fingerprint('portal-code:' + t + ':' + c)
export const grant = (r: Link): Grant => open(r.payload, key(r.business, r.id))
const unavailable = () =>
  deny('Check the complete link and access code, or ask for a new invitation.', 403)
const fileKey = (b: string, j: string, id: string) => 'evidence:' + b + ':' + j + ':' + id
type FileRef = { id: string; job: string; info: Evidence }
// Resolve the original records on every visit. Never copy bearer links, access notes or a raw job into a portal.
export async function catalogue(db: PoolClient, b: string, contacts: Contact[]) {
  const files = new Map<string, FileRef>()
  const directory = contacts.map((p) => ({
    id: p.id,
    name: p.name,
    email: p.email,
    available: [] as SharedItem[],
  }))
  const recipients = new Map<string, (typeof directory)[number] | null>()
  const address = (n: string, e: string) => JSON.stringify([n.trim(), e.toLowerCase().trim()])
  for (const p of directory) {
    if (!p.email) continue
    const k = address(p.name, p.email)
    recipients.set(k, recipients.has(k) ? null : p)
  }
  const add = (p: (typeof directory)[number], id: string, item: Omit<SharedItem, 'key'>) => {
    const key = fingerprint(JSON.stringify([b, p.id, item.kind, id]))
    p.available.push({ ...item, key })
    return key
  }
  const owners = new Map<string, (typeof directory)[number]>()
  const quotes = await db.query<QuoteRow>(
    "SELECT * FROM quote_versions WHERE business=$1 AND current_version AND (status='Accepted' OR (status='Approved' AND expires>clock_timestamp()))",
    [b],
  )
  for (const row of quotes.rows) {
    const q = snapshot(row),
      p = recipients.get(address(q.input.recipient, q.input.email))
    if (!p || q.input.deposit?.mode === 'sandbox') continue
    const lines = q.lines.filter((l) => !l.optional || q.selected.includes(l.product))
    const description = lines.map(
      (l) => l.quantity + ' × ' + l.name + ' · ' + gbp(l.unit * l.quantity),
    )
    if (row.status === 'Approved')
      description.push(
        ...q.lines
          .filter((l) => l.optional)
          .map((l) => 'Optional · ' + l.name + ' · ' + gbp(l.unit * l.quantity)),
      )
    add(p, row.id + ':' + row.version, {
      kind: 'Quote',
      label: q.input.title + ' · v' + row.version,
      detail: [
        row.status + ' · ' + gbp(total(q.lines, q.selected)) + ' · ' + q.input.expires,
        q.input.scope,
        ...description,
      ].join('\n'),
    })
    if (row.status === 'Accepted') owners.set(row.id, p)
  }
  for (const row of (
    await db.query('SELECT * FROM visits WHERE business=$1 AND begins IS NOT NULL', [b])
  ).rows) {
    const d: Details = open(row.payload, 'visit:' + b + ':' + row.id)
    const p = recipients.get(address(d.input.name, d.input.email))
    if (!p || d.invoice?.mode === 'sandbox') continue
    add(p, row.id, {
      kind: 'Booking',
      label: d.input.title,
      detail:
        row.state +
        ' · ' +
        display(+row.begins, d.zone) +
        ' · ' +
        d.zone +
        ' · ' +
        d.input.duration +
        ' min',
    })
    owners.set(row.id, p)
  }
  const completed: { id: string; person: string; label: string; keys: string[] }[] = []
  const jobs = new Map<string, (typeof directory)[number]>()
  for (const row of (await db.query('SELECT id,payload FROM field_jobs WHERE business=$1', [b]))
    .rows) {
    const j: Job = open(row.payload, jobKey(b, row.id))
    const p = owners.get(j.origin || j.appointment || '')
    if (!p || (j.appointment && owners.get(j.appointment) !== p)) continue
    jobs.set(j.id, p)
    const keys = j.tasks.map((task, index) =>
      add(p, JSON.stringify([j.id, index, task]), {
        kind: 'Milestone',
        label: task,
        detail: j.done[index] ? 'Completed' : 'Pending',
      }),
    )
    if (j.closed)
      completed.push({
        id: j.id,
        person: p.id,
        label:
          'Work completed ' +
          new Date(j.closed).toLocaleDateString('en-GB', { timeZone: 'Europe/London' }) +
          ' · ' +
          j.id.slice(0, 6),
        keys,
      })
  }
  for (const f of (
    await db.query(
      'SELECT id,job,info FROM job_files WHERE business=$1 AND expires>clock_timestamp()',
      [b],
    )
  ).rows) {
    const p = jobs.get(f.job)
    if (!p) continue
    const info: Evidence = open(f.info, 'meta:' + fileKey(b, f.job, f.id))
    const id = add(p, f.id, {
      kind: 'File',
      label: info.name,
      detail:
        'Available until ' +
        new Date(info.expires).toLocaleDateString('en-GB', { timeZone: 'Europe/London' }),
    })
    files.set(id, { id: f.id, job: f.job, info })
  }
  const billing = await dailyBilling(db, b, 'live')
  if (billing.connected)
    for (const bill of billing.bills) {
      const project = billing.projects.find((x) => x.id === bill.project),
        client = billing.clients.find((c) => c.id === project?.client)
      const p = client && recipients.get(address(client.name, client.email))
      if (!p || bill.error || !['open', 'paid'].includes(bill.status)) continue
      const url = bill.status === 'open' ? safeLink(bill.link) : ''
      add(p, bill.id, {
        kind: 'Invoice',
        label: bill.number || bill.description,
        detail: state(bill) + ' · ' + outstanding(bill),
        ...(url ? { url } : {}),
      })
    }
  return { directory, files, completed }
}
export async function portals(
  db: PoolClient,
  b: string,
): Promise<Pick<Support, 'portals' | 'people'>> {
  const { directory } = await catalogue(db, b, await customerList(db, b))
  const rows = await db.query<Link>('SELECT * FROM client_portals WHERE business=$1', [b])
  return {
    people: directory,
    portals: rows.rows.map((r) => {
      const g = grant(r),
        p = directory.find((p) => p.id === r.person)
      return {
        person: r.person,
        id: r.id,
        version: r.version,
        active: !!(r.lookup && +r.expires > Date.now() && p && g.identity === identity(p)),
        expires: +r.expires,
        items: g.items,
      }
    }),
  }
}
export async function publish(
  db: PoolClient,
  b: string,
  a: Extract<Command, { op: 'publish' | 'revoke' }>,
) {
  if (a.op === 'revoke') {
    const found = await db.query(
      'UPDATE client_portals SET lookup=NULL,pass=NULL,version=version+1 WHERE business=$1 AND id=$2 AND version=$3',
      [b, a.id, a.version],
    )
    if (!found.rowCount) deny('Refresh the portal list.', 409)
    await logAction(db, b, 'owner', 'Revoked portal', a.id)
    return { ok: true }
  }
  await db.query("SELECT pg_advisory_xact_lock(hashtext('portal'),hashtext($1))", [a.person])
  const { directory } = await catalogue(db, b, await customerList(db, b))
  const p = directory.find((x) => x.id === a.person)
  if (
    !p?.email ||
    new Set(a.items).size !== a.items.length ||
    a.items.some((k) => !p.available.some((i) => i.key === k))
  )
    deny('Refresh and select only this customer’s records.', 409)
  const prior = (
    await db.query<Link>(
      'SELECT * FROM client_portals WHERE business=$1 AND person=$2 FOR UPDATE',
      [b, p.id],
    )
  ).rows[0]
  if ((prior?.version ?? 0) !== a.version) deny('Portal changed. Refresh before continuing.', 409)
  const token = randomBytes(32).toString('hex'),
    code = randomBytes(12).toString('base64url')
  // A reassigned contact must never inherit the former customer’s tickets.
  const id = prior && grant(prior).identity === identity(p) ? prior.id : randomUUID()
  await db.query(
    `INSERT INTO client_portals(business,id,person,lookup,pass,expires,payload) VALUES($1,$2,$3,$4,$5,now()+$6*interval '1 day',$7)
 ON CONFLICT(business,person) DO UPDATE SET id=excluded.id,lookup=excluded.lookup,pass=excluded.pass,expires=excluded.expires,payload=excluded.payload,version=client_portals.version+1`,
    [
      b,
      id,
      p.id,
      lookup(token),
      codeKey(token, code),
      a.days,
      seal({ identity: identity(p), items: a.items }, key(b, id)),
    ],
  )
  await logAction(db, b, 'owner', 'Issued client portal', id)
  return { token, code }
}
export async function activeRecipient(db: PoolClient, b: string, id: string) {
  const r = (
    await db.query<Link>(
      'SELECT * FROM client_portals WHERE business=$1 AND id=$2 AND lookup IS NOT NULL AND expires>clock_timestamp() FOR SHARE',
      [b, id],
    )
  ).rows[0]
  if (!r) return false
  const p = (await customerList(db, b)).find((c) => c.id === r.person)
  return !!p && identity(p) === grant(r).identity
}
export async function portal(body: unknown) {
  const a = portalCommand.safeParse(body).data ?? deny('Check the access details or message.', 422)
  return transaction(async (db) => {
    const r =
      (
        await db.query<Link>(
          'SELECT * FROM client_portals WHERE lookup=$1 AND pass=$2 AND expires>clock_timestamp() FOR SHARE',
          [lookup(a.token), codeKey(a.token, a.code)],
        )
      ).rows[0] ?? unavailable()
    const b = r.business,
      g = grant(r)
    const contacts = await customerList(db, b)
    const p = contacts.find((x) => x.id === r.person) ?? unavailable()
    if (g.identity !== identity(p)) unavailable()
    const thread = portalThread(r.id)
    const { directory, files, completed } = await catalogue(db, b, contacts)
    const items = directory
      .find((x) => x.id === r.person)!
      .available.filter((i) => g.items.includes(i.key))
    if (a.op === 'file') {
      if (!items.some((i) => i.key === a.item)) deny()
      const f = files.get(a.item) ?? deny()
      const row =
        (
          await db.query(
            'SELECT payload FROM job_files WHERE business=$1 AND job=$2 AND id=$3 AND expires>clock_timestamp()',
            [b, f.job, f.id],
          )
        ).rows[0] ?? deny()
      return {
        file: {
          name: f.info.name,
          type: f.info.type,
          bytes: open(row.payload, fileKey(b, f.job, f.id)),
        },
      }
    }
    if (a.op === 'create' || a.op === 'follow') {
      const item =
        a.op === 'create' && a.item ? (items.find((i) => i.key === a.item) ?? deny()) : null
      await intake(db, {
        business: b,
        thread,
        receipt: a.request,
        customer: p.name,
        portal: r.id,
        route: null,
        title: a.op === 'create' ? a.title : '',
        text: item
          ? 'Change requested · ' + item.kind + ' · ' + item.label + '\n' + a.text
          : a.text,
        ...(a.op === 'follow' ? { existing: a.id } : {}),
      })
    }
    const feedback = await portalFeedback(
      db,
      b,
      r.id,
      p,
      completed
        .filter((j) => j.person === p.id && j.keys.some((k) => g.items.includes(k)))
        .map((j) => j.id),
      a.op === 'feedback' || a.op === 'review' || a.op === 'optout' ? a : null,
    )
    const tickets = (
      await db.query(
        'SELECT * FROM support_cases WHERE business=$1 AND thread=$2 ORDER BY updated DESC',
        [b, thread],
      )
    ).rows.map((row) => customerTicket(unpack(row).ticket))
    const result: Portal = {
      ...feedback,
      name: p.name,
      business: (await db.query('SELECT name FROM businesses WHERE id=$1', [b])).rows[0].name,
      items,
      tickets,
    }
    return result
  })
}
