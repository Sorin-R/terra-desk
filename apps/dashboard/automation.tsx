import { useState } from 'react'
import {
  Workflow,
  CalendarClock,
  Layers,
  MessageSquareText,
  History,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react'
import {
  automationPath,
  industries,
  kits,
  kinds,
  triggers,
  presets,
  ukDay,
  type Board,
  type Preview,
  type Command,
  type Rule,
  type Industry,
  type Trigger,
} from '../../packages/contracts/automation.ts'
import { useVisits, field } from './use-visits.ts'
import './quotes.css'
import './visits.css'
import './automation.css'

const tabs = [
  ['Rules', Workflow],
  ['Repeat work', CalendarClock],
  ['Templates', Layers],
  ['Feedback', MessageSquareText],
  ['Activity', History],
] as const
type Tab = (typeof tabs)[number][0]
type Result = {
  examples?: Preview[]
  matches?: number
  counts?: { created: number; waiting: number; stopped: number }
}
type Send = (command: Command, success?: string) => Promise<Result | undefined>
const date = (value: number) =>
  new Date(value).toLocaleString('en-GB', {
    timeZone: 'Europe/London',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
const starter = (trigger: Trigger, i?: Industry): Rule => ({
  trigger,
  hours: i ? kits[i].hours : presets[trigger].hours,
  title: (i ? kits[i].label + ' · ' : '') + presets[trigger].title,
  contains: '',
})
export function Automation({ business }: { business: string }) {
  const { data, busy, error, status, run, refresh, tell, fail } = useVisits<Board, Result>(
    automationPath,
    business,
  )
  const [tab, select] = useState<Tab>('Rules'),
    [kit, choose] = useState<Industry>('Trades')
  const [draft, edit] = useState<Rule>(starter('Quote idle')),
    [preview, show] = useState<Result>()
  const change = (r: Rule) => {
    edit(r)
    show(undefined)
    tell('')
  }
  const go = (t: Tab) => {
    select(t)
    tell('')
    fail('')
    show(undefined)
  }
  const send: Send = async (command, ok) =>
    run({ revision: data?.revision, command }, ok, command.op !== 'preview')
  const active = data?.rules.find((r) => r.trigger === draft.trigger)
  const k = kits[kit]
  const scheduled = data?.schedules.filter((s) => s.next && s.state === 'Active').length ?? 0
  return (
    <section className="card qt auto8" aria-label="Automation">
      <div className="qt-row">
        <div>
          <h2>
            {tab === 'Templates' ? 'Industry templates' : tab === 'Rules' ? 'Workflow rules' : tab}
          </h2>
          <small>
            {data?.rules.length ?? 0} active rule{data?.rules.length === 1 ? '' : 's'} · {scheduled}{' '}
            schedule{scheduled === 1 ? '' : 's'} ·{' '}
            {data?.last ? 'Checked ' + date(data.last) + ' UK' : 'No checks yet'}
          </small>
        </div>
        <div className="qt-buttons">
          <button disabled={busy} onClick={refresh} aria-label="Refresh automation">
            <RefreshCw />
          </button>
          <button
            disabled={!data || busy}
            onClick={async () => {
              const c = (await send({ op: 'run' }))?.counts
              if (c)
                tell(c.created + ' created · ' + c.waiting + ' waiting · ' + c.stopped + ' stopped')
            }}
          >
            Check now
          </button>
        </div>
      </div>
      <div className="qt-buttons">
        {tabs.map(([name, Icon]) => (
          <button key={name} aria-pressed={tab === name} disabled={busy} onClick={() => go(name)}>
            <Icon />
            {name}
          </button>
        ))}
      </div>
      {data?.issue && <p role="alert">The last automatic check failed. Check now to retry.</p>}
      {error && <p role="alert">{error}</p>}
      {status && <small role="status">{status}</small>}
      {data && (
        <fieldset className="visit-fields" disabled={busy}>
          {tab === 'Rules' && (
            <div className="qt-layout">
              <div className="qt-side">
                {triggers.map((t) => (
                  <button
                    key={t}
                    aria-pressed={draft.trigger === t}
                    onClick={() => change(starter(t))}
                  >
                    <strong>{t}</strong>
                    <small>{data.rules.some((r) => r.trigger === t) ? 'Active' : 'Off'}</small>
                  </button>
                ))}
              </div>
              {active ? (
                <div className="qt visit-panel">
                  <h3>
                    <CheckCircle2 /> {active.title}
                  </h3>
                  <p>
                    {active.trigger} {active.currency ?? ''} ·{' '}
                    {active.contains
                      ? 'Contains “' + active.contains + '”'
                      : 'All matching records'}{' '}
                    · {active.hours}h delay
                  </p>
                  <small>
                    Active since {date(active.since)} UK. Stops on{' '}
                    {presets[active.trigger].stop.toLowerCase()}.
                  </small>
                  <button
                    onClick={async () => {
                      if (
                        await send(
                          { op: 'disable', trigger: active.trigger },
                          'Rule and outstanding tasks stopped.',
                        )
                      )
                        change({
                          trigger: active.trigger,
                          currency: active.currency,
                          title: active.title,
                          contains: active.contains,
                          hours: active.hours,
                        })
                    }}
                  >
                    Disable and stop open tasks
                  </button>
                </div>
              ) : (
                <form
                  className="qt visit-panel"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    show(
                      await send(
                        { op: 'preview', rule: draft },
                        'Preview only. Nothing was created.',
                      ),
                    )
                  }}
                >
                  <h3>{draft.trigger}</h3>
                  <small>
                    {
                      {
                        'Quote idle': 'Check outstanding approved quotes from approval time.',
                        'Reply received':
                          'Check eligible inbox subjects starting with Re:, AW: or SV:.',
                        'Payment received':
                          'Use fully paid, undisputed invoices in live-mode records only.',
                        'Job completed': 'Use closed jobs, including work completed by your team.',
                      }[draft.trigger]
                    }{' '}
                    Only new events after activation create tasks in Today.
                  </small>
                  {draft.trigger === 'Payment received' && (
                    <label>
                      Invoice currency
                      <select
                        value={draft.currency ?? ''}
                        onChange={(e) =>
                          change({
                            ...draft,
                            currency: (e.target.value || undefined) as Rule['currency'],
                          })
                        }
                      >
                        <option value="">Any currency</option>
                        {['GBP', 'EUR', 'USD'].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    Task title
                    <input
                      required
                      maxLength={120}
                      value={draft.title}
                      onChange={(e) => change({ ...draft, title: e.target.value })}
                    />
                  </label>
                  <div className="auto-pair">
                    <label>
                      Contains (optional)
                      <input
                        placeholder={
                          draft.trigger === 'Payment received'
                            ? 'Invoice number'
                            : 'Title or subject'
                        }
                        maxLength={80}
                        value={draft.contains}
                        onChange={(e) => change({ ...draft, contains: e.target.value })}
                      />
                    </label>
                    <label>
                      Delay in hours
                      <input
                        type="number"
                        required
                        min={0}
                        max={2160}
                        value={Number.isNaN(draft.hours) ? '' : draft.hours}
                        onChange={(e) => change({ ...draft, hours: e.target.valueAsNumber })}
                      />
                    </label>
                  </div>
                  <small>Stop when · {presets[draft.trigger].stop}</small>
                  <button className={preview ? '' : 'primary'}>Preview rule</button>
                  {preview && (
                    <div className="qt auto-preview">
                      <strong>{preview.matches} current matches · preview only</strong>
                      <small>
                        {draft.title} · {draft.hours}h after the event. Checked every minute. No
                        message or invoice will be sent.
                      </small>
                      {preview.examples?.map((e, i) => (
                        <small key={i}>
                          {e.title} · {date(e.due)} UK
                        </small>
                      ))}
                      <button
                        type="button"
                        className="primary"
                        onClick={async () => {
                          if (
                            await send(
                              { op: 'enable', rule: draft },
                              'Rule enabled for new events.',
                            )
                          )
                            show(undefined)
                        }}
                      >
                        Enable rule
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>
          )}
          {tab === 'Templates' && (
            <div className="qt-layout">
              <div className="qt-side">
                {industries.map((i) => (
                  <button
                    key={i}
                    aria-pressed={kit === i}
                    onClick={() => {
                      choose(i)
                      tell('')
                    }}
                  >
                    <strong>{i}</strong>
                    <small>{data.industries.includes(i) ? 'Added' : 'Preview'}</small>
                  </button>
                ))}
              </div>
              <div className="qt visit-panel">
                <div className="qt-row">
                  <h3>{kit} template</h3>
                  <small>{k.label}</small>
                </div>
                <div className="auto-preview">
                  <strong>Job checklist</strong>
                  {k.tasks.map((t) => (
                    <p key={t}>
                      <CheckCircle2 /> {t}
                    </p>
                  ))}
                </div>
                <div>
                  <strong>Suggested skill</strong>
                  <p>{k.skill}</p>
                </div>
                <div>
                  <strong>
                    {k.kind} · {k.months === 1 ? 'Monthly' : 'Every ' + k.months + ' months'}
                  </strong>
                  <p>
                    {k.trigger} · {k.hours}h delay
                  </p>
                </div>
                <small>
                  Adding a template makes its checklist and suggestions available. Nothing runs
                  until you choose a rule or schedule. Undo keeps your existing work.
                </small>
                {data.industries.includes(kit) ? (
                  <div className="qt-buttons">
                    <button
                      onClick={() => {
                        go('Rules')
                        change(starter(k.trigger, kit))
                      }}
                    >
                      Set up rule
                    </button>
                    <button onClick={() => go('Repeat work')}>Plan repeat work</button>
                    <button
                      onClick={() =>
                        void send(
                          { op: 'template', industry: kit, apply: false },
                          'Template removed. Existing records kept.',
                        )
                      }
                    >
                      Undo template
                    </button>
                  </div>
                ) : (
                  <button
                    className="primary"
                    onClick={() =>
                      void send(
                        { op: 'template', industry: kit, apply: true },
                        'Template added to Jobs and Repeat work.',
                      )
                    }
                  >
                    Add template
                  </button>
                )}
              </div>
            </div>
          )}
          {tab === 'Repeat work' && (
            <Repeat
              data={data}
              send={send}
              initial={data.industries.includes(kit) ? kit : undefined}
            />
          )}
          {tab === 'Feedback' && <Feedback data={data} send={send} />}
          {tab === 'Activity' && (
            <>
              <small>
                Latest 150 events · UK time. Check Today for tasks and Jobs for repeat work.
              </small>
              {!data.runs.length && (
                <p>No events yet. Preview a rule or add a schedule to get started.</p>
              )}
              {data.runs.map((v) => (
                <div className="qt visit-panel" key={v.id}>
                  <div className="qt-row">
                    <strong>{v.title}</strong>
                    <small>
                      {v.state} · due {date(v.due)}
                    </small>
                  </div>
                  <small>{v.reason}</small>
                  {(v.state === 'Waiting' || v.state === 'Created') &&
                    !v.key.startsWith('repeat:') && (
                      <button
                        onClick={() =>
                          void send({ op: 'stop', id: v.id }, 'Stopped for this event.')
                        }
                      >
                        Stop this task
                      </button>
                    )}
                </div>
              ))}
            </>
          )}
        </fieldset>
      )}
    </section>
  )
}

function Repeat({
  data,
  send,
  initial,
}: {
  data: Board
  send: Send
  initial: Industry | undefined
}) {
  const [industry, choose] = useState<Industry | undefined>(initial)
  const kit = industry ? kits[industry] : undefined
  return (
    <div className="auto-pair">
      <form
        className="qt visit-panel"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget,
            f = new FormData(form)
          if (
            await send(
              {
                op: 'schedule',
                schedule: {
                  id: crypto.randomUUID(),
                  title: field(f, 'title'),
                  first: field(f, 'first'),
                  end: field(f, 'end') || null,
                  kind: field(f, 'kind') as (typeof kinds)[number],
                  months: Number(field(f, 'months')) as 1 | 3 | 6 | 12,
                  industry: industry ?? null,
                },
              },
              'Scheduled for 09:00 UK time.',
            )
          )
            form.reset()
        }}
      >
        <h3>New schedule</h3>
        <small>
          Creates an internal job or a task in Today at 09:00 UK time. No booking, payment or
          invoice is authorised.
        </small>
        <label>
          Schedule title
          <input name="title" maxLength={120} required />
        </label>
        <label>
          Industry checklist
          <select
            value={industry ?? ''}
            onChange={(e) => choose((e.target.value || undefined) as Industry | undefined)}
          >
            <option value="">Standard</option>
            {data.industries.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
        <div className="auto-pair" key={industry ?? 'default'}>
          <label>
            Action
            <select name="kind" defaultValue={kit?.kind}>
              {kinds.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          <label>
            Repeat every
            <select name="months" defaultValue={kit?.months ?? 1}>
              {[1, 3, 6, 12].map((i) => (
                <option key={i} value={i}>
                  {i} month{i > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="auto-pair">
          <label>
            First date
            <input type="date" required name="first" min={ukDay(Date.now())} />
          </label>
          <label>
            End (optional)
            <input type="date" name="end" min={ukDay(Date.now())} />
          </label>
        </div>
        <button className="primary">Create schedule</button>
      </form>
      <div className="qt">
        <h3>Schedules</h3>
        <small>
          Pausing skips missed dates and stops open reminders. Existing jobs are kept. Cancellation
          is permanent.
        </small>
        {!data.schedules.length && <p>No repeat work yet.</p>}
        {data.schedules.map((s) => (
          <div className="qt visit-panel" key={s.id}>
            <strong>{s.title}</strong>
            <small>
              {s.kind} · {s.months === 1 ? 'Monthly' : 'Every ' + s.months + ' months'} ·{' '}
              {s.industry ?? 'Standard'}
            </small>
            <small>
              {!s.next && s.state !== 'Cancelled' ? 'Ended' : s.state}
              {s.state === 'Active' && s.next ? ' · next ' + s.next : ''}
              {s.end ? ' · until ' + s.end : ''}
            </small>
            {s.next && (
              <div className="qt-buttons">
                <button
                  onClick={() =>
                    void send({
                      op: 'change',
                      state: s.state === 'Paused' ? 'Active' : 'Paused',
                      id: s.id,
                    })
                  }
                >
                  {s.state === 'Paused' ? 'Resume' : 'Pause'}
                </button>
                <button
                  onClick={() => {
                    if (confirm('Cancel this schedule permanently?'))
                      void send({ op: 'change', id: s.id, state: 'Cancelled' })
                  }}
                >
                  Cancel schedule
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
function Feedback({ data, send }: { data: Board; send: Send }) {
  return (
    <div className="qt">
      <h3>Customer feedback</h3>
      <small>
        Share a completed job milestone in <a href="#support">Support</a> to request private
        feedback in the client portal. Every score is eligible for a review once complaints are
        resolved.
      </small>
      {!data.feedback.length && <p>No shared completed jobs yet.</p>}
      {data.feedback.map((p) => (
        <div className="qt visit-panel" key={p.person}>
          <div className="qt-row">
            <strong>{p.name}</strong>
            <small>
              {p.optedOut
                ? 'Opted out'
                : p.blocked
                  ? 'On hold · open complaint'
                  : p.portal
                    ? 'Client portal active'
                    : 'Portal inactive'}
            </small>
          </div>
          {p.available.map((j) => (
            <div key={j.id} className="qt-row">
              <small>{j.label}</small>
              {!p.optedOut && !p.blocked && (
                <button
                  onClick={() =>
                    void send(
                      { op: 'invite', job: j.id, portal: p.portal },
                      'Feedback request added to the portal.',
                    )
                  }
                >
                  Request feedback
                </button>
              )}
            </div>
          ))}
          {p.responses.map((r) => (
            <div className="qt auto-preview" key={r.id}>
              <strong>
                {r.label} · {r.score ? r.score + '/5' : 'Requested ' + date(r.at)}
              </strong>
              {r.text && <p>{r.text}</p>}
              {r.ticket && (
                <a href="#support">{r.resolved ? 'Resolved' : 'Open complaint'} · Support</a>
              )}
              {r.review ? (
                <small>
                  {r.reviewText
                    ? 'Private review · ' + r.reviewText
                    : 'Review requested ' + date(r.review)}
                </small>
              ) : (
                r.score &&
                r.portal &&
                r.portal === p.portal &&
                !p.optedOut &&
                !p.blocked && (
                  <button
                    onClick={() =>
                      void send({ op: 'review', id: r.id }, 'Review request added to the portal.')
                    }
                  >
                    Invite to review
                  </button>
                )
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
