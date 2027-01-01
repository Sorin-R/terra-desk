import { moneyFor } from '../../packages/contracts/region.ts'
import { useState, type FormEvent } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import {
  CalendarDays,
  AlarmClock,
  ReceiptText,
  Send,
  Check,
  Plus,
  RefreshCw,
  ChevronDown,
  ShieldCheck,
  NotebookPen,
} from 'lucide-react'
import {
  dailyPath,
  types,
  local,
  visible,
  permitted,
  chaseable,
  zone,
  type Item,
  type Daily,
  type Kind,
  type Proposal,
} from '../../packages/contracts/today.ts'
import './today.css'

type Result = { notice?: string; draft?: string; link?: string }
type Submit = (body: object, done?: (r: Result) => void) => void
type Props = { data: Daily; submit: Submit }
function form(e: FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
const stamp = (ms: number) =>
  new Date(ms).toLocaleString('en-GB', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
const nextHour = () => local(Date.now() + 3600000)
function Owner({ data, kind, owner = 'owner' }: { data: Daily; kind: Kind; owner?: string }) {
  return (
    <label>
      Assigned to
      <select name="owner" defaultValue={owner}>
        <option value="owner">Owner</option>
        {data.team
          .filter((m) => permitted(m.role, kind))
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.role}
            </option>
          ))}
      </select>
    </label>
  )
}
function Editor({
  data,
  submit,
  proposal,
  item,
  close,
}: { proposal?: Proposal; item?: Item; close: () => void } & Props) {
  const [request] = useState(() => proposal?.id ?? crypto.randomUUID())
  const [kind, setKind] = useState<Kind>(proposal?.kind ?? (item ? 'Follow-up' : 'Call'))
  const matches = proposal?.matches ?? []
  const choices = [...data.people].sort(
    (a, b) =>
      Number(matches.includes(b.id)) - Number(matches.includes(a.id)) ||
      a.name.localeCompare(b.name),
  )
  return (
    <form
      className="day-form"
      onSubmit={(e) => {
        const fields = form(e)
        submit(
          { ...fields, op: proposal ? 'confirm' : 'add', request, person: fields.person || null },
          close,
        )
      }}
    >
      <div className="people-toolbar">
        <NotebookPen />
        <h3>{proposal ? 'Review Telegram suggestion' : 'New action'}</h3>
      </div>
      {proposal && (
        <p>
          Check the transcript, customer and suggested time. If no time was recognised, choose one
          before confirming.
        </p>
      )}
      {matches.length > 1 && (
        <strong role="status">Which customer did you mean? Several names match.</strong>
      )}
      <label>
        Customer
        <select
          name="person"
          required={!!proposal}
          defaultValue={item?.person ?? (matches.length === 1 ? matches[0] : '')}
        >
          <option value="">{proposal ? 'Choose a customer' : 'No linked customer'}</option>
          {choices.map((p) => (
            <option key={p.id} value={p.id}>
              {matches.includes(p.id) ? 'Match · ' : ''}
              {p.name} · {p.company || p.id.slice(0, 8)}
              {p.company ? ' · ' + p.id.slice(0, 6) : ''}
            </option>
          ))}
        </select>
      </label>
      {proposal && !choices.length && (
        <p>Add a customer in People first. Return here within 24 hours.</p>
      )}
      <label>
        Type
        <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {types
            .filter((t) => !proposal || t === 'Note' || t === 'Follow-up')
            .map((t) => (
              <option key={t}>{t}</option>
            ))}
        </select>
      </label>
      <label>
        {proposal ? 'Transcript or text' : 'Details'}
        <textarea
          name="text"
          required
          maxLength={1500}
          rows={3}
          defaultValue={proposal?.text ?? item?.text ?? ''}
        />
      </label>
      <label>
        {kind === 'Note' ? 'Record date' : 'Due'} · UK time
        <input
          type="datetime-local"
          required
          name="due"
          defaultValue={proposal?.due ?? nextHour()}
        />
      </label>
      <Owner key={kind} kind={kind} data={data} />
      <div className="people-toolbar">
        <button className="primary">{proposal ? 'Confirm in Desk' : 'Save'}</button>
        <button
          type="button"
          onClick={() => (proposal ? submit({ op: 'cancel', request }, close) : close())}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
function Card({ data, item: i, submit }: Props & { item: Item }) {
  const [edit, setEdit] = useState(false)
  const [review, setReview] = useState(false)
  const [result, show] = useState<Result>({})
  const base = { id: i.id, version: i.version }
  const waiting = i.snooze > data.now
  const person = data.people.find((p) => p.id === i.person)
  const name =
    i.owner === 'owner' ? 'Owner' : (data.team.find((m) => m.id === i.owner)?.name ?? 'You')
  return (
    <article className="card day-line">
      <div className="people-toolbar">
        <strong className="day-kind">
          {i.kind}
          {i.mode ? ' · ' + i.mode : ''}
        </strong>
        <small className="people-refresh">
          {name} · {stamp(i.due)} UK
        </small>
      </div>
      <h3>{i.text}</h3>
      {person && (
        <small>
          {person.name} · {person.company}
        </small>
      )}
      {waiting && <small>Returns {stamp(i.snooze)} UK</small>}
      {i.mode && (
        <>
          <strong>{moneyFor(i.balance!, i)} outstanding</strong>
          {i.blocked && <p>On hold. Check the dispute, refund or connection in Invoices.</p>}
          {i.hold === 'dispute' && <strong>Disputed · reminders paused</strong>}
          {i.hold === 'promise' && <strong>Promised payment · {stamp(i.promise!)} UK</strong>}
        </>
      )}
      <div className="people-toolbar">
        {i.kind !== 'Invoice' && (
          <button onClick={() => submit({ ...base, op: 'complete' })}>
            <Check />
            {i.kind === 'Note' ? 'Archive' : 'Complete'}
          </button>
        )}
        {waiting && (
          <button onClick={() => submit({ ...base, op: 'snooze', until: null })}>Resume</button>
        )}
        {data.owner && i.kind === 'Quote' && (
          <button onClick={() => setEdit(!edit)}>Plan follow-up</button>
        )}
        {data.owner && chaseable(i, data.now) && (
          <button onClick={() => setReview(!review)}>Review reminder</button>
        )}
      </div>
      {edit && <Editor data={data} item={i} submit={submit} close={() => setEdit(false)} />}
      {review && chaseable(i, data.now) && (
        <div className="day-review">
          <p>
            Approve an internal draft for {moneyFor(i.balance!, i)} after a fresh Stripe check. No
            email or payment will be initiated.
          </p>
          <button
            onClick={() => {
              show({})
              submit({ ...base, op: 'review', balance: i.balance }, show)
            }}
          >
            Check Stripe and approve draft
          </button>

          {result.draft && (
            <label>
              Internal draft · review before use
              <textarea rows={6} readOnly value={result.draft} />
            </label>
          )}
        </div>
      )}
      {i.kind !== 'Note' && (
        <details>
          <summary>
            <ChevronDown />
            Schedule{data.owner && i.mode ? ' and payment holds' : ''}
          </summary>
          {data.owner && (
            <form onSubmit={(e) => submit({ ...base, op: 'change', ...form(e) })}>
              <Owner data={data} kind={i.kind} owner={i.owner} />
              <label>
                Action due · UK time
                <input required type="datetime-local" name="due" defaultValue={local(i.due)} />
              </label>
              <button>Save schedule</button>
            </form>
          )}
          <form onSubmit={(e) => submit({ ...base, op: 'snooze', ...form(e) })}>
            <label>
              Snooze until · UK time
              <input required type="datetime-local" name="until" defaultValue={nextHour()} />
            </label>
            <button>Snooze</button>
          </form>
          {data.owner && i.mode && (
            <>
              {i.hold ? (
                <button onClick={() => submit({ ...base, op: 'hold', reason: null, until: null })}>
                  Clear hold
                </button>
              ) : (
                <>
                  <button
                    onClick={() => submit({ ...base, op: 'hold', reason: 'dispute', until: null })}
                  >
                    Mark disputed
                  </button>
                  <form
                    onSubmit={(e) => submit({ ...base, op: 'hold', reason: 'promise', ...form(e) })}
                  >
                    <label>
                      Promised payment · UK time
                      <input required type="datetime-local" name="until" />
                    </label>
                    <button>Record promise</button>
                  </form>
                </>
              )}
            </>
          )}
        </details>
      )}
    </article>
  )
}
function Telegram({ data, submit }: Props) {
  const [link, setLink] = useState('')
  const bot = data.bot
  return (
    <section className="card day-connect">
      <div className="people-toolbar">
        <Send />
        <h3>Private Telegram</h3>
      </div>
      <p>
        Ask for /today, /quotes or /overdue in a private chat. Use /note or /remind to propose a
        customer action. Suggestions expire after 24 hours.
      </p>
      {!data.enabled ? (
        <p>Pairing requires an HTTPS Desk installation in live mode.</p>
      ) : bot ? (
        <>
          <strong>
            @{bot.name} · {bot.state}
          </strong>
          {bot.issue && (
            <p role="alert">Telegram did not respond. Check the dedicated bot and connection.</p>
          )}
          {bot.state === 'waiting' &&
            (link ? (
              <a href={link} target="_blank" rel="noreferrer">
                Open Telegram and press Start
              </a>
            ) : (
              <p>Waiting for Start. If you lost the link, revoke and reconnect.</p>
            ))}
          {bot.state === 'confirm' && (
            <form
              onSubmit={(e) =>
                submit({ op: 'pair', chat: bot.chat, ...form(e) }, () => setLink(''))
              }
            >
              <label>
                Code from your private chat
                <input
                  name="pin"
                  required
                  inputMode="numeric"
                  pattern="[0-9]{8}"
                  autoComplete="off"
                />
              </label>
              <button>Confirm pairing</button>
            </form>
          )}
          {bot.state !== 'paired' && (
            <small>Pairing expires {stamp(Date.parse(bot.expires))} UK</small>
          )}
          <button
            onClick={() => {
              if (confirm('Disconnect the bot and discard its pending suggestions?'))
                submit({ op: 'revoke' }, () => setLink(''))
            }}
          >
            Revoke access
          </button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            const el = e.currentTarget
            submit({ op: 'connect', ...form(e) }, (r) => {
              el.reset()
              setLink(r.link ?? '')
            })
          }}
        >
          <label>
            Dedicated bot token
            <input required type="password" autoComplete="off" name="token" />
          </label>
          <button>Connect Telegram</button>
          <small>
            Use a separate bot from BotFather. Only one private owner chat per business.
          </small>
        </form>
      )}
      <details>
        <summary>
          <ShieldCheck />
          Voice and privacy
        </summary>
        <p>
          Text commands work without AI. Enable Skills consent and the required tools under People →
          AI controls to send short voice notes or unrecognised text to OpenAI. Voice accepts up to
          60 seconds and 2 MB. Telegram receives counts and a sign-in link. Never share the pairing
          link or code.
        </p>
      </details>
    </section>
  )
}

export function DailyPage({ business, member = 'owner' }: { business: string; member?: string }) {
  const [filter, set] = useState('Due today')
  const [add, adding] = useState(false)
  async function request(body?: object) {
    const res = await fetch(dailyPath, {
      cache: 'no-store',
      headers: {
        'x-desk-business': business,
        'x-desk': '1',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    })
    if (res.status === 401) location.reload()
    const json = await res.json()
    if (!res.ok) throw Error(json.error || 'Unable to load Today.')
    return json
  }
  const q = useQuery<Daily>({
    queryKey: ['desk', 'today', business, member],
    queryFn: () => request(),
    refetchInterval: (query) => {
      const state = query.state.data
      if (!state) return 30000
      const interval = state.bot?.state === 'waiting' ? 4000 : 30000
      return state.items.reduce(
        (delay, i) => (i.snooze > state.now ? Math.min(delay, i.snooze - state.now + 50) : delay),
        interval,
      )
    },
    retry: false,
  })
  const write = useMutation<Result, Error, object>({
    mutationFn: request,
    onSuccess: async () => {
      await q.refetch()
    },
  })
  const submit: Submit = (body, done) => write.mutate(body, { onSuccess: (r) => done?.(r) })
  const data = q.data
  if (!data || q.isError)
    return (
      <button onClick={() => void q.refetch()}>
        {q.isError ? 'Unable to load Today. Retry' : 'Loading Today…'}
      </button>
    )
  const now = data.now
  const lists: Record<string, Item[]> = {
    'Due today': data.items.filter((i) => visible(i, now)),
    Upcoming: data.items.filter((i) => i.kind !== 'Note' && i.snooze <= now && !visible(i, now)),
    Snoozed: data.items.filter((i) => i.snooze > now),
    Quotes: data.items.filter((i) => i.kind === 'Quote' && i.snooze <= now),
    Invoices: data.items.filter((i) => i.mode && i.snooze <= now),
    ...(data.owner ? { Notes: data.items.filter((i) => i.kind === 'Note') } : {}),
  }
  const shown = lists[filter] ?? []
  return (
    <section className="people-panel day-panel" aria-label="Daily priorities">
      <div className="people-toolbar">
        <CalendarDays />
        <strong>{stamp(now)} UK</strong>
        <button className="people-refresh" onClick={() => void q.refetch()}>
          <RefreshCw />
          Refresh
        </button>
        {data.owner && (
          <button className="primary" onClick={() => adding(!add)}>
            <Plus />
            New action
          </button>
        )}
      </div>
      {write.data?.notice && <p role="status">{write.data.notice}</p>}
      {write.isError && <p role="alert">{write.error.message}</p>}
      <fieldset disabled={write.isPending}>
        {add && (
          <section className="card">
            <Editor data={data} submit={submit} close={() => adding(false)} />
          </section>
        )}
        {data.proposals.map((p) => (
          <section className="card day-proposal" key={p.id}>
            <Editor
              data={data}
              submit={submit}
              proposal={p}
              close={() => set(p.kind === 'Note' ? 'Notes' : 'Due today')}
            />
          </section>
        ))}
        <div className="people-toolbar">
          {Object.entries(lists).map(([label, items]) => (
            <button key={label} aria-pressed={filter === label} onClick={() => set(label)}>
              {label === 'Snoozed' ? <AlarmClock /> : label === 'Invoices' ? <ReceiptText /> : null}
              {label} · {items.length}
            </button>
          ))}
        </div>
        <div className={data.owner ? 'day-columns' : ''}>
          <div className="day-list">
            {!shown.length && (
              <section className="card">
                <h3>{filter === 'Due today' ? 'You’re all caught up' : 'Nothing here yet'}</h3>
                <p>
                  {data.owner
                    ? 'Add a call, appointment or follow-up. Linked enquiries, waiting quotes and overdue balances appear automatically.'
                    : 'Assigned work will appear here.'}
                </p>
              </section>
            )}
            {shown.map((i) => (
              <Card
                key={i.id + ':' + i.version + ':' + i.balance + ':' + i.blocked}
                data={data}
                item={i}
                submit={submit}
              />
            ))}
          </div>
          {data.owner && (
            <div className="day-list">
              <Telegram data={data} submit={submit} />
              <section className="card">
                <h3>About Today</h3>
                <p>
                  Due today includes earlier unfinished work. Time is shown in the UK time zone.
                  Completing a task leaves the original message or sale untouched.
                </p>
                <p>
                  Balances reflect the latest Desk sync. Only Stripe can clear an outstanding
                  balance. Sandbox items are labelled and excluded from bot counts.
                </p>
              </section>
            </div>
          )}
        </div>
      </fieldset>
    </section>
  )
}
