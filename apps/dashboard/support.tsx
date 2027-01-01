import { useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Globe,
  RefreshCw,
  Send,
  MessagesSquare,
  LockKeyhole,
  Paperclip,
  ShieldCheck,
} from 'lucide-react'
import {
  helpPath,
  levels,
  type Article,
  type Ticket,
  type Support,
  type SupportResult,
  type Suggestion,
} from '../../packages/contracts/support.ts'
import { field, useVisits } from './use-visits.ts'
import { saveDownload } from './support-file.ts'
import './quotes.css'
import './visits.css'
import './support.css'
type Desk = ReturnType<typeof useVisits<Support, SupportResult>>
type Context = { data: Support; run: Desk['run'] }
const time = (at: number) =>
  new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const tabs = [
  ['Tickets', MessagesSquare],
  ['Telegram', Send],
  ['Client portals', Globe],
  ['Knowledge', BookOpen],
] as const
type Tab = (typeof tabs)[number][0]
export function SupportDesk({
  business,
  initial = 'Tickets',
  back,
}: {
  business: string
  initial?: Tab
  back?: () => void
}) {
  const { data, busy, error, status, refresh, run, tell, fail } = useVisits<Support, SupportResult>(
    helpPath,
    business,
  )
  const [tab, pick] = useState<Tab>(initial)
  return (
    <section className="qt card support" aria-label="Customer support">
      <div className="qt-row">
        <div>
          <h2>Customer support</h2>
          <small>
            {data?.owner ? 'Customer conversations and access' : 'Your assigned conversations'}
          </small>
        </div>
        <div className="qt-buttons">
          {back && (
            <button onClick={back}>
              <ArrowLeft />
              Unified Inbox
            </button>
          )}
          <button disabled={busy} onClick={refresh}>
            <RefreshCw />
            Refresh
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {data && (
        <fieldset className="visit-fields" disabled={busy}>
          <div className="qt-buttons">
            {tabs
              .filter(([t]) => data.owner || t !== 'Client portals')
              .map(([t, Icon]) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => {
                    pick(t)
                    tell('')
                    fail('')
                  }}
                >
                  <Icon />
                  {t}
                  {t === 'Tickets' || t === 'Telegram'
                    ? ' · ' +
                      data.tickets.filter((v) => !v.closed && (t === 'Tickets' || v.channel === t))
                        .length
                    : ''}
                </button>
              ))}
          </div>
          {tab === 'Client portals' ? (
            <Access data={data} run={run} />
          ) : tab === 'Knowledge' ? (
            <Knowledge data={data} run={run} />
          ) : (
            <>
              {tab === 'Telegram' && data.owner && <Bot data={data} run={run} />}
              <Inbox key={tab} data={data} run={run} telegram={tab === 'Telegram'} />
            </>
          )}
        </fieldset>
      )}
    </section>
  )
}
function Bot({ data, run }: Context) {
  const bot = data.bot
  return (
    <details className="visit-panel">
      <summary>
        {bot
          ? '@' + bot.name + ' · ' + (bot.issue ? 'Check connection' : 'Connected')
          : 'Connect a customer bot'}
      </summary>
      <p>
        Use a separate Telegram bot for customer support. Direct messages become cases. Send /new
        followed by a subject to start another issue. Replies require owner approval.
      </p>
      {bot ? (
        <div className="qt-buttons">
          <a target="_blank" rel="noreferrer" href={'https://t.me/' + bot.name}>
            Open bot ↗
          </a>
          <button
            onClick={() => {
              if (confirm('Disconnect this customer bot? Existing cases stay in Desk.'))
                void run({ op: 'disconnect', id: bot.id })
            }}
          >
            Disconnect
          </button>
        </div>
      ) : (
        <form
          className="qt-buttons"
          onSubmit={async (e) => {
            e.preventDefault()
            const f = e.currentTarget
            const token = field(new FormData(f), 'token')
            f.reset()
            await run({ op: 'register', token }, 'Bot connected. Refresh to check for messages.')
          }}
        >
          <label>
            Customer bot token
            <input type="password" required name="token" autoComplete="new-password" />
          </label>
          <button>Check and connect</button>
        </form>
      )}
    </details>
  )
}
function Inbox({ data, run, telegram }: Context & { telegram: boolean }) {
  const [filter, pick] = useState('Open'),
    [search, type] = useState(''),
    [selected, select] = useState('')
  const tickets = data.tickets.filter(
    (t) =>
      (!telegram || t.channel === 'Telegram') &&
      [t.title, t.customer, t.category, t.id]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  const matches = (t: Ticket, f: string) =>
    f === 'All' ||
    (f === 'Resolved'
      ? !!t.closed
      : f === 'Needs reply'
        ? t.handoff
        : f === 'Overdue'
          ? !t.closed && t.due < Date.now()
          : !t.closed)
  const rows = tickets.filter((t) => matches(t, filter))
  const current = rows.find((t) => t.id === selected) ?? rows[0]
  return (
    <>
      <div className="qt-row">
        <div className="qt-buttons">
          {['Open', 'Needs reply', 'Overdue', 'Resolved', 'All'].map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => {
                pick(f)
                select('')
              }}
            >
              {f} · {tickets.filter((t) => matches(t, f)).length}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search cases"
          placeholder="Search cases"
          value={search}
          onChange={(e) => type(e.target.value)}
        />
      </div>
      {!current ? (
        <p>No matching cases. Refresh to check for new messages.</p>
      ) : (
        <div className="qt-layout">
          <div className="qt-side">
            {rows.map((t) => (
              <button key={t.id} aria-pressed={t === current} onClick={() => select(t.id)}>
                <small>
                  {t.channel} · {t.level}
                </small>
                <strong>{t.title}</strong>
                <small>
                  {t.customer} · {t.closed ? 'Resolved' : t.handoff ? 'Needs reply' : 'In progress'}
                </small>
              </button>
            ))}
          </div>
          <Thread key={current.id + ':' + current.version} data={data} run={run} ticket={current} />
        </div>
      )}
    </>
  )
}
function Thread({ data, run, ticket: t }: Context & { ticket: Ticket }) {
  const [text, write] = useState(''),
    [mode, choose] = useState('Reply'),
    [preview, show] = useState(false),
    [source, cite] = useState(''),
    [suggestion, set] = useState<Suggestion>(),
    [audience, scope] = useState('Customers')
  const ref = { id: t.id, version: t.version }
  const sendable = t.channel === 'Portal' || data.owner
  async function draft(ai: boolean) {
    const r = await run({ op: 'draft', ...ref, ai, audience }, '', false)
    set(r?.suggestion)
  }
  function reset(m: string) {
    choose(m)
    show(false)
    write('')
    cite('')
  }
  return (
    <article className="visit-panel qt">
      <div>
        <small>
          {t.category} · {t.id.slice(0, 8).toUpperCase()} · {t.channel}
        </small>
        <h3>{t.title}</h3>
        <strong>{t.customer}</strong>
      </div>
      {t.closed ? (
        <div className="qt-row">
          Resolved {time(t.closed)}
          <button onClick={() => void run({ op: 'reopen', ...ref })}>Reopen case</button>
        </div>
      ) : (
        <>
          <small className={t.due < Date.now() ? 'sp-overdue' : ''}>
            {t.due < Date.now() ? 'Overdue' : 'Due'} · {time(t.due)} ·{' '}
            {t.handoff ? 'Awaiting a person' : 'In progress'}
          </small>
          <div className="qt-buttons">
            <label>
              Priority
              <select
                value={t.level}
                onChange={(e) => void run({ op: 'priority', ...ref, level: e.target.value })}
              >
                {levels.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            {data.owner && (
              <label>
                Assigned to
                <select
                  value={t.assigned}
                  onChange={(e) => void run({ op: 'assign', ...ref, member: e.target.value })}
                >
                  {!data.team.some((m) => m.id === t.assigned) && (
                    <option value={t.assigned}>Reassign</option>
                  )}
                  {data.team.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </>
      )}
      <div className="sp-history">
        {t.events.map((e) => (
          <section className="sp-event" data-kind={e.type} key={e.id}>
            <small>
              {e.type} · {time(e.at)} {e.delivery && ' · ' + e.delivery}
              {e.source && ' · ' + e.source}
            </small>
            <p>{e.text}</p>
            {e.attachment && (
              <button
                onClick={async () => {
                  const r = await run(
                    { op: 'attachment', id: t.id, message: e.id },
                    'Check the file before opening it.',
                    false,
                  )
                  if (r?.file) saveDownload(r.file)
                }}
              >
                <Paperclip />
                {e.attachment}
              </button>
            )}
          </section>
        ))}
      </div>
      {!t.closed && (
        <>
          <details className="sp-help">
            <summary>Support assistant</summary>
            <div className="qt">
              <small>
                Use the latest customer message. AI checks send masked text and a matching approved
                passage to the configured provider.
              </small>
              <div className="qt-buttons">
                <label>
                  Audience
                  <select
                    value={audience}
                    onChange={(e) => {
                      scope(e.target.value)
                      set(undefined)
                    }}
                  >
                    <option>Customers</option>
                    <option>Staff</option>
                  </select>
                </label>
                <button onClick={() => void draft(false)}>Find answer</button>
                {audience === 'Customers' ? (
                  <button onClick={() => void draft(true)}>Check with AI</button>
                ) : (
                  <small>Staff guidance stays local.</small>
                )}
              </div>
              {suggestion && (
                <div className="qt">
                  <strong>{suggestion.engine}</strong>
                  <small>{suggestion.reason}</small>
                  {suggestion.text && (
                    <>
                      <p>{suggestion.text}</p>
                      {audience === 'Staff' ? (
                        <small>Internal guidance only</small>
                      ) : (
                        sendable && (
                          <button
                            onClick={() => {
                              reset('Reply')
                              write(suggestion.text)
                              cite(suggestion.source)
                            }}
                          >
                            Use as draft
                          </button>
                        )
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </details>
          <div className="qt-buttons">
            {['Reply', 'Internal note', 'Resolve'].map((m) => (
              <button key={m} aria-pressed={mode === m} onClick={() => reset(m)}>
                {m}
              </button>
            ))}
          </div>
          {mode === 'Reply' && !sendable ? (
            <p>Leave an internal note for the owner to reply on Telegram.</p>
          ) : (
            <>
              <label>
                {mode === 'Reply'
                  ? 'Customer reply'
                  : mode === 'Resolve'
                    ? 'Resolution · staff only'
                    : 'Staff only'}
                <textarea
                  rows={4}
                  maxLength={3000}
                  value={text}
                  onChange={(e) => {
                    write(e.target.value)
                    show(false)
                    cite('')
                  }}
                />
              </label>
              {mode === 'Reply' ? (
                <>
                  {source && (
                    <small>Source · {data.sources.find((a) => a.id === source)?.title}</small>
                  )}
                  {preview ? (
                    <div className="qt sp-event">
                      <strong>
                        To {t.customer} · {t.channel}
                      </strong>
                      <p>{text}</p>
                      <small>Check for private information before sending.</small>
                      <button
                        className="primary"
                        onClick={() =>
                          void run(
                            { op: 'reply', ...ref, text, source: source || null, confirmed: true },
                            t.channel === 'Portal'
                              ? 'Reply posted to the private portal.'
                              : 'Reply sent to Telegram.',
                          )
                        }
                      >
                        <Send />
                        Approve and send
                      </button>
                    </div>
                  ) : (
                    <button className="primary" disabled={!text.trim()} onClick={() => show(true)}>
                      Preview reply
                    </button>
                  )}
                </>
              ) : (
                <button
                  disabled={!text.trim()}
                  onClick={() =>
                    void run({ op: mode === 'Resolve' ? 'resolve' : 'note', ...ref, text })
                  }
                >
                  {mode === 'Resolve' ? 'Resolve case' : 'Save private note'}
                </button>
              )}
            </>
          )}
        </>
      )}
    </article>
  )
}
function Access({ data, run }: Context) {
  const people = data.people.filter((p) => p.email)
  const [person, pick] = useState(''),
    [result, issued] = useState<SupportResult>()
  const p = people.find((v) => v.id === person)
  const link = data.portals.find((v) => v.person === person)
  return (
    <>
      <div>
        <h3>Share a private workspace</h3>
        <small>
          Only selected items are shared. The customer can also open support requests. Add contacts
          with an email address in People.
        </small>
      </div>
      <label>
        Customer
        <select
          value={person}
          onChange={(e) => {
            pick(e.target.value)
            issued(undefined)
          }}
        >
          <option value="">Choose a customer</option>
          {people.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} · {v.email}
            </option>
          ))}
        </select>
      </label>
      {p && (
        <>
          {link && (
            <div className="qt-row">
              <strong>{link.active ? 'Active until ' + time(link.expires) : 'Inactive'}</strong>
              {link.active && (
                <button
                  onClick={async () => {
                    if (
                      confirm('Disable this client link immediately?') &&
                      (await run({ op: 'revoke', id: link.id, version: link.version }))
                    )
                      issued(undefined)
                  }}
                >
                  Revoke access
                </button>
              )}
            </div>
          )}
          {result?.token && (
            <div className="qt visit-panel">
              <strong>
                <LockKeyhole /> Share these separately
              </strong>
              <small>
                Shown once. Send the link privately and the code through a different channel. Keep
                both out of public messages.
              </small>
              <label>
                Private portal link
                <input
                  readOnly
                  onFocus={(e) => e.target.select()}
                  value={location.origin + '/portal.html#' + result.token}
                />
              </label>
              <label>
                Access code
                <input readOnly onFocus={(e) => e.target.select()} value={result.code} />
              </label>
              <button onClick={() => issued(undefined)}>Hide access details</button>
            </div>
          )}
          <form
            className="qt"
            key={p.id + ':' + link?.version}
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              if (
                !confirm(
                  'Issue access for ' +
                    p.name +
                    ' with ' +
                    f.getAll('item').length +
                    ' selected records? Any previous link will stop working.',
                )
              )
                return
              const r = await run(
                {
                  op: 'publish',
                  person: p.id,
                  version: link?.version ?? 0,
                  items: f.getAll('item'),
                  days: Number(f.get('days')),
                  confirmed: true,
                },
                'Access issued. Copy both details now.',
              )
              issued(r)
            }}
          >
            {!p.available.length && (
              <small>No eligible items. You can still issue access for support.</small>
            )}
            {p.available.map((i) => (
              <label key={i.key} className="qt-check sp-select">
                <input
                  type="checkbox"
                  name="item"
                  value={i.key}
                  defaultChecked={link?.items.includes(i.key) ?? false}
                />
                <span>
                  <small>{i.kind}</small>
                  <br />
                  {i.label}
                  <small className="visit-pre">{i.detail}</small>
                </span>
              </label>
            ))}
            <label>
              Access in days
              <input type="number" required name="days" min="1" max="90" defaultValue={14} />
            </label>
            <small>
              Check every selected file and milestone for private content. Confirm the customer name
              and email match the original record.
            </small>
            <button className="primary">
              <ShieldCheck />
              {link?.active ? 'Replace link and code' : 'Issue link and code'}
            </button>
          </form>
        </>
      )}
    </>
  )
}
function Knowledge({ data, run }: Context) {
  const [query, search] = useState('')
  const list = data.sources.filter((v) =>
    [v.title, v.question, v.answer, v.kind, v.audience]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase()),
  )
  return (
    <>
      <div>
        <h3>Knowledge library</h3>
        <small>
          Use one short approved passage per question. Retire an outdated passage before approving
          its replacement.
        </small>
      </div>
      {data.owner && (
        <details className="visit-panel">
          <summary>Add a passage</summary>
          <form
            className="qt"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              if (
                await run(
                  { op: 'source', input: Object.fromEntries(new FormData(form)) },
                  'Saved for review. Check the audience before approval.',
                )
              )
                form.reset()
            }}
          >
            <div className="visit-grid">
              <label>
                Source type
                <select name="kind">
                  <option>FAQ</option>
                  <option>Manual</option>
                  <option>Policy</option>
                </select>
              </label>
              <label>
                Audience
                <select name="audience">
                  <option>Staff</option>
                  <option>Customers</option>
                </select>
              </label>
              <label>
                Approved through · UK date
                <input type="date" name="expires" required />
              </label>
            </div>
            <label>
              Source title and section
              <input name="title" required maxLength={120} />
            </label>
            <label>
              Question
              <input name="question" required minLength={5} maxLength={300} />
            </label>
            <label>
              Exact answer
              <textarea name="answer" required rows={4} maxLength={3000} />
            </label>
            <button className="primary">Save for review</button>
          </form>
        </details>
      )}
      <input
        type="search"
        aria-label="Search knowledge"
        placeholder="Search questions, policies or manuals"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {list.map((a) => (
        <Passage key={a.id} a={a} owner={data.owner} run={run} />
      ))}
    </>
  )
}
function Passage({ a, owner, run }: { a: Article; owner: boolean; run: Desk['run'] }) {
  const current = a.until > Date.now()
  return (
    <article className="qt visit-panel">
      <small>
        {a.kind} · {a.audience} · {!current ? 'Expired' : a.approved ? 'Approved' : 'Inactive'} ·{' '}
        {a.expires}
      </small>
      <h3>{a.title}</h3>
      <strong>{a.question}</strong>
      <p className="visit-pre">{a.answer}</p>
      {owner && current && (
        <button
          onClick={() => {
            if (a.approved || confirm('Approve the exact passage for ' + a.audience + '?'))
              void run({ op: 'approve', id: a.id, approved: !a.approved })
          }}
        >
          {a.approved ? 'Retire passage' : 'Approve for ' + a.audience}
        </button>
      )}
    </article>
  )
}
