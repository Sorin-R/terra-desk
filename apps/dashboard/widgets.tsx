import { useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Mail,
  FileText,
  Inbox,
  Clock3,
  CircleCheck,
  TriangleAlert,
  ChevronRight,
  Radio,
} from 'lucide-react'
import type { Case, Today } from '../../packages/contracts/index.ts'
import { activity, periods, contacts, date, urgency, outstanding, type Period } from './activity.ts'

export function Avatar({ item }: { item: Case }) {
  const initials = item.info.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
  const tint =
    (item.info.email || item.info.name)
      .split('')
      .reduce((v, c) => (v * 31 + c.charCodeAt(0)) >>> 0, 0) % 6
  return (
    <span aria-hidden className={'avatar tint' + tint}>
      {initials}
    </span>
  )
}
export function Badge({ item }: { item: Case }) {
  const label = urgency(item)
  return <span className={'badge ' + label.split(' ')[0]}>{label}</span>
}
export function Source({ item }: { item: Case }) {
  return (
    <span className="source">
      {item.source === 'form' ? (
        <>
          <FileText />
          Quote form
        </>
      ) : (
        <>
          <Mail />
          Email
        </>
      )}
    </span>
  )
}
export function Trend({ cases }: { cases: Case[] }) {
  const [period, setPeriod] = useState<Period>('Week')
  const points = activity(cases, period)
  const total = points.at(-1)!.total
  const [focus, setFocus] = useState<number | null>(null)
  const value = focus === null ? null : points[focus]
  const y = (count: number) => 93 - (count / Math.max(total, 1)) * 78
  const dx = 400 / (points.length - 1)
  let curve = 'M0 93'
  points.slice(1).forEach((p, i) => {
    const mid = dx * (i + 0.5)
    curve +=
      ' C' +
      mid +
      ' ' +
      y(points[i]!.total) +
      ' ' +
      mid +
      ' ' +
      y(p.total) +
      ' ' +
      (i + 1) * dx +
      ' ' +
      y(p.total)
  })
  return (
    <section className="card trend">
      <div className="between">
        <div>
          <h3>Enquiries</h3>
          <div className="big" key={period}>
            {total}
            <small>
              {period === 'Day' ? 'Today' : period === 'Week' ? 'Last 7 days' : 'Last 30 days'}
            </small>
          </div>
        </div>
        <div className="segments">
          {periods.map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => {
                setFocus(null)
                setPeriod(p)
              }}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
      <div
        className="plot"
        onPointerLeave={() => setFocus(null)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setFocus(Math.round(((e.clientX - box.left) / box.width) * (points.length - 1)))
        }}
      >
        <svg
          key={period}
          viewBox="0 0 400 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={
            'Running total of enquiries. ' +
            points
              .slice(1)
              .map((p) => p.label + ' · ' + p.total)
              .join(', ')
          }
        >
          <defs>
            <linearGradient id="area" x2="0" y2="1">
              <stop stopColor="#9ed3ff" stopOpacity=".45" />
              <stop offset="1" stopColor="#99bcff" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[20, 52, 93].map((n) => (
            <path key={n} d={'M0 ' + n + ' H400'} stroke="#ffffff25" strokeDasharray="3 5" />
          ))}
          <path className="fill" d={curve + ' L400 100 H0 Z'} fill="url(#area)" />
          <path
            className="draw"
            d={curve}
            fill="none"
            stroke="#e2f4ff"
            strokeWidth="2.6"
            vectorEffect="non-scaling-stroke"
          />
          {points.map(
            (p, i) =>
              p.count > 0 && <circle key={i} cx={i * dx} cy={y(p.total)} r="3" fill="#fff" />,
          )}
        </svg>
        {value && focus !== null && (
          <span
            className="hint"
            style={{ left: Math.max(14, Math.min(86, (focus * dx) / 4)) + '%' }}
          >
            {value.label} · {value.total} total
          </span>
        )}
      </div>
      <div className="ticks">
        {points.map(
          (p, i) =>
            (i === 0 ||
              i === points.length - 1 ||
              (i % (period === 'Month' ? 3 : 2) === 0 && i < points.length - 2)) && (
              <span key={i} style={{ left: (i * dx) / 4 + '%' }}>
                {p.label}
              </span>
            ),
        )}
      </div>
    </section>
  )
}
export function Ring({ cases }: { cases: Case[] }) {
  const [mail, switchSource] = useState(false)
  const n = cases.filter((x) => x.source === (mail ? 'imap' : 'form')).length
  const percentage = cases.length ? Math.round((n * 100) / cases.length) : 0
  const angle = (percentage / 100) * 2 * Math.PI
  return (
    <section className="card mix">
      <div className="between">
        <h3>Enquiry mix</h3>
        <button
          className="toggle"
          role="switch"
          aria-label="Show email share"
          aria-checked={mail}
          onClick={() => switchSource(!mail)}
        >
          <span />
        </button>
      </div>
      <div className="gauge">
        <svg viewBox="0 0 216 216" aria-hidden="true">
          <defs>
            <linearGradient id="blue">
              <stop stopColor="#899fff" />
              <stop offset="1" stopColor="#4fbaff" />
            </linearGradient>
          </defs>
          <circle cx="108" cy="108" r="96" fill="none" stroke="#ffffff1a" strokeWidth="6" />
          <circle
            className="progress"
            cx="108"
            cy="108"
            r="96"
            fill="none"
            stroke="url(#blue)"
            strokeWidth="6"
            pathLength="100"
            strokeLinecap="round"
            strokeDasharray={percentage + ' 100'}
            transform="rotate(-90 108 108)"
          />
          {Array.from({ length: 72 }, (_, i) => (
            <path
              key={i}
              d={i % 6 === 0 ? 'M108 23v11' : 'M108 23v6'}
              transform={'rotate(' + i * 5 + ' 108 108)'}
              stroke={i < percentage * 0.72 ? '#d2eaff' : '#ffffff49'}
              strokeWidth="1.5"
            />
          ))}
          <circle
            cx={108 + 96 * Math.sin(angle)}
            cy={108 - 96 * Math.cos(angle)}
            r="6"
            fill="white"
            stroke="#6dbaff"
            strokeWidth="3"
          />
        </svg>
        <div>
          <strong>
            {percentage}
            <sup>%</sup>
          </strong>
          <span>{mail ? 'Email' : 'Quote form'}</span>
          <small>
            {n} of {cases.length}
          </small>
        </div>
      </div>
      <div className="segments">
        <button aria-pressed={!mail} onClick={() => switchSource(false)}>
          Quote form
        </button>
        <button aria-pressed={mail} onClick={() => switchSource(true)}>
          Email
        </button>
      </div>
    </section>
  )
}
export function Health({ data }: { data: Today }) {
  return (
    <section className="card health">
      <h3>
        <Radio />
        Intake status
      </h3>
      <div>
        <i className={data.mail ? 'ok' : ''} />
        Mailbox {data.mail ? 'online' : 'offline'}
      </div>
      <div>
        <i className={data.worker ? 'ok' : ''} />
        Worker {data.worker ? 'online' : 'offline'}
      </div>
      <small>
        {data.pending} waiting · {data.dead} failed
      </small>
    </section>
  )
}
type Jump = (name: string, filter?: string, item?: Case) => void
function Next({ cases, go }: { cases: Case[]; go: Jump }) {
  const [index, setIndex] = useState(0)
  const active = index % Math.max(1, cases.length)
  const item = cases[active]
  return (
    <section className="card next">
      <div className="between">
        <h3>Review next</h3>
        <small>
          {item ? active + 1 : 0} / {cases.length}
        </small>
      </div>
      {item ? (
        <>
          <div className="person">
            <Avatar item={item} />
            <div>
              <strong>{item.info.name}</strong>
              <small>{item.info.subject}</small>
            </div>
          </div>
          <div className="track">
            <div style={{ width: ((active + 1) * 100) / cases.length + '%' }} />
          </div>
          <small>Reply by {date(item.due)}</small>
          <div className="controls">
            <button
              aria-label="Previous enquiry"
              disabled={cases.length < 2}
              onClick={() => setIndex(active + cases.length - 1)}
            >
              <ArrowLeft />
            </button>
            <button
              className="round white"
              aria-label="Open enquiry"
              onClick={() => go('Enquiries', 'All', item)}
            >
              <ArrowUpRight />
            </button>
            <button
              aria-label="Next enquiry"
              disabled={cases.length < 2}
              onClick={() => setIndex(active + 1)}
            >
              <ArrowRight />
            </button>
          </div>
        </>
      ) : (
        <p>No enquiries waiting.</p>
      )}
    </section>
  )
}
export function Priorities({ cases, go }: { cases: Case[]; go: Jump }) {
  cases = cases.filter(outstanding)
  return (
    <div className="priority">
      {[Inbox, CircleCheck, Clock3, TriangleAlert].map((Icon, i) => {
        const title = ['Pending review', 'On track', 'Due soon', 'Overdue'][i]!
        return (
          <button className="card metric" key={title} onClick={() => go('Enquiries', title)}>
            <div className="between">
              <Icon />
              <ArrowUpRight />
            </div>
            <strong>{i ? cases.filter((c) => urgency(c) === title).length : cases.length}</strong>
            <small>{title}</small>
          </button>
        )
      })}
    </div>
  )
}
export function Recent({ cases, go }: { cases: Case[]; go: Jump }) {
  const sorted = [...cases].sort((a, b) => b.received.localeCompare(a.received))
  return (
    <section className="card recent">
      <div className="between">
        <h3>Recent enquiries</h3>
        <button className="text" onClick={() => go('Enquiries')}>
          View all <ChevronRight />
        </button>
      </div>
      {sorted.slice(0, 3).map((item) => (
        <button className="person" key={item.id} onClick={() => go('Enquiries', 'All', item)}>
          <Avatar item={item} />
          <div>
            <strong>{item.info.name}</strong>
            <small>{item.info.subject}</small>
          </div>
          <time>{date(item.received, 'short')}</time>
        </button>
      ))}
      {!sorted.length && <p>Add a sample to see your first enquiry.</p>}
    </section>
  )
}
export function Overview({ data, go }: { data: Today; go: Jump }) {
  const cases = data.cases
  const people = contacts(cases)
  return (
    <div className="bento">
      <div className="stack left">
        <button className="card people" onClick={() => go('Contacts')}>
          <div className="between">
            <h3>Contacts</h3>
            <ArrowUpRight />
          </div>
          <div className="faces">
            {people.slice(0, 5).map((group) => (
              <Avatar key={group[0]!.id} item={group[0]!} />
            ))}
            <span>{people.length > 5 ? '+' + (people.length - 5) : people.length + ' total'}</span>
          </div>
        </button>
        <Ring cases={cases} />
        <Health data={data} />
      </div>
      <div className="stack centre">
        <Trend cases={cases} />
        <div className="duo">
          {[FileText, Mail].map((Icon, i) => {
            const source = i ? 'Email' : 'Quote form'
            const amount = cases.filter((c) => c.source === (i ? 'imap' : 'form')).length
            return (
              <button key={source} className="card channel" onClick={() => go('Enquiries', source)}>
                <div className="between">
                  <h3>
                    <Icon />
                    {i ? 'Email' : 'Quote forms'}
                  </h3>
                  <ArrowUpRight />
                </div>
                <strong>{amount}</strong>
                <div className="track">
                  <div style={{ width: (100 * amount) / (cases.length || 1) + '%' }} />
                </div>
              </button>
            )
          })}
        </div>
        <Recent cases={cases} go={go} />
      </div>
      <div className="stack right">
        <Priorities cases={cases} go={go} />
        <Next cases={cases.filter(outstanding)} go={go} />
      </div>
    </div>
  )
}
