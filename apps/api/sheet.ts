import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { fingerprint, seal, open } from '../../packages/database/shadow.ts'
import { person } from '../../packages/contracts/people.ts'
import { stages } from '../../packages/contracts/sales.ts'
import { columns, parseCSV, portable, type Preview } from '../../packages/contracts/sheet.ts'
import { instant, local } from '../../packages/contracts/today.ts'
import {
  order,
  validateSale,
  type Action,
  type Shared,
  type Purchase,
  type CsvKind,
} from '../../packages/contracts/shared.ts'
import { deny, logAction } from './team.ts'
import { messageOpportunities } from './sales.ts'
import { current } from './agent.ts'
import { storeSale } from './purchases.ts'

type SheetAction = Extract<Action, { op: 'import' | 'preview' | 'export' | 'undo' }>
type Entry = { name: string; company: string; email: string }
type Task = { text: string; person: string; due: number }
type Row = Entry | Task | Purchase
const key = (s: string) => s.trim().toLowerCase()
const identity = (p: Purchase) => p.person + '|' + key(p.title)
const taskKey = (t: Task) => JSON.stringify([t.person, key(t.text), t.due])
export async function sheet(db: PoolClient, business: string, action: SheetAction, data: Shared) {
  const tasks = (
    await db.query(
      'SELECT id,payload,due,done FROM daily_items WHERE business=$1 AND payload IS NOT NULL',
      [business],
    )
  ).rows.map((r) => ({
    ...open(r.payload, 'task:' + business + ':' + r.id),
    due: r.due.getTime(),
    done: r.done,
    id: r.id,
  }))
  if (action.op === 'undo') {
    const batch =
      (
        await db.query(
          'SELECT kind,receipt FROM shared_imports WHERE business=$1 AND id=$2 FOR UPDATE',
          [business, action.id],
        )
      ).rows[0] ?? deny('Import unavailable.', 409)
    const ids: string[] = open(batch.receipt, 'import:' + business + ':' + action.id)
    const changed = () =>
      deny('An imported record was edited or linked. No rows were removed.', 409)
    if (batch.kind === 'Customers') {
      if (
        tasks.some((t) => ids.includes(t.person)) ||
        data.deals.some((d) => d.person && ids.includes(d.person))
      )
        changed()
      if (
        (
          await db.query(
            `SELECT 1 FROM people p WHERE p.business=$1 AND (p.joined_to=ANY($2::uuid[]) OR (p.id=ANY($2::uuid[]) AND (p.joined_to IS NOT NULL OR EXISTS(SELECT FROM people_links l WHERE l.business=$1 AND l.person=p.id))))`,
            [business, ids],
          )
        ).rowCount
      )
        changed()
    }
    if (
      batch.kind === 'Deals' &&
      (
        await db.query(
          'SELECT 1 FROM social_entries WHERE business=$1 AND purchase=ANY($2::uuid[])',
          [business, ids],
        )
      ).rowCount
    )
      changed()
    const sql =
      batch.kind === 'Customers'
        ? 'DELETE FROM people WHERE business=$1 AND id=ANY($2::uuid[])'
        : batch.kind === 'Deals'
          ? 'DELETE FROM purchases WHERE business=$1 AND id=ANY($2::uuid[]) AND revision=1'
          : 'DELETE FROM daily_items WHERE business=$1 AND id=ANY($2::text[]) AND version=1'
    if ((await db.query(sql, [business, ids])).rowCount !== ids.length) changed()
    await db.query('DELETE FROM shared_imports WHERE business=$1 AND id=$2', [business, action.id])
    await logAction(db, business, 'owner', 'Reversed ' + batch.kind + ' import', action.id)
    return { count: ids.length }
  }
  const kind: CsvKind = action.kind
  const config = data.settings.pipeline
  const header = columns(kind, config)
  const email = (id: string | null) => data.people.find((p) => p.id === id)?.email ?? ''
  const attached = new Set(data.deals.flatMap((d) => d.messages))
  const unlinked =
    kind === 'Deals'
      ? (await messageOpportunities(db, business, await current(db, false, business))).filter(
          (d) => !attached.has(d.id),
        )
      : []
  if (action.op === 'export') {
    const rows =
      kind === 'Customers'
        ? data.people.map((p) => [p.name, p.email, p.company])
        : kind === 'Deals'
          ? data.deals.map((d) => [
              email(d.person),
              d.title,
              d.stage,
              String(d.value ?? ''),
              d.remind ?? '',
              d.reason,
              ...config.fields.map((f) => d.fields.find((a) => a.name === f.name)?.value ?? ''),
            ])
          : tasks
              .filter((t) => !t.done && t.kind === 'Follow-up')
              .map((t) => [email(t.person), t.text, local(t.due)])
    for (const d of unlinked)
      rows.push([
        d.address,
        d.subject || d.product || d.name,
        d.deal.stage,
        String(d.deal.value ?? ''),
        d.deal.remind ?? '',
        '',
        ...config.fields.map(() => ''),
      ])
    await logAction(db, business, 'owner', 'Exported ' + kind, String(rows.length))
    return { csv: portable([header, ...rows]) }
  }
  const records = (() => {
    try {
      return parseCSV(action.csv)
    } catch (e) {
      return deny((e as Error).message, 422)
    }
  })()
  const labels = records.shift()!
  const get = (row: string[], field: string) => row[action.mapping[field] ?? -1] ?? ''
  const byEmail = new Map<string, string[]>()
  const existing = new Set<string>()
  for (const p of data.people) {
    if (p.email) byEmail.set(key(p.email), [...(byEmail.get(key(p.email)) ?? []), p.id])
    existing.add(p.email ? key(p.email) : JSON.stringify([key(p.name), key(p.company)]))
  }
  const known =
    kind === 'Customers'
      ? existing
      : kind === 'Deals'
        ? new Set(data.deals.map(identity))
        : new Set(tasks.filter((t) => t.kind === 'Follow-up').map(taskKey))
  for (const d of unlinked) {
    const customers = byEmail.get(key(d.address))
    if (customers?.length === 1)
      known.add(customers[0] + '|' + key(d.subject || d.product || d.name))
  }
  const accepted: Row[] = []
  const rows: Preview['rows'] = []
  for (const [index, row] of records.entries()) {
    const read = (name: string) => get(row, name)
    const name = read(kind === 'Customers' ? 'Name' : kind === 'Deals' ? 'Title' : 'Details')
    const address = key(read('Email'))
    let problem = row.length !== labels.length ? 'Wrong number of columns' : '',
      signature = ''
    let record: Row | undefined
    if (!problem && kind === 'Customers') {
      const parsed = person.safeParse({ name, email: address, company: read('Company') })
      if (!parsed.success) problem = 'Check name, email and company'
      else {
        record = parsed.data
        signature = address || JSON.stringify([key(name), key(parsed.data.company)])
      }
    } else if (!problem) {
      const customers = byEmail.get(address)
      if (customers?.length !== 1) problem = 'Use one existing, unambiguous customer email'
      else if (kind === 'Follow-ups') {
        const due = instant(read('Due UK').replace(' ', 'T'))
        if (!name || name.length > 1500 || !due)
          problem = 'Check details and UK time (YYYY-MM-DD HH:mm)'
        else {
          record = { text: name, person: customers[0]!, due }
          signature = taskKey(record)
        }
      } else {
        const label = key(read('Stage') || 'new')
        const stage = stages.find((s) => s === label || key(config.labels[s]) === label)
        const value = read('Value GBP')
        const parsed = order.safeParse({
          title: name,
          person: customers[0],
          stage,
          value: value ? (/^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN) : null,
          remind: read('Remind') || null,
          reason: read('Lost reason'),
          messages: [],
          fields: config.fields.map((f) => ({ name: f.name, value: read('Field / ' + f.name) })),
        })
        if (!parsed.success) problem = 'Check title, stage, value and reminder date'
        else {
          record = parsed.data
          problem = validateSale(record, config)
          signature = identity(record)
        }
      }
    }
    if (!problem && known.has(signature)) problem = 'Duplicate · skipped'
    if (!problem && record) {
      known.add(signature)
      accepted.push(record)
    }
    rows.push({ line: index + 2, name: name.slice(0, 90), result: problem || 'Ready' })
  }
  const confirm = fingerprint(
    JSON.stringify([
      business,
      kind,
      action.csv,
      action.mapping,
      data.settings.revision,
      rows,
      accepted,
    ]),
  )
  if (action.op === 'preview') return { rows, confirm, count: accepted.length }
  if (confirm !== action.confirm || !accepted.length) deny('Preview again before importing.', 409)
  const ids: string[] = []
  for (const entry of accepted) {
    const id = randomUUID()
    if ('stage' in entry) await storeSale(db, business, 'owner', data.settings, id, 0, entry)
    else if ('due' in entry) {
      const task = 'task:' + id
      await db.query('INSERT INTO daily_items(business,id,payload,due) VALUES($1,$2,$3,$4)', [
        business,
        task,
        seal(
          { kind: 'Follow-up', person: entry.person, text: entry.text },
          'task:' + business + ':' + task,
        ),
        new Date(entry.due),
      ])
      ids.push(task)
      continue
    } else
      await db.query('INSERT INTO people(business,id,profile) VALUES($1,$2,$3)', [
        business,
        id,
        seal(entry, 'person:' + business + ':' + id),
      ])
    ids.push(id)
  }
  const batch = randomUUID()
  await db.query('INSERT INTO shared_imports(business,id,kind,receipt) VALUES($1,$2,$3,$4)', [
    business,
    batch,
    kind,
    seal(ids, 'import:' + business + ':' + batch),
  ])
  await logAction(db, business, 'owner', 'Imported ' + kind, batch)
  return { count: ids.length, batch }
}
