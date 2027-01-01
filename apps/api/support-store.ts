import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { seal, open, fingerprint } from '../../packages/database/shadow.ts'
import {
  categoryOf,
  deadline,
  receive,
  type Ticket,
  type TicketEvent,
} from '../../packages/contracts/support.ts'
import { deny } from './audit.ts'

export type Route = { bot: string; chat: string }
export type Attachment = { file: string; name: string; type: string }
export type CaseData = {
  portal?: string
  ticket: Ticket
  route: Route | null
  files: Record<string, Attachment>
}
type Row = { business: string; id: string; payload: Buffer; thread: string }
const aad = (b: string, id: string) => 'case:' + b + ':' + id
export function unpack(r: Row): CaseData {
  return open(r.payload, aad(r.business, r.id))
}
export const portalThread = (id: string) => fingerprint('support:portal:' + id)
export const botThread = (route: Route) =>
  fingerprint('support:telegram:' + route.bot + ':' + route.chat)
export function event(type: TicketEvent['type'], by: string, text: string): TicketEvent {
  return { id: randomUUID(), at: Date.now(), by, text, type }
}
export async function saveCase(db: PoolClient, b: string, c: CaseData) {
  const t = c.ticket
  t.version++
  await db.query(
    'UPDATE support_cases SET payload=$3,version=$4,updated=clock_timestamp() WHERE business=$1 AND id=$2',
    [b, t.id, seal(c, aad(b, t.id)), t.version],
  )
}
export async function findCase(db: PoolClient, b: string, id: string, version?: number) {
  const r = (
    await db.query<Row>('SELECT * FROM support_cases WHERE business=$1 AND id=$2 FOR UPDATE', [
      b,
      id,
    ])
  ).rows[0]
  if (!r) deny()
  const data = unpack(r)
  if (version !== undefined && data.ticket.version !== version)
    deny('The case changed. Refresh and review the latest message.', 409)
  return data
}
type Incoming = {
  business: string
  thread: string
  receipt: string
  customer: string
  text: string
  title: string
  route: Route | null
  portal?: string
  existing?: string
  attachment?: Attachment
  replyTo?: string
}
export async function intake(db: PoolClient, v: Incoming) {
  const b = v.business
  await db.query("SELECT pg_advisory_xact_lock(hashtext('support'),hashtext($1))", [v.thread])
  const seen = await db.query(
    'SELECT ticket FROM support_receipts WHERE business=$1 AND origin=$2 AND event=$3',
    [b, v.thread, v.receipt],
  )
  if (seen.rowCount) return seen.rows[0].ticket as string
  let id = v.existing
  if (v.route && !id && v.replyTo) {
    id = (
      await db.query(
        'SELECT ticket FROM support_receipts WHERE business=$1 AND origin=$2 AND event=$3',
        [b, v.thread, v.replyTo],
      )
    ).rows[0]?.ticket
  }
  if (v.route && !id && !/^\/new(?:\s|$)/i.test(v.text)) {
    id = (
      await db.query(
        'SELECT id FROM support_cases WHERE business=$1 AND thread=$2 ORDER BY updated DESC LIMIT 1',
        [b, v.thread],
      )
    ).rows[0]?.id
  }
  const e = event('Customer', v.customer, v.text)
  if (v.attachment) e.attachment = v.attachment.name
  if (id) {
    const row = (
      await db.query<Row>(
        'SELECT * FROM support_cases WHERE business=$1 AND thread=$2 AND id=$3 FOR UPDATE',
        [b, v.thread, id],
      )
    ).rows[0]
    if (!row) deny('Case unavailable.', 404)
    const c = unpack(row)
    if (v.attachment) c.files[e.id] = v.attachment
    receive(c.ticket, e)
    await saveCase(db, b, c)
  } else {
    id = randomUUID()
    const category = categoryOf(v.title + ' ' + v.text)
    const level =
      category === 'Complaint' || /\b(urgent|outage|emergency)\b/i.test(v.text)
        ? 'Urgent'
        : 'Normal'
    const c: CaseData = {
      ...(v.portal ? { portal: v.portal } : {}),
      route: v.route,
      files: v.attachment ? { [e.id]: v.attachment } : {},
      ticket: {
        id,
        version: 1,
        customer: v.customer,
        title: v.title,
        level,
        category,
        channel: v.route ? 'Telegram' : 'Portal',
        events: [e],
        opened: e.at,
        due: deadline(e.at, level),
        assigned: 'owner',
        closed: null,
        handoff: true,
      },
    }
    await db.query('INSERT INTO support_cases(business,id,thread,payload) VALUES($1,$2,$3,$4)', [
      b,
      id,
      v.thread,
      seal(c, aad(b, id)),
    ])
  }
  await db.query('INSERT INTO support_receipts(business,origin,event,ticket) VALUES($1,$2,$3,$4)', [
    b,
    v.thread,
    v.receipt,
    id,
  ])
  return id
}
