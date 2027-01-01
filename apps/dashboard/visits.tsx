import { useState } from 'react'
import { CalendarDays, ClipboardCheck, Plus, RefreshCw, Clock3 } from 'lucide-react'
import { DateTime } from 'luxon'
import {
  display,
  schedulePath,
  type Schedule,
  type Member,
} from '../../packages/contracts/visits.ts'
import { parsePounds, gbp } from '../../packages/contracts/billing.ts'
import { activeBusiness } from './business.ts'
import { useVisits, field, type Run } from './use-visits.ts'
import { JobBoard } from './jobs.tsx'
import './quotes.css'
import './visits.css'
export function Visits() {
  const [jobs, show] = useState(false)
  return (
    <div className="qt visits">
      <div className="qt-buttons">
        <button aria-pressed={!jobs} onClick={() => show(false)}>
          <CalendarDays />
          Schedule
        </button>
        <button aria-pressed={jobs} onClick={() => show(true)}>
          <ClipboardCheck />
          Job cards
        </button>
      </div>
      {jobs ? <JobBoard business={activeBusiness} /> : <Calendar />}
    </div>
  )
}
function People({ members }: { members: Member[] }) {
  return (
    <label>
      Assigned to
      <select name="person">
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
    </label>
  )
}
function Calendar() {
  const { data, busy, run, error, status, refresh, fail, tell } = useVisits<Schedule>(
    schedulePath,
    activeBusiness,
  )
  const [panel, open] = useState(''),
    [filter, pick] = useState('All')
  const today = DateTime.now().setZone('Europe/London')
  const rows = [...(data?.visits ?? [])].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))
  return (
    <section className="qt card">
      <div className="qt-row">
        <div>
          <h2>Appointments</h2>
          <small>Private invitations · Live availability</small>
        </div>
        <div className="qt-buttons">
          <button onClick={refresh} aria-label="Refresh appointments">
            <RefreshCw />
          </button>
          <button onClick={() => open(panel === 'calendar' ? '' : 'calendar')}>
            Google Calendar
          </button>
          <button className="primary" onClick={() => open(panel === 'new' ? '' : 'new')}>
            <Plus />
            New invitation
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {data && (
        <fieldset className="visit-fields" disabled={busy}>
          {panel === 'calendar' && (
            <form
              className="qt visit-panel"
              onSubmit={async (e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                const result = await run(
                  {
                    op: 'calendar',
                    person: field(f, 'person'),
                    google: Object.fromEntries(
                      ['client', 'secret', 'refresh', 'calendar'].map((k) => [k, field(f, k)]),
                    ),
                  },
                  'Calendar checked and connected.',
                )
                if (result) open('')
              }}
            >
              <h3>Google Calendar · read-only availability</h3>
              <small>
                Use a dedicated Google OAuth client with calendar free/busy access. Desk checks busy
                times before booking. It does not create Google events.
              </small>
              {data.members
                .filter((m) => data.calendars.includes(m.id))
                .map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() => {
                      if (confirm('Stop checking this calendar for existing links?'))
                        void run({ op: 'calendar', person: m.id, google: null })
                    }}
                  >
                    Disconnect {m.name}
                  </button>
                ))}
              <div className="visit-grid">
                <People members={data.members} />
                <label>
                  Calendar ID
                  <input name="calendar" defaultValue="primary" required />
                </label>
                <label>
                  Client ID
                  <input name="client" required />
                </label>
                <label>
                  Client secret
                  <input name="secret" type="password" autoComplete="new-password" required />
                </label>
                <label>
                  Refresh token
                  <input name="refresh" type="password" autoComplete="new-password" required />
                </label>
              </div>
              <button>Test and connect</button>
            </form>
          )}
          {panel === 'new' && (
            <form
              className="qt visit-panel"
              onSubmit={async (e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                const input = {
                  ...Object.fromEntries(f.entries()),
                  duration: Number(f.get('duration')),
                  buffer: Number(f.get('buffer')),
                }
                if (
                  await run(
                    { op: 'invite', input },
                    'Invitation ready. Share the private link with the named customer.',
                  )
                ) {
                  open('')
                  pick('Invited')
                }
              }}
            >
              <h3>Offer a visit</h3>
              <div className="visit-grid">
                <label>
                  Visit title
                  <input name="title" placeholder="Site inspection" required />
                </label>
                <People members={data.members} />
                <label>
                  Customer
                  <input name="name" required />
                </label>
                <label>
                  Email
                  <input name="email" type="email" required />
                </label>
                <label>
                  From date
                  <input
                    name="from"
                    type="date"
                    required
                    defaultValue={today.plus({ days: 1 }).toISODate()!}
                  />
                </label>
                <label>
                  Through date
                  <input
                    name="to"
                    type="date"
                    required
                    defaultValue={today.plus({ days: 5 }).toISODate()!}
                  />
                </label>
                <label>
                  Start
                  <input type="time" name="start" defaultValue="09:00" required />
                </label>
                <label>
                  Finish
                  <input type="time" name="end" defaultValue="17:00" required />
                </label>
                <label>
                  Duration in minutes
                  <input
                    type="number"
                    name="duration"
                    defaultValue="60"
                    min="15"
                    max="480"
                    required
                  />
                </label>
                <label>
                  Buffer each side
                  <input type="number" name="buffer" min="0" max="120" defaultValue="15" required />
                </label>
                <label>
                  Time zone
                  <select name="zone" defaultValue="Europe/London">
                    {['UTC', ...Intl.supportedValuesOf('timeZone')].map((z) => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Confirmation and reminder sender
                  <select name="sender">
                    <option value="">Email off</option>
                    {data.senders.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                Every day in this range is offered, including weekends. Choose up to 21 days.
                Selecting a sender authorises confirmations and a 24-hour reminder only if the
                customer opts in.
              </small>
              <button className="primary">Create private link</button>
            </form>
          )}
          <div className="qt-buttons">
            {['All', 'Booked', 'Invited', 'Waiting', 'Cancelled'].map((s) => (
              <button key={s} aria-pressed={filter === s} onClick={() => pick(s)}>
                {s} · {rows.filter((r) => s === 'All' || s === r.state).length}
              </button>
            ))}
          </div>
          {!rows.length && (
            <p>
              Start with a private invitation. Choose a colleague, dates and a buffer between
              visits.
            </p>
          )}
          {rows
            .filter((r) => filter === 'All' || r.state === filter)
            .map((r) => {
              const url = location.origin + '/booking.html#' + r.token
              const available = r.state !== 'Cancelled' && (!r.at || r.at > Date.now())
              return (
                <div className="qt visit-panel" key={r.id}>
                  <div className="qt-row">
                    <div>
                      <small>
                        {r.state} ·{' '}
                        {data.members.find((m) => m.id === r.input.person)?.name ?? 'Unavailable'}
                      </small>
                      <h3>{r.input.title}</h3>
                      {r.input.name} · {r.input.email}
                    </div>
                    <div>
                      <strong>
                        {r.at ? display(r.at, r.input.zone) : r.input.from + ' – ' + r.input.to}
                      </strong>
                      <small className="visit-sub">
                        <Clock3 />
                        {r.input.duration} min · {r.input.zone}
                      </small>
                    </div>
                  </div>
                  {r.notice && <small>{r.notice}</small>}
                  {r.payment && (
                    <strong>
                      {r.payment} · {gbp(r.invoice!.amount)} · Check Invoices
                      {r.state === 'Cancelled' ? ' for manual cancellation or refund' : ''}
                    </strong>
                  )}
                  {available && (
                    <>
                      <div className="qt-buttons">
                        <button
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(url)
                              tell('Link copied. Only share it with ' + r.input.name + '.')
                            } catch {
                              fail('Open the private link and copy the full address.')
                            }
                          }}
                        >
                          Copy private link
                        </button>
                        <a href={url} target="_blank" rel="noreferrer">
                          Open private link ↗
                        </a>
                        <button
                          onClick={() => {
                            if (
                              confirm(
                                'Cancel this invitation and stop reminders? Review any deposit separately.',
                              )
                            )
                              void run({ op: 'cancel', id: r.id, version: r.version })
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                      {r.state === 'Booked' && !r.invoice && (
                        <Deposit key={r.version} run={run} visit={r} data={data} fail={fail} />
                      )}
                    </>
                  )}
                </div>
              )
            })}
        </fieldset>
      )}
    </section>
  )
}
function Deposit({
  visit: r,
  run,
  data,
  fail,
}: {
  visit: Schedule['visits'][number]
  data: Schedule
  run: Run
  fail: (m: string) => void
}) {
  const clients = data.clients.filter(
    (c) => c.email.toLowerCase() === r.input.email.toLowerCase() && c.name === r.input.name,
  )
  return (
    <details>
      <summary>Request a deposit</summary>
      {!clients.length ? (
        <p>Add a customer with the same name and email in Invoices.</p>
      ) : (
        <form
          className="qt"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const c = clients[Number(f.get('client'))]!
            try {
              const amount = parsePounds(field(f, 'amount')),
                total = parsePounds(field(f, 'total'))
              if (amount < 30 || total - amount < 30) {
                fail('Use a deposit of at least £0.30 and leave £0.30 outstanding.')
                return
              }
              if (
                confirm(
                  'Create a ' +
                    c.mode +
                    ' deposit invoice for ' +
                    gbp(amount) +
                    ' on ' +
                    r.input.title +
                    '? This adds the payment link to the customer booking page.',
                )
              )
                void run(
                  {
                    op: 'deposit',
                    id: r.id,
                    version: r.version,
                    client: c.id,
                    mode: c.mode,
                    total,
                    amount,
                    confirmed: true,
                  },
                  'Check the invoice and share the original booking link.',
                )
            } catch {
              fail('Enter valid GBP amounts.')
            }
          }}
        >
          <div className="visit-grid">
            <label>
              Billing customer
              <select name="client">
                {clients.map((c, i) => (
                  <option value={i} key={i}>
                    {c.mode} · {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Job total GBP
              <input name="total" required />
            </label>
            <label>
              Deposit GBP
              <input name="amount" required />
            </label>
          </div>
          <button>Review deposit</button>
        </form>
      )}
    </details>
  )
}
