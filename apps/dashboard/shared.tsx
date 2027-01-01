import { currencies, moneyFor } from '../../packages/contracts/region.ts'
import { useState, type FormEvent } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  UsersRound,
  BriefcaseBusiness,
  FileSpreadsheet,
  Settings2,
  RefreshCw,
  Clock3,
  LockKeyhole,
  ArrowLeft,
} from 'lucide-react'
import {
  sharedPath,
  statuses,
  alertFor,
  renderReply,
  matches,
  presets,
  type Thread,
  type Shared,
  type View,
  type Pipeline,
} from '../../packages/contracts/shared.ts'
import { stages, closed, type Stage } from '../../packages/contracts/sales.ts'
import { Sheet } from './shared-sheet.tsx'
import './shared.css'

type Submit = (action: object, done?: () => void) => void
type Props = { data: Shared; submit: Submit }
type Review = (t: Thread) => void
const fmt = (s: string) =>
  new Date(s).toLocaleString('en-GB', {
    timeZone: 'Europe/London',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' UK'
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()
  return new FormData(e.currentTarget)
}
const value = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const split = (s: string) =>
  s
    .split(/[,\n]/)
    .map((t) => t.trim())
    .filter(Boolean)
const member = (d: Shared, id: string | null) =>
  !id ? 'Unassigned' : (d.members.find((m) => m.id === id)?.name ?? 'Former colleague')
const tabs = [
  ['Inbox', UsersRound],
  ['Deals', BriefcaseBusiness],
  ['Spreadsheets', FileSpreadsheet],
  ['Configure', Settings2],
] as const
export function SharedPanel({
  business,
  memberId = 'owner',
  initial = 'Inbox',
  selected = '',
  back,
  review,
}: {
  business: string
  memberId?: string
  initial?: string
  selected?: string
  back: () => void
  review?: Review
}) {
  const [tab, show] = useState(initial)
  const client = useQueryClient()
  async function request(body?: object) {
    const res = await fetch(sharedPath, {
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
    if (!res.ok) throw Error(json.error || 'Refresh and try again.')
    return json
  }
  const q = useQuery<Shared>({
    queryKey: ['desk', 'shared', business, memberId],
    queryFn: () => request(),
    retry: false,
    refetchInterval: tab === 'Inbox' ? 10000 : false,
  })
  const write = useMutation({
    mutationFn: request,
    onSuccess: async () => {
      await q.refetch()
      for (const key of ['agent', 'shadow', 'today', 'people'])
        void client.invalidateQueries({ queryKey: ['desk', key] })
    },
  })
  const submit: Submit = (body, done) => write.mutate(body, { onSuccess: () => done?.() })
  const data = q.data
  const menu =
    data &&
    tabs.filter(
      ([name]) =>
        name === 'Inbox' || data.role === 'owner' || (name === 'Deals' && data.role !== 'service'),
    )
  return (
    <section className="people-panel shared" aria-label="Team workspace">
      <div className="people-toolbar">
        <button onClick={back}>
          <ArrowLeft />
          Back
        </button>
        {menu?.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              write.reset()
              show(name)
            }}
          >
            <Icon />
            {name}
          </button>
        ))}
        <button className="people-refresh" onClick={() => void q.refetch()}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {write.isError && <p role="alert">{write.error.message}</p>}
      {q.isError ? (
        <p role="alert">{q.error.message}</p>
      ) : !data ? (
        <p>Loading workspace…</p>
      ) : (
        <fieldset disabled={write.isPending}>
          {tab === 'Inbox' ? (
            <Queue data={data} submit={submit} review={review} />
          ) : tab === 'Deals' && data.role !== 'service' ? (
            <Deals data={data} submit={submit} selected={selected} />
          ) : (
            data.role === 'owner' &&
            (tab === 'Configure' ? (
              <Config key={data.settings.revision} data={data} submit={submit} />
            ) : (
              <Sheet data={data} request={request} refresh={() => void q.refetch()} />
            ))
          )}
        </fieldset>
      )}
    </section>
  )
}
function Queue({ data, submit, review }: Props & { review: Review | undefined }) {
  const [scope, set] = useState('Team'),
    [selected, choose] = useState(''),
    [query, search] = useState(''),
    [view, filter] = useState('')
  const now = Date.now()
  const warnings = data.threads.filter((t) => alertFor(t, now))
  const views: View[] = [
    { name: 'Waiting for customer', status: 'Waiting for customer', priority: false, tag: '' },
    { name: 'Awaiting deposit', status: 'Awaiting deposit', priority: false, tag: '' },
    ...data.settings.views,
  ]
  const saved = views.find((v) => v.name === view)
  const options = ['Mine', 'Unassigned', 'Team', 'Mentions', 'At risk']
  const include = (t: Thread, s: string) =>
    s === 'Team' ||
    (s === 'Mine' && (t.assignee === data.actor || t.cover === data.actor)) ||
    (s === 'Unassigned' && !t.assignee) ||
    (s === 'Mentions' && t.notes.some((n) => n.mention === data.actor)) ||
    (s === 'At risk' && !!alertFor(t, now))
  const list = data.threads.filter(
    (t) =>
      include(t, scope) &&
      (!saved || matches(t, saved)) &&
      [t.name, t.subject, ...t.tags].join(' ').toLowerCase().includes(query.toLowerCase()),
  )
  const active = list.find((t) => t.id === selected) ?? list[0]
  return (
    <>
      {warnings.length > 0 && (
        <div className="sh-warning" role="status">
          <Clock3 />
          {warnings.filter((t) => alertFor(t, now) === 'Due soon').length} due soon ·{' '}
          {warnings.filter((t) => alertFor(t, now) === 'Overdue').length} overdue
          <button
            onClick={() => {
              set('At risk')
              filter('')
              search('')
            }}
          >
            Review deadlines
          </button>
        </div>
      )}
      <div className="people-toolbar">
        {options.map((s) => (
          <button key={s} aria-pressed={scope === s} onClick={() => set(s)}>
            {s} · {data.threads.filter((t) => include(t, s)).length}
          </button>
        ))}
        <select aria-label="Saved view" value={view} onChange={(e) => filter(e.target.value)}>
          <option value="">All views</option>
          {views.map((v, k) => (
            <option key={k}>{v.name}</option>
          ))}
        </select>
      </div>
      <div className="people-columns">
        <section className="card">
          <input
            aria-label="Search team messages"
            placeholder="Search name, subject or tag"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {!list.length && <p>No matching conversations.</p>}
          {list.map((t) => (
            <button
              key={t.id}
              className="people-item"
              aria-pressed={active?.id === t.id}
              onClick={() => choose(t.id)}
            >
              <strong>{t.subject || t.name || 'Message'}</strong>
              <small>
                {t.name} · {member(data, t.assignee)}
              </small>
              <small>
                {t.status} · {alertFor(t, now) || t.channel}
              </small>
            </button>
          ))}
        </section>
        {active && (
          <ThreadPane
            key={active.id + ':' + (active.mine ? 'draft' : active.version)}
            t={active}
            data={data}
            submit={submit}
            review={review}
          />
        )}
      </div>
    </>
  )
}
function ThreadPane({
  data,
  t,
  submit,
  review,
}: Props & { t: Thread; review: Review | undefined }) {
  const base = { id: t.id, version: t.version }
  const [draft, edit] = useState(t.draft),
    [issue, fail] = useState('')
  const people = data.members.map((m) => (
    <option key={m.id} value={m.id}>
      {m.name} · {m.role}
    </option>
  ))
  return (
    <section className="card">
      <small>
        {t.channel} · {fmt(t.received)} · {t.priority ? 'Priority' : 'Standard'}
      </small>
      <h2>{t.subject || 'Conversation'}</h2>
      <strong>
        {t.name} {t.company}
      </strong>
      <p className="sh-body">{t.details}</p>
      <small>
        {t.answered ? 'Answered' : 'Response due ' + fmt(t.due)} · {t.status}
      </small>
      <div className="people-toolbar">
        <span>Assigned to {member(data, t.assignee)}</span>
        {t.cover && <span>Cover · {member(data, t.cover)}</span>}
        {t.tags.map((tag) => (
          <small key={tag}>{tag}</small>
        ))}
      </div>
      <details>
        <summary>Assignment, handover and tags</summary>
        <form
          onSubmit={(e) => {
            const f = fields(e)
            submit({
              ...base,
              op: 'assign',
              assignee: f.get('assignee') || null,
              cover: f.get('cover') || null,
              status: f.get('status'),
              tags: split(value(f, 'tags')),
              handover: value(f, 'handover'),
            })
          }}
        >
          <div className="sh-pair">
            <label>
              Assigned to
              <select name="assignee" defaultValue={t.assignee ?? ''}>
                <option value="">Unassigned</option>
                {people}
              </select>
            </label>
            <label>
              Cover
              <select name="cover" defaultValue={t.cover ?? ''}>
                <option value="">None</option>
                {people}
              </select>
            </label>
          </div>
          <label>
            Status
            <select name="status" defaultValue={t.status}>
              {statuses.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Tags, separated by commas
            <input name="tags" defaultValue={t.tags.join(', ')} />
          </label>
          <label>
            Private handover
            <textarea name="handover" maxLength={1000} />
          </label>
          <button>Save assignment</button>
        </form>
      </details>
      <details>
        <summary>
          <LockKeyhole />
          Internal notes · {t.notes.length}
        </summary>
        <form
          onSubmit={(e) => {
            const f = fields(e)
            submit({
              ...base,
              op: 'note',
              text: value(f, 'text'),
              mention: f.get('mention') || null,
            })
          }}
        >
          <label>
            Private team note
            <textarea required name="text" maxLength={1500} />
          </label>
          <label>
            Mention
            <select name="mention">
              <option value="">Nobody</option>
              {people}
            </select>
          </label>
          <button>Add private note</button>
        </form>
        {t.notes.map((n, i) => (
          <div key={i} className="people-line">
            <small>
              {member(data, n.author)} · {fmt(n.at)} {n.mention && ' · @' + member(data, n.mention)}
            </small>
            <p>{n.text}</p>
          </div>
        ))}
      </details>
      {t.writer && !t.mine ? (
        <p role="alert">{member(data, t.writer)} is replying. Wait for them to finish.</p>
      ) : (
        t.eligible &&
        !t.answered && (
          <>
            {t.mine ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  submit({ ...base, op: 'draft', text: draft })
                }}
              >
                <label>
                  Saved reply
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const r = data.settings.replies[Number(e.target.value)]
                      if (r && e.target.value)
                        try {
                          edit(renderReply(r.text, t))
                          fail('')
                        } catch (error) {
                          fail((error as Error).message)
                        }
                    }}
                  >
                    <option value="">Choose a reply</option>
                    {data.settings.replies.map((r, i) => (
                      <option key={i} value={i}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                {issue && <p role="alert">{issue}</p>}
                <label>
                  Reply for owner review
                  <textarea
                    rows={6}
                    value={draft}
                    required
                    maxLength={5000}
                    onChange={(e) => {
                      edit(e.target.value)
                      fail('')
                    }}
                  />
                </label>
                <small>
                  This session reserves the reply for five minutes. Only the owner can approve
                  delivery.
                </small>
                <div className="people-toolbar">
                  <button className="primary" disabled={!!issue}>
                    Save team draft
                  </button>
                  <button type="button" onClick={() => submit({ op: 'release', id: t.id })}>
                    Release
                  </button>
                </div>
              </form>
            ) : (
              <>
                {t.draft && (
                  <div className="people-line">
                    <strong>Team draft</strong>
                    <p className="sh-body">{t.draft}</p>
                  </div>
                )}
                <div className="people-toolbar">
                  <button onClick={() => submit({ op: 'start', id: t.id })}>
                    {t.draft ? 'Edit team draft' : 'Start reply'}
                  </button>
                  {review && data.role === 'owner' && (
                    <button className="primary" onClick={() => review(t)}>
                      {t.draft ? 'Review draft in Inbox' : 'Open in Inbox'}
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )
      )}
    </section>
  )
}
function Deals({ data, submit, selected }: Props & { selected: string }) {
  const [id, choose] = useState(selected),
    [search, find] = useState('')
  const current = data.deals.find((d) => d.id === id)
  const p = data.settings.pipeline
  return (
    <div className="people-columns">
      <section className="card">
        <h3>Opportunities · {data.deals.length}</h3>
        <button className="primary" onClick={() => choose(crypto.randomUUID())}>
          New opportunity
        </button>
        <input
          aria-label="Find opportunity"
          placeholder="Search opportunities"
          value={search}
          onChange={(e) => find(e.target.value)}
        />
        {data.deals
          .filter((d) => d.title.toLowerCase().includes(search.toLowerCase()))
          .map((d) => (
            <button
              className="people-item"
              key={d.id}
              aria-pressed={d.id === id}
              onClick={() => choose(d.id)}
            >
              <strong>{d.title}</strong>
              <small>
                {d.label} · {d.messages.length} messages
              </small>
              {!p.hideValue && d.value !== null && (
                <small>{moneyFor(Math.round(d.value * 100), d)}</small>
              )}
            </button>
          ))}
        <p>Choose New opportunity for a repeat purchase. Each message belongs to one purchase.</p>
      </section>
      <section className="card">
        <DealForm
          key={id + ':' + (current?.version ?? 0)}
          data={data}
          submit={submit}
          selected={id}
          choose={choose}
        />
      </section>
    </div>
  )
}
function DealForm({
  data,
  submit,
  selected,
  choose,
}: Props & { selected: string; choose: (id: string) => void }) {
  const d = data.deals.find((d) => d.id === selected)
  const [id] = useState(() => d?.id ?? crypto.randomUUID())
  const [stage, move] = useState<Stage>(d?.stage ?? 'new')
  const [term, search] = useState('')
  const [picked, pick] = useState(d?.messages ?? [])
  const busy = new Set(
    data.deals.filter((other) => other.id !== id).flatMap((other) => other.messages),
  )
  const p = data.settings.pipeline
  const items = data.threads.filter(
    (t) =>
      (!d?.social?.length || picked.includes(t.id)) &&
      !busy.has(t.id) &&
      [t.name, t.subject, t.channel].join(' ').toLowerCase().includes(term.toLowerCase()),
  )
  return (
    <form
      onSubmit={(e) => {
        const f = fields(e)
        const sale = {
          title: value(f, 'title'),
          person: f.get('person') || null,
          stage,
          currency: d?.currency ?? (value(f, 'currency') || 'GBP'),
          value: p.hideValue
            ? (d?.value ?? null)
            : value(f, 'value')
              ? Number(f.get('value'))
              : null,
          reason: value(f, 'reason'),
          remind: p.hideFollowUp ? (d?.remind ?? null) : f.get('remind') || null,
          fields: p.fields.map((field, i) => ({ name: field.name, value: value(f, 'field' + i) })),
          messages: picked,
        }
        submit(
          {
            op: 'deal',
            id,
            version: d?.version ?? 0,
            revision: data.settings.revision,
            data: sale,
          },
          () => choose(id),
        )
      }}
    >
      <h2>{d ? 'Edit opportunity' : 'New opportunity'}</h2>
      {d?.social?.map((c) => (
        <small key={c.remote}>
          {c.network} · Post {c.post} · Comment {c.remote}
        </small>
      ))}
      <label>
        Job or purchase
        <input name="title" required maxLength={120} defaultValue={d?.title} />
      </label>
      <label>
        Customer
        <select
          name="person"
          defaultValue={d?.person ?? ''}
          required={!picked.length && !d?.social?.length}
        >
          <option value="">Use linked messages</option>
          {data.people.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.company || c.email || c.id.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
      <div className="sh-pair">
        <label>
          Stage
          <select value={stage} onChange={(e) => move(e.target.value as Stage)}>
            {stages.map((s) => (
              <option value={s} key={s}>
                {p.labels[s]}
              </option>
            ))}
          </select>
        </label>
        {!p.hideValue && (
          <label>
            Value in {d?.currency ?? 'selected currency'}
            {!d && (
              <select aria-label="Deal currency" name="currency">
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
            <input type="number" step="0.01" min="0" name="value" defaultValue={d?.value ?? ''} />
          </label>
        )}
      </div>
      {stage === 'lost' && (
        <label>
          Lost reason
          <select required name="reason" defaultValue={d?.reason ?? ''}>
            <option value="">Choose a reason</option>
            {p.reasons.map((reason) => (
              <option key={reason}>{reason}</option>
            ))}
          </select>
        </label>
      )}
      {!p.hideFollowUp && !closed(stage) && (
        <label>
          Follow-up date
          <input type="date" name="remind" defaultValue={d?.remind ?? ''} />
        </label>
      )}
      {p.fields.map((field, i) => (
        <label key={field.name}>
          {field.name}
          {field.required ? ' *' : ''}
          <input
            required={field.required}
            name={'field' + i}
            maxLength={300}
            defaultValue={d?.fields.find((f) => f.name === field.name)?.value}
          />
        </label>
      ))}
      <details>
        <summary>Linked messages · {picked.length}</summary>
        <p>
          Choose all messages for this purchase. They count as one sale. Removing a link restores
          the separate enquiry.
        </p>
        <input
          type="search"
          aria-label="Find messages"
          placeholder="Find by name, channel or subject"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
        <div className="sh-options">
          {items.map((t) => (
            <label key={t.id} className="people-check">
              <input
                type="checkbox"
                checked={picked.includes(t.id)}
                onChange={(e) =>
                  pick(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id))
                }
              />
              {t.channel} · {t.subject || t.name} · {t.name} · {fmt(t.received)}
            </label>
          ))}
        </div>
        {picked
          .filter((x) => !data.threads.some((t) => t.id === x))
          .map((x) => (
            <button key={x} type="button" onClick={() => pick(picked.filter((y) => y !== x))}>
              Unlink archived message {x.slice(0, 8)}
            </button>
          ))}
      </details>
      <button className="primary">Save opportunity</button>
    </form>
  )
}
function Config({ data, submit }: Props) {
  const cfg = data.settings
  const [p, apply] = useState<Pipeline>(cfg.pipeline)
  const [replies, saveReplies] = useState(cfg.replies),
    [views, saveViews] = useState(cfg.views)
  const c = cfg.calendar
  return (
    <form
      className="card"
      onSubmit={(e) => {
        const f = fields(e)
        const calendar = {
          enabled: f.has('enabled'),
          days: f.getAll('day').map(Number),
          start: f.get('start'),
          end: f.get('end'),
          normal: Number(f.get('normal')),
          priority: Number(f.get('priority')),
          warning: Number(f.get('warning')),
          holidays: split(value(f, 'holidays')),
        }
        const pipeline = {
          labels: Object.fromEntries(stages.map((s) => [s, value(f, s)])),
          hideValue: f.has('hideValue'),
          hideFollowUp: f.has('hideFollowUp'),
          reasons: split(value(f, 'reasons')),
          fields: split(value(f, 'fields')).map((s) => ({
            name: s.replace(/\*$/, '').trim(),
            required: s.endsWith('*'),
          })),
        }
        submit({ op: 'settings', revision: cfg.revision, calendar, pipeline, replies, views })
      }}
    >
      <h2>Business settings</h2>
      <details>
        <summary>Response deadlines</summary>
        <label className="people-check">
          <input type="checkbox" name="enabled" defaultChecked={c.enabled} />
          Use UK working hours for team deadlines
        </label>
        <p>
          Existing assigned deadlines stay fixed. At risk warns the owner and managers in the team
          inbox. Choose at least one day and a shift of at least 30 minutes.
        </p>
        <div className="people-toolbar">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => (
            <label key={day} className="people-check">
              <input
                type="checkbox"
                name="day"
                value={i + 1}
                defaultChecked={c.days.includes(i + 1)}
              />
              {day}
            </label>
          ))}
        </div>
        <div className="sh-pair">
          <label>
            Opens
            <input type="time" required name="start" defaultValue={c.start} />
          </label>
          <label>
            Closes
            <input type="time" name="end" required defaultValue={c.end} />
          </label>
        </div>
        {(['normal', 'priority', 'warning'] as const).map((k, i) => (
          <label key={k}>
            {['Standard target', 'Priority target', 'Warn before deadline'][i]} in minutes
            <input required min="1" max="10080" type="number" name={k} defaultValue={c[k]} />
          </label>
        ))}
        <label>
          Holidays · one YYYY-MM-DD per line
          <textarea name="holidays" defaultValue={c.holidays.join('\n')} />
        </label>
      </details>
      <details>
        <summary>Opportunity stages and fields</summary>
        <p>
          Choose a starting point or change the labels. Asterisks mark mandatory details on managed
          opportunities.
        </p>
        <div className="people-toolbar">
          {Object.keys(presets).map((name) => (
            <button key={name} type="button" onClick={() => apply(presets[name]!)}>
              {name}
            </button>
          ))}
        </div>
        <div className="sh-options" key={JSON.stringify(p)}>
          {stages.map((s) => (
            <label key={s}>
              {presets.General!.labels[s]} label
              <input name={s} defaultValue={p.labels[s]} maxLength={120} required />
            </label>
          ))}
          <label>
            Fields · one per line, up to eight
            <textarea
              name="fields"
              defaultValue={p.fields.map((f) => f.name + (f.required ? '*' : '')).join('\n')}
            />
          </label>
          <label>
            Lost reasons · one per line
            <textarea required name="reasons" defaultValue={p.reasons.join('\n')} />
          </label>
          <label className="people-check">
            <input type="checkbox" name="hideValue" defaultChecked={p.hideValue} />
            Hide value in the editor
          </label>
          <label className="people-check">
            <input type="checkbox" name="hideFollowUp" defaultChecked={p.hideFollowUp} />
            Hide follow-up date in the editor
          </label>
        </div>
      </details>
      <details>
        <summary>Saved replies · {replies.length}</summary>
        <p>{'Use {{name}}, {{company}} and {{subject}}. Missing details block the reply.'}</p>
        {replies.map((r, i) => (
          <div key={i} className="people-line">
            <label>
              Reply name
              <input
                required
                value={r.name}
                onChange={(e) =>
                  saveReplies(replies.map((a, j) => (i === j ? { ...a, name: e.target.value } : a)))
                }
              />
            </label>
            <label>
              Reply text
              <textarea
                required
                value={r.text}
                onChange={(e) =>
                  saveReplies(replies.map((a, j) => (i === j ? { ...a, text: e.target.value } : a)))
                }
              />
            </label>
            <button type="button" onClick={() => saveReplies(replies.filter((_, j) => i !== j))}>
              Remove reply
            </button>
          </div>
        ))}
        <button type="button" onClick={() => saveReplies([...replies, { name: '', text: '' }])}>
          Add reply
        </button>
      </details>
      <details>
        <summary>Shared views · {views.length}</summary>
        {views.map((v, i) => {
          function change(patch: Partial<View>) {
            saveViews(views.map((a, j) => (i === j ? { ...a, ...patch } : a)))
          }
          return (
            <div key={i} className="people-line">
              <label>
                View name
                <input required value={v.name} onChange={(e) => change({ name: e.target.value })} />
              </label>
              <label>
                Status
                <select
                  value={v.status}
                  onChange={(e) => change({ status: e.target.value as View['status'] })}
                >
                  {['All', ...statuses].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Tag
                <input value={v.tag} onChange={(e) => change({ tag: e.target.value })} />
              </label>
              <label className="people-check">
                <input
                  type="checkbox"
                  checked={v.priority}
                  onChange={(e) => change({ priority: e.target.checked })}
                />
                Priority only
              </label>
              <button type="button" onClick={() => saveViews(views.filter((_, j) => i !== j))}>
                Remove view
              </button>
            </div>
          )
        })}
        <button
          type="button"
          onClick={() =>
            saveViews([...views, { name: '', tag: '', priority: false, status: 'All' }])
          }
        >
          Add view
        </button>
      </details>
      <button className="primary">Save business settings</button>
    </form>
  )
}
