import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import { bookingPath, display, type PublicVisit } from '../../packages/contracts/visits.ts'
import { safeLink } from '../../packages/contracts/billing.ts'
import './quotes.css'
import './visits.css'
const token = location.hash.slice(1)
const local = Intl.DateTimeFormat().resolvedOptions().timeZone
function Booking() {
  const [data, set] = useState<PublicVisit>(),
    [zone, change] = useState(local),
    [day, chooseDay] = useState(''),
    [at, choose] = useState(0),
    [notify, consent] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  async function act(op: string) {
    wait(true)
    fail('')
    try {
      if (!/^[0-9a-f]{64}$/.test(token)) throw Error('Open the complete invitation link.')
      const payload = {
        op,
        token,
        ...(op !== 'view' ? { version: data?.version } : {}),
        ...(op === 'book' || op === 'wait' ? { notify, zone } : {}),
        ...(op === 'book' ? { at } : {}),
      }
      const res = await fetch(bookingPath, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: { 'x-desk': '1', 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const d = await res.json()
      if (!res.ok) throw Error(d.error || 'Please refresh the invitation.')
      set(d)
      choose(0)
      chooseDay('')
      consent(d.notify)
      if (op === 'view' && d.state !== 'Invited') change(d.zone)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void act('view')
    const reload = () => location.reload()
    window.addEventListener('hashchange', reload)
    return () => window.removeEventListener('hashchange', reload)
  }, [])
  const days = new Map<string, number[]>()
  for (const t of data?.times ?? []) {
    const date = DateTime.fromMillis(t, { zone }).setLocale('en-GB').toFormat('cccc d LLL yyyy')
    if (!days.has(date)) days.set(date, [])
    days.get(date)!.push(t)
  }
  const selected = day || [...days.keys()][0]
  const open = data && data.state !== 'Cancelled' && (!data.at || data.at > Date.now())
  return (
    <div className="qt visit-public qt-paper">
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Loading your appointment…</p>}
      {data && (
        <>
          <div>
            <small>
              {data.brand} · {data.duration} minutes
            </small>
            <h1>{data.title}</h1>
          </div>
          {data.state === 'Cancelled' ? (
            <h2>Appointment cancelled</h2>
          ) : (
            <>
              {data.at && (
                <div className="visit-current">
                  <strong>Booking confirmed</strong>
                  <h2>{display(data.at, zone)}</h2>
                  {zone}
                  <p>Keep this private link to manage your appointment.</p>
                </div>
              )}
              {data.state === 'Waiting' && (
                <p role="status">You’re on the waiting list. No time has been reserved.</p>
              )}
              {data.payment && (
                <p>
                  Deposit · {data.payment}{' '}
                  {safeLink(data.link) && (
                    <a href={safeLink(data.link)} rel="noreferrer">
                      Open Stripe invoice ↗
                    </a>
                  )}
                </p>
              )}
              <fieldset className="visit-fields" disabled={busy}>
                <label>
                  Show times in
                  <select
                    value={zone}
                    onChange={(e) => {
                      change(e.target.value)
                      chooseDay('')
                      choose(0)
                    }}
                  >
                    {[
                      ...new Set([local, data.zone, 'UTC', ...Intl.supportedValuesOf('timeZone')]),
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                {open && (
                  <>
                    {data.unavailable ? (
                      <p>Availability is temporarily unavailable. Try refreshing shortly.</p>
                    ) : days.size ? (
                      <>
                        <h2>{data.at ? 'Choose another time' : 'Choose a time'}</h2>
                        <label>
                          Day
                          <select
                            value={selected}
                            onChange={(e) => {
                              chooseDay(e.target.value)
                              choose(0)
                            }}
                          >
                            {[...days.keys()].map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </select>
                        </label>
                        <div className="visit-grid">
                          {days.get(selected!)?.map((t) => (
                            <button key={t} aria-pressed={t === at} onClick={() => choose(t)}>
                              {DateTime.fromMillis(t, { zone }).toFormat('HH:mm')}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p>No alternative times available. Contact the business for more dates.</p>
                    )}
                    {data.emailEnabled && (
                      <label className="qt-check">
                        <input
                          type="checkbox"
                          checked={notify}
                          onChange={(e) => consent(e.target.checked)}
                        />
                        Email me a confirmation and a reminder one day before my appointment.
                      </label>
                    )}
                    {data.notify && (
                      <button onClick={() => void act('mute')}>Stop appointment emails</button>
                    )}
                    {at > 0 && (
                      <p>
                        {display(at, zone)} · {zone}
                      </p>
                    )}
                    {days.size > 0 && (
                      <button className="primary" disabled={!at} onClick={() => void act('book')}>
                        {data.at ? 'Confirm reschedule' : 'Confirm booking'}
                      </button>
                    )}
                    {data.state === 'Invited' && !data.unavailable && (
                      <button onClick={() => void act('wait')}>Join waiting list</button>
                    )}
                    {data.state !== 'Invited' && (
                      <button
                        onClick={() => {
                          if (
                            confirm('Cancel and stop reminders? Any payment needs separate review.')
                          )
                            void act('cancel')
                        }}
                      >
                        {data.at ? 'Cancel appointment' : 'Leave waiting list'}
                      </button>
                    )}
                  </>
                )}
              </fieldset>
            </>
          )}
        </>
      )}
      {data?.state !== 'Cancelled' && (
        <button disabled={busy} onClick={() => void act('view')}>
          Refresh availability
        </button>
      )}
    </div>
  )
}
createRoot(document.getElementById('quote-root')!).render(<Booking />)
