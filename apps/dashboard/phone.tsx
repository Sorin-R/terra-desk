import { useState } from 'react'
import { Headphones, PhoneCall, RefreshCw, ShieldCheck, Play } from 'lucide-react'
import {
  phonePath,
  callLimit,
  type Practice,
  type PhoneBoard,
} from '../../packages/contracts/phone.ts'
import { useVisits, field } from './use-visits.ts'
import './quotes.css'
import './visits.css'
const pages = [
  ['Practise', Headphones],
  ['Callbacks', PhoneCall],
  ['Test line', ShieldCheck],
] as const
const time = (n: number) =>
  new Date(n).toLocaleString('en-GB', {
    timeZone: 'Europe/London',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' UK'
function Choices({ data }: { data: PhoneBoard }) {
  return (
    <details>
      <summary>Approved phone answers · {data.choices.length} available</summary>
      <div className="qt-stack">
        <p>
          Choose up to 12 current customer FAQs for this form. Check every word before use. Edited
          or expired answers drop out automatically.
        </p>
        {data.choices.map((a) => (
          <label key={a.key} className="qt-check">
            <input type="checkbox" name="faqs" value={a.key} />
            <span>
              {a.question}
              <br />
              <small>{a.answer}</small>
            </span>
          </label>
        ))}
        {!data.choices.length && (
          <small>Add short, approved customer FAQs in Support to try spoken answers.</small>
        )}
      </div>
    </details>
  )
}
export function Receptionist({ business }: { business: string }) {
  const { data, busy, error, status, run, refresh, tell, fail } = useVisits<PhoneBoard, Practice>(
    phonePath,
    business,
  )
  const [tab, show] = useState<string>('Practise'),
    [result, set] = useState<Practice>(),
    [entry, select] = useState('1')
  return (
    <section aria-label="Telephone receptionist" className="qt card">
      <div className="qt-row">
        <div>
          <h2>Telephone receptionist</h2>
          <small>
            {data
              ? (data.active ? 'Test line enabled' : 'Test line off') +
                ' · ' +
                (data.open ? 'Open' : 'After hours') +
                ' · ' +
                data.hours
              : 'Owner access'}
          </small>
        </div>
        <button disabled={busy} onClick={refresh}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>
      <div className="qt-buttons">
        {pages.map(([name, Icon]) => (
          <button
            key={name}
            disabled={busy}
            aria-pressed={tab === name}
            onClick={() => {
              show(name)
              set(undefined)
              tell('')
              fail('')
            }}
          >
            <Icon size={17} />
            {name}
            {name === 'Callbacks' && data ? ' · ' + data.calls.length : ''}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {data && (
        <fieldset className="visit-fields" disabled={busy}>
          {tab === 'Practise' && (
            <div className="visit-grid">
              <form
                className="qt visit-panel"
                onChange={() => set(undefined)}
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget),
                    confidence = field(f, 'confidence')
                  set(
                    await run(
                      {
                        op: 'preview',
                        entry,
                        open: field(f, 'hours') === 'open',
                        staff: field(f, 'line') !== 'off',
                        connected: field(f, 'line') === 'answered',
                        speech: field(f, 'speech'),
                        confidence: confidence ? Number(confidence) : null,
                        confirm: f.has('confirm'),
                        faqs: f.getAll('faqs'),
                      },
                      '',
                      false,
                    ),
                  )
                }}
              >
                <h3>Simulate a call</h3>
                <small>Use fictional details. No call, charge or saved task.</small>
                <div className="visit-grid">
                  <label>
                    Office hours
                    <select name="hours">
                      <option value="closed">After hours</option>
                      <option value="open">Open</option>
                    </select>
                  </label>
                  <label>
                    Team line
                    <select name="line">
                      <option value="answered">Answered</option>
                      <option value="busy">Busy</option>
                      <option value="off">No line</option>
                    </select>
                  </label>
                </div>
                <label>
                  Caller choice
                  <select value={entry} onChange={(e) => select(e.target.value)}>
                    <option value="1">1 · Agree to speech recognition</option>
                    <option value="2">2 · Callback without speech</option>
                    <option value="0">0 · Speak to the team</option>
                    <option value="">No response</option>
                  </select>
                </label>
                {entry === '1' && (
                  <>
                    <label>
                      Fictional request
                      <textarea
                        rows={2}
                        name="speech"
                        maxLength={400}
                        defaultValue="Could I get a quote for a garden studio?"
                      />
                    </label>
                    <label>
                      Speech confidence
                      <select name="confidence">
                        <option value="0.96">High</option>
                        <option value="0.5">Low</option>
                        <option value="">Unknown</option>
                      </select>
                    </label>
                    <Choices data={data} />
                  </>
                )}
                <label className="qt-check">
                  <input type="checkbox" name="confirm" defaultChecked />
                  Caller confirms a callback if offered
                </label>
                <button type="submit" aria-pressed="true">
                  <Play size={16} /> Run simulation
                </button>
              </form>
              <div className="qt visit-panel" aria-live="polite">
                <h3>What the caller hears</h3>
                {result ? (
                  <>
                    {result.lines.map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                    <hr />
                    <strong>
                      {result.callback ? 'Would request a callback' : 'No callback saved'}
                    </strong>
                    {result.note && (
                      <small>
                        {result.note.topic} · {result.note.reason}
                      </small>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      Try an after-hours enquiry, a missed transfer or a question from your FAQ
                      list.
                    </p>
                    <small>
                      The receptionist never confirms appointments. People check all callback
                      details and handle emergencies.
                    </small>
                  </>
                )}
              </div>
            </div>
          )}
          {tab === 'Callbacks' && (
            <>
              <p>
                Check the number and wording personally. Targets are internal. Closing removes the
                saved details and completes the Today reminder.
              </p>
              {!data.calls.length && <div className="qt visit-panel">No callbacks waiting.</div>}
              {data.calls.map((c) => (
                <article key={c.id} className="qt visit-panel">
                  <div className="qt-row">
                    <h3>
                      {c.topic} · {c.id.slice(0, 8)}
                    </h3>
                    <strong>{c.uncertain ? 'Check uncertain details' : 'Review requested'}</strong>
                  </div>
                  <p>
                    {c.number} · {time(c.created)}
                  </p>
                  {c.words && <p>“{c.words}”</p>}
                  <small>{c.reason}</small>
                  <div className="qt-row">
                    <span>Target · {time(c.due)}</span>
                    <button
                      onClick={() => {
                        if (window.confirm('Close this callback and erase its details?'))
                          void run({ op: 'close', id: c.id }, 'Callback closed.')
                      }}
                    >
                      Close and erase
                    </button>
                  </div>
                </article>
              ))}
            </>
          )}
          {tab === 'Test line' && (
            <div className="qt visit-panel">
              <div className="qt-row">
                <h3>Twilio · restricted pilot</h3>
                <small>
                  {data.count} of {callLimit} calls in 24 hours
                </small>
              </div>
              {data.active ? (
                <>
                  <p>
                    Expires {time(data.active.expires)} ·{' '}
                    {data.active.staff ? 'Team line set' : 'No transfers'} · {data.active.faqs} FAQs
                  </p>
                  <label>
                    Incoming voice webhook · POST
                    <input readOnly value={data.active.url} onFocus={(e) => e.target.select()} />
                  </label>
                  <button
                    onClick={() =>
                      void run({ op: 'stop' }, 'Pilot stopped. Remove the webhook in Twilio too.')
                    }
                  >
                    Stop pilot and remove credentials
                  </button>
                </>
              ) : (
                <>
                  <p>
                    Only one test caller can use this line. Twilio charges may apply, including for
                    speech and transfers. Use a dedicated test subaccount and controlled numbers.
                    Never route customers or emergencies here.
                  </p>
                  {!data.available ? (
                    <strong>Practice only. A secured HTTPS owner installation is required.</strong>
                  ) : (
                    <form
                      className="qt-stack"
                      autoComplete="off"
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const f = new FormData(e.currentTarget)
                        await run(
                          {
                            op: 'enable',
                            account: field(f, 'account'),
                            token: field(f, 'token'),
                            tester: field(f, 'tester'),
                            line: field(f, 'line'),
                            staff: field(f, 'staff'),
                            reviewed: f.has('reviewed'),
                            faqs: f.getAll('faqs'),
                          },
                          'Pilot enabled. Configure the POST webhook on the test number.',
                        )
                      }}
                    >
                      <div className="visit-grid">
                        <label>
                          Test account SID
                          <input name="account" required />
                        </label>
                        <label>
                          Auth token
                          <input
                            type="password"
                            name="token"
                            autoComplete="new-password"
                            required
                          />
                        </label>
                      </div>
                      <div className="visit-grid">
                        <label>
                          Twilio number
                          <input name="line" type="tel" placeholder="+44…" required />
                        </label>
                        <label>
                          Allowed caller
                          <input name="tester" type="tel" placeholder="+44…" required />
                        </label>
                        <label>
                          Team line (optional)
                          <input name="staff" type="tel" placeholder="+44…" />
                        </label>
                      </div>
                      <Choices data={data} />
                      <small>
                        Twilio processes calls and transcribes speech after keypad consent. Desk
                        encrypts pending notes for ten minutes and confirmed callbacks for seven
                        days. Check separate provider retention. No recording is requested.
                      </small>
                      <label className="qt-check">
                        <input type="checkbox" name="reviewed" required />I have confirmed demand,
                        reviewed costs, disclosure, retention and the selected answers, and control
                        all test lines.
                      </label>
                      <button>Enable 24-hour pilot</button>
                    </form>
                  )}
                </>
              )}
            </div>
          )}
        </fieldset>
      )}
    </section>
  )
}
