import { randomUUID, randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { transaction } from '../../packages/database/runtime.ts'
import { seal, open, fingerprint } from '../../packages/database/shadow.ts'
import { state } from '../../packages/contracts/billing.ts'
import {
  bookingCommand,
  scheduleCommand,
  bookingPath,
  schedulePath,
  slots,
  windowOf,
  notices,
  display,
  type Google,
  type Details,
  type Schedule,
  type Member,
  type PublicVisit,
  type Visit,
} from '../../packages/contracts/visits.ts'
import { busyTimes } from '../../packages/workflows/calendar.ts'
import { mailAccess } from '../../packages/workflows/mail-account.ts'
import { businessOf } from './business.ts'
import { deny, logAction } from './audit.ts'
import { live } from './deployment.ts'
import { browserHost } from './browser-login.ts'
import { dailyBilling, reserveDeposit, issueDeposit } from './billing.ts'

type Row = Omit<Visit, 'at'> & {
  business: string
  person: string
  payload: Buffer
  begins: Date | null
}
const key = (r: { business: string; id: string }) => 'visit:' + r.business + ':' + r.id
const details = (r: Row): Details => open(r.payload, key(r))
const calendarKey = (b: string, p: string) => 'availability:' + b + ':' + p
const tokenKey = (t: string) => fingerprint('visit:' + t)
const invalid = () => deny('This invitation is no longer available.', 410)
async function lock(db: PoolClient, p: string) {
  // The same owner or colleague can work for multiple businesses.
  await db.query("SELECT pg_advisory_xact_lock(hashtext('desk:calendar'),hashtext($1))", [p])
}
export async function members(db: PoolClient, b: string): Promise<Member[]> {
  const rows = await db.query(
    "SELECT u.id,u.profile FROM team_grants g JOIN team_users u ON u.id=g.member WHERE business=$1 AND role IN ('service','manager') AND u.login IS NOT NULL",
    [b],
  )
  return [
    { id: 'owner', name: 'Owner' },
    ...rows.rows.map((r) => ({ id: r.id, name: open(r.profile, 'team:' + r.id).name })),
  ]
}
async function senders(db: PoolClient, b: string): Promise<Member[]> {
  return (
    await db.query(
      "SELECT a.id,a.address AS name FROM desk_accounts a JOIN account_keys k ON k.account=a.id WHERE a.business=$1 AND a.active AND k.mail AND a.channel='email'",
      [b],
    )
  ).rows
}
async function availability(db: PoolClient, r: Row, d: Details) {
  const range = windowOf(d.input) ?? invalid()
  const local = await db.query(
    "SELECT held_from,held_until FROM visits WHERE person=$1 AND id<>$2 AND state='Booked' AND held_until>$3 AND held_from<$4",
    [r.person, r.id, new Date(range.start), new Date(range.end)],
  )
  const blocks = local.rows.map((t) => ({
    start: t.held_from.getTime(),
    end: t.held_until.getTime(),
  }))
  const cal = (
    await db.query('SELECT payload FROM visit_calendars WHERE business=$1 AND person=$2', [
      r.business,
      r.person,
    ])
  ).rows[0]
  if (cal) {
    const cfg: Google = open(cal.payload, calendarKey(r.business, r.person))
    blocks.push(...(await busyTimes(cfg, range)))
  }
  return slots(d.input, blocks)
}
export async function jobAppointments(db: PoolClient, b: string, assigned: string[] | null) {
  const rows = await db.query<Row>(
    'SELECT * FROM visits WHERE business=$1 AND begins IS NOT NULL AND ($3 OR id=ANY($2::uuid[])) ORDER BY begins DESC',
    [b, assigned ?? [], assigned === null],
  )
  return rows.rows.map((r) => {
    const { input } = details(r)
    return {
      id: r.id,
      member: r.person,
      label:
        r.state +
        ' · ' +
        display(+r.begins!, input.zone) +
        ' · ' +
        input.title +
        (assigned === null ? ' · ' + input.name : ''),
    }
  })
}
async function billing(db: PoolClient, b: string) {
  const sandbox = await dailyBilling(db, b, 'sandbox'),
    real = await dailyBilling(db, b, 'live')
  return { sandbox, live: real }
}
function payment(boards: Awaited<ReturnType<typeof billing>>, r: Row, d: Details) {
  if (!d.invoice) return { payment: '', link: '' }
  const { mode, id } = d.invoice,
    board = boards[mode]
  const bill = board.bills.find((v) => v.id === id && v.project === r.id)
  return {
    payment: mode + ' · ' + (bill ? state(bill) : 'Check invoice'),
    link:
      r.state === 'Booked' && board.connected && bill?.status === 'open' && !bill.error
        ? bill.link
        : '',
  }
}
async function schedule(db: PoolClient, b: string): Promise<Schedule> {
  const boards = await billing(db, b)
  const rows = await db.query<Row>('SELECT * FROM visits WHERE business=$1 ORDER BY created DESC', [
    b,
  ])
  return {
    members: await members(db, b),
    senders: await senders(db, b),
    calendars: (
      await db.query('SELECT person FROM visit_calendars WHERE business=$1', [b])
    ).rows.map((r) => r.person),
    clients: Object.values(boards).flatMap((board) =>
      board.connected
        ? board.clients.map((c) => ({ id: c.id, name: c.name, email: c.email, mode: board.mode }))
        : [],
    ),
    visits: rows.rows.map((r) => {
      const d = details(r)
      return {
        ...d,
        id: r.id,
        version: r.version,
        state: r.state,
        at: r.begins?.getTime() ?? null,
        payment: payment(boards, r, d).payment,
      }
    }),
  }
}
async function cancel(db: PoolClient, r: Row, d: Details, actor: string) {
  if (r.state === 'Cancelled' || (r.begins && +r.begins <= Date.now()))
    deny('The appointment cannot be cancelled.', 409)
  d.notify = false
  d.notice = 'Stopped'
  r.state = 'Cancelled'
  await db.query('DELETE FROM visit_notices WHERE visit=$1', [r.id])
  await db.query("UPDATE visits SET version=version+1,state='Cancelled',payload=$2 WHERE id=$1", [
    r.id,
    seal(d, key(r)),
  ])
  await logAction(db, r.business, actor, 'Cancelled invitation', r.id)
}
async function change(b: string, body: unknown) {
  const a = scheduleCommand.safeParse(body).data ?? deny('Check the appointment details.', 422)
  const issue = await transaction(async (db) => {
    if (a.op === 'calendar' || a.op === 'invite') {
      const p = a.op === 'invite' ? a.input.person : a.person
      if (!(await members(db, b)).some((m) => m.id === p)) deny()
      await lock(db, p)
      if (a.op === 'calendar') {
        if (a.google) {
          if (!live) deny('Calendar connections require a secure installation.')
          await busyTimes(a.google, { start: Date.now(), end: Date.now() + 86400000 }).catch(() =>
            deny('Check the Google Calendar credentials and access.', 422),
          )
          await db.query(
            'INSERT INTO visit_calendars(business,person,payload) VALUES($1,$2,$3) ON CONFLICT(business,person) DO UPDATE SET payload=excluded.payload',
            [b, p, seal(a.google, calendarKey(b, p))],
          )
        } else await db.query('DELETE FROM visit_calendars WHERE business=$1 AND person=$2', [b, p])
        await logAction(
          db,
          b,
          'owner',
          a.google ? 'Connected calendar' : 'Disconnected calendar',
          p,
        )
        return
      }
      const i = a.input,
        id = randomUUID()
      if (i.sender && (!live || !(await senders(db, b)).some((s) => s.id === i.sender)))
        deny('Choose a connected email account.', 422)
      if (!slots(i, []).length)
        deny('Choose up to 21 days with future times that fit this duration.', 422)
      const d: Details = {
        input: i,
        zone: i.zone,
        token: randomBytes(32).toString('hex'),
        notify: false,
        invoice: null,
        notice: '',
      }
      await db.query(
        'INSERT INTO visits(id,business,person,token_hash,payload) VALUES($1,$2,$3,$4,$5)',
        [id, b, p, tokenKey(d.token), seal(d, key({ business: b, id }))],
      )
      await logAction(db, b, 'owner', 'Created private booking link', id)
      return
    }
    const r = (
      await db.query<Row>('SELECT * FROM visits WHERE business=$1 AND id=$2 FOR UPDATE', [b, a.id])
    ).rows[0]
    if (!r || r.version !== a.version) deny('Refresh this appointment.', 409)
    const d = details(r)
    if (a.op === 'cancel') return cancel(db, r, d, 'owner')
    if (
      r.state !== 'Booked' ||
      d.invoice ||
      !r.begins ||
      +r.begins <= Date.now() ||
      a.total - a.amount < 30
    )
      deny('Check the booking and deposit amount.', 409)
    const c = (await dailyBilling(db, b, a.mode)).clients.find((v) => v.id === a.client)
    if (!c || c.name !== d.input.name || c.email.toLowerCase() !== d.input.email.toLowerCase())
      deny('Match the billing customer to the invitation.', 409)
    const id = randomUUID()
    await reserveDeposit(
      db,
      b,
      a.mode,
      c.id,
      c.email.toLowerCase(),
      r.id,
      id,
      d.input.title,
      a.total,
      a.amount,
    )
    d.invoice = { id, amount: a.amount, mode: a.mode }
    await db.query('UPDATE visits SET payload=$2,version=version+1 WHERE id=$1', [
      r.id,
      seal(d, key(r)),
    ])
    await logAction(db, b, 'owner', 'Approved ' + a.mode + ' appointment deposit', r.id)
    return d.invoice
  })
  if (issue) await issueDeposit(b, issue.mode, issue.id)
  return { ok: true }
}
async function client(body: unknown): Promise<PublicVisit> {
  const a = bookingCommand.safeParse(body).data ?? deny('Check the invitation and time.', 422)
  return transaction(async (db) => {
    const hash = tokenKey(a.token)
    const p =
      (await db.query('SELECT person FROM visits WHERE token_hash=$1', [hash])).rows[0]?.person ??
      invalid()
    if (a.op === 'book') await lock(db, p)
    const r =
      (await db.query<Row>('SELECT * FROM visits WHERE token_hash=$1 FOR UPDATE', [hash]))
        .rows[0] ?? invalid()
    const d = details(r),
      i = d.input
    if (r.state === 'Cancelled' || (windowOf(i)?.end ?? 0) < Date.now()) invalid()
    if (a.op !== 'view' && a.version !== r.version)
      deny('The appointment changed. Refresh before continuing.', 409)
    const active = !r.begins || +r.begins > Date.now()
    let times: number[] = [],
      unavailable = false
    if (active && (a.op === 'view' || a.op === 'book' || a.op === 'wait')) {
      if (!(await members(db, r.business)).some((m) => m.id === p)) unavailable = true
      else
        try {
          times = await availability(db, r, d)
        } catch {
          unavailable = true
        }
    }
    if (a.op !== 'view') {
      if (!active) deny('This appointment has started.', 409)
      if (a.op === 'cancel') await cancel(db, r, d, 'client')
      else {
        if (a.op === 'mute') {
          d.notify = false
          d.notice = 'Stopped'
        } else {
          if (unavailable) deny('Calendar unavailable. Try again later.', 503)
          if (a.op === 'book') {
            if (!times.includes(a.at) || a.at <= Date.now() || a.at === r.begins?.getTime())
              deny('Choose another available time.', 409)
            r.begins = new Date(a.at)
            r.state = 'Booked'
          } else {
            if (r.state !== 'Invited') deny('Already on the list or booked.', 409)
            r.state = 'Waiting'
          }
          d.zone = a.zone
          d.notify = !!i.sender && a.notify
          d.notice = d.notify
            ? r.state === 'Booked'
              ? 'Confirmation queued'
              : 'Waiting for owner'
            : ''
        }
        await db.query('DELETE FROM visit_notices WHERE visit=$1', [r.id])
        if (r.begins)
          for (const n of notices(+r.begins, d.notify))
            await db.query('INSERT INTO visit_notices(visit,kind,due) VALUES($1,$2,$3)', [
              r.id,
              n.kind,
              new Date(n.due),
            ])
        await db.query(
          'UPDATE visits SET begins=$2,held_from=$3,held_until=$4,state=$5,payload=$6,version=version+1 WHERE id=$1',
          [
            r.id,
            r.begins,
            r.begins ? new Date(+r.begins - i.buffer * 60000) : null,
            r.begins ? new Date(+r.begins + (i.duration + i.buffer) * 60000) : null,
            r.state,
            seal(d, key(r)),
          ],
        )
        await logAction(db, r.business, 'client', 'Appointment ' + a.op, r.id)
      }
      r.version++
    }
    const brand = (await db.query('SELECT name FROM businesses WHERE id=$1', [r.business])).rows[0]
      .name
    const paid = d.invoice
      ? payment(await billing(db, r.business), r, d)
      : { payment: '', link: '' }
    return {
      brand,
      version: r.version,
      state: r.state,
      title: i.title,
      at: r.begins?.getTime() ?? null,
      zone: d.zone,
      duration: i.duration,
      times: times.filter((t) => t !== r.begins?.getTime()),
      unavailable,
      emailEnabled: !!i.sender,
      notify: d.notify,
      ...paid,
    }
  })
}
// Claim before sending. If delivery is interrupted, require an owner check
// instead of retrying a message that the mail server may have accepted.
export async function deliverVisitNotice() {
  const claim = await transaction(async (db) => {
    const next = (
      await db.query<Row & { kind: string }>(
        'SELECT v.*,n.kind FROM visits v JOIN visit_notices n ON v.id=n.visit WHERE n.due<=now() ORDER BY n.due LIMIT 1 FOR UPDATE OF v SKIP LOCKED',
      )
    ).rows[0]
    if (!next) return
    await db.query('DELETE FROM visit_notices WHERE visit=$1 AND kind=$2', [next.id, next.kind])
    const d = details(next)
    if (!d.notify || next.state !== 'Booked' || !next.begins || +next.begins <= Date.now()) return
    d.notice = next.kind + ' · delivery unconfirmed'
    await db.query('UPDATE visits SET payload=$1 WHERE id=$2', [seal(d, key(next)), next.id])
    return next
  })
  if (!claim) return
  await transaction(async (db) => {
    const r = (
      await db.query<Row>('SELECT * FROM visits WHERE id=$1 AND begins=$2 FOR UPDATE', [
        claim.id,
        claim.begins,
      ])
    ).rows[0]
    if (!r || r.state !== 'Booked' || !r.begins || +r.begins <= Date.now()) return
    const d = details(r)
    if (!d.notify || d.notice !== claim.kind + ' · delivery unconfirmed') return
    const account = (
      await db.query(
        "SELECT k.payload FROM account_keys k JOIN desk_accounts a ON a.id=k.account WHERE a.business=$1 AND a.id=$2 AND k.mail AND a.active AND a.channel='email'",
        [r.business, d.input.sender],
      )
    ).rows[0]
    if (!account) return
    const c = open(account.payload, 'account:' + d.input.sender)
    const smtp = (await mailAccess(c)).smtp()
    try {
      await smtp.sendMail({
        from: c.address,
        to: d.input.email,
        subject: claim.kind + ' · ' + d.input.title,
        text:
          d.input.title +
          '\n' +
          display(+r.begins, d.zone) +
          ' (' +
          d.zone +
          ')\n\nChange, cancel or turn off reminders privately at https://' +
          browserHost +
          '/booking.html#' +
          d.token,
      })
      d.notice = claim.kind + ' sent'
      await db.query('UPDATE visits SET payload=$1 WHERE id=$2', [seal(d, key(r)), r.id])
    } finally {
      smtp.close()
    }
  })
}
export function visitRoutes(app: FastifyInstance) {
  app.get(schedulePath, (req) => transaction((db) => schedule(db, businessOf(req))))
  app.post(schedulePath, (req) => change(businessOf(req), req.body))
  app.post(bookingPath, { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, (req) =>
    client(req.body),
  )
  if (live) {
    let working = false
    const timer = setInterval(async () => {
      if (working) return
      working = true
      try {
        await deliverVisitNotice()
      } catch {
        /* claim status stays unconfirmed */
      } finally {
        working = false
      }
    }, 15000)
    timer.unref()
    app.addHook('onClose', async () => {
      clearInterval(timer)
    })
  }
}
