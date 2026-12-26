import { businessFetch, primaryBusiness } from './business.ts'
import React, { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  ChartNoAxesColumn,
  FileText,
  Mail,
  Inbox,
  BadgeCheck,
  BriefcaseBusiness,
  MessagesSquare,
} from 'lucide-react'
import {
  inboxSources,
  socialNames,
  type MessageSource,
  type InboxSource,
  type ReceivedMetrics,
  type ShadowSummary,
} from '../../packages/contracts/shadow.ts'

export type InboxCard = InboxSource | 'qualified' | 'upwork'
export const channelLabels = {
  qualified: 'Qualified',
  all: 'All messages',
  email: 'Email',
  upwork: 'Upwork',
  quote: 'Quote Forms',
  chat: 'Website Chat',
  ...socialNames,
}
export const sources = inboxSources.filter((c): c is MessageSource => c !== 'all')
export function pendingCount(summary: ShadowSummary, card: InboxCard) {
  if (card === 'qualified' || card === 'chat') return 0
  // The review queue for All messages includes Upwork in its physical email channel.
  if (card === 'email')
    return Math.max(
      0,
      (summary.pendingByChannel?.email ?? 0) - (summary.pendingByChannel?.upwork ?? 0),
    )
  if (card !== 'all') return summary.pendingByChannel?.[card] ?? 0
  return sources.reduce(
    (sum, c) => sum + (c === 'chat' ? 0 : (summary.pendingByChannel?.[c] ?? 0)),
    0,
  )
}
const ranges = { today: 'Today', week: '7 days', month: '30 days', retained: 'All retained' }
type Period = keyof typeof ranges
const number = new Intl.NumberFormat('en-GB')
function breakdown(
  data: ReceivedMetrics | undefined,
  period: Period,
  includeUpwork = !!data?.upwork,
) {
  const displayed: (MessageSource | 'upwork')[] = [...sources]
  if (includeUpwork) displayed.splice(displayed.indexOf('email') + 1, 0, 'upwork')
  const rows = displayed.map((channel) => ({ channel, count: data?.[channel]?.[period] ?? 0 }))
  const total = rows.reduce((sum, item) => sum + item.count, 0)
  return { total, rows: rows.map((item) => ({ ...item, share: total ? item.count / total : 0 })) }
}
export function ChannelIcon({ channel }: { channel: InboxCard }) {
  const Icon = {
    qualified: BadgeCheck,
    all: Inbox,
    email: Mail,
    upwork: BriefcaseBusiness,
    quote: FileText,
    chat: MessagesSquare,
    messenger: null,
    instagram: null,
    whatsapp: null,
  }[channel]
  return (
    <span className="source-icon" aria-hidden="true">
      {Icon ? (
        <Icon />
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {channel === 'instagram' ? (
            <>
              <rect x="3" y="3" width="18" height="18" rx="5" />
              <circle cx="12" cy="12" r="4.2" />
              <circle fill="currentColor" stroke="none" cx="17.5" cy="6.7" r="1.15" />
            </>
          ) : channel === 'messenger' ? (
            <>
              <path d="M12 2.8c-5.5 0-9.5 3.9-9.5 9a8.8 8.8 0 0 0 3.2 6.8l.2 3.1 3.2-1.5c.9.3 1.9.5 2.9.5 5.5 0 9.5-3.9 9.5-8.9s-4-9-9.5-9Z" />
              <path
                d="m6 14.5 4.3-5.8 3.9 2.8 4-2.9-4.3 6-4-2.8Z"
                fill="currentColor"
                stroke="none"
              />
            </>
          ) : (
            <>
              <path d="M3 21.2l1.4-4.6a9.3 9.3 0 1 1 3.5 3.2Z" />
              <path
                d="M9.1 7.2c-.7-.4-2 .8-2 2.2 0 2.5 4.2 7 7.3 7 1.5 0 2.6-1.3 2.1-2.2l-2.6-1.3-1.2 1.2a8.3 8.3 0 0 1-3.2-3.2l1-1.2Z"
                fill="currentColor"
                strokeWidth=".5"
              />
            </>
          )}
        </svg>
      )}
    </span>
  )
}
export function ChannelMetrics({
  summary,
  showUpwork = primaryBusiness,
  channel,
  choose,
  report,
}: {
  summary: ShadowSummary
  showUpwork?: boolean
  channel: InboxCard
  choose: (c: InboxCard) => void
  report: () => void
}) {
  const { total, rows } = breakdown(summary.receivedByChannel, 'retained', showUpwork)
  return (
    <section className="inbox-metrics" aria-label="Messages received">
      <div className="metric-heading">
        <h3>
          <ChartNoAxesColumn /> Messages received <small>All retained</small>
        </h3>
        <button onClick={report}>
          View report <ArrowUpRight />
        </button>
      </div>
      <div
        className={showUpwork ? 'inbox-sources with-upwork' : 'inbox-sources'}
        role="group"
        aria-label="Channel"
      >
        {[
          {
            channel: 'qualified' as const,
            count: summary.qualified ?? 0,
            share: total ? (summary.qualified ?? 0) / total : 0,
          },
          { channel: 'all' as const, count: total, share: total ? 1 : 0 },
          ...rows,
        ].map(({ channel: c, count, share }) => {
          const pending = pendingCount(summary, c)
          return (
            <button
              key={c}
              data-source={c}
              aria-label={channelLabels[c]}
              aria-description={
                number.format(count) +
                (c === 'qualified' ? ' active qualified leads' : ' received') +
                (pending ? ', ' + pending + ' to review' : '')
              }
              aria-pressed={channel === c}
              onClick={() => choose(c)}
            >
              <span className="source-name">
                <ChannelIcon channel={c} />
                {channelLabels[c]}
              </span>
              <span className="source-value">
                <strong>{number.format(count)}</strong>
                {!!pending && <small className="wa-pending">{pending} to review</small>}
              </span>
              <span className="source-track" aria-hidden="true">
                {c === 'all' ? (
                  rows.map((row) => (
                    <span
                      key={row.channel}
                      data-source={row.channel}
                      style={{ width: row.share * 100 + '%' }}
                    />
                  ))
                ) : (
                  <span style={{ width: share * 100 + '%' }} />
                )}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
export function MiniMix({ metrics }: { metrics: ReceivedMetrics }) {
  const { rows } = breakdown(metrics, 'retained')
  return (
    <div className="mini-mix" aria-label="Messages received by channel">
      {rows.map(({ channel, count }) => (
        <span key={channel} data-source={channel}>
          <ChannelIcon channel={channel} />
          {channelLabels[channel]} <b>{number.format(count)}</b>
        </span>
      ))}
    </div>
  )
}
export function InboxReport({ open }: { open: () => void }) {
  const [period, setPeriod] = useState<Period>('month')
  const { data, error } = useQuery({
    queryKey: ['desk', 'shadow', 'metrics'],
    queryFn: async (): Promise<ReceivedMetrics> => {
      const response = await businessFetch('/v1/shadow/metrics', { cache: 'no-store' })
      if (!response.ok) throw Error('Could not refresh message totals.')
      return response.json()
    },
    refetchInterval: 15000,
    gcTime: 0,
  })
  const { total, rows } = breakdown(data, period)
  return (
    <section className="card volume-report" aria-label="Received messages by channel">
      <div className="volume-title">
        <h2>Messages received</h2>
        <div role="group" aria-label="Reporting period">
          {(Object.keys(ranges) as Period[]).map((p) => (
            <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
              {ranges[p]}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert">{error.message}</p>}
      {!data && !error && <p>Loading message counts…</p>}
      {data && (
        <>
          <div className="volume-content">
            <div className="volume-wheel">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="50" stroke="var(--wash)" />
                {rows.map(
                  ({ channel, share }, index) =>
                    share > 0 && (
                      <circle
                        key={channel}
                        data-source={channel}
                        cx="60"
                        cy="60"
                        r="50"
                        pathLength="100"
                        stroke="var(--ink)"
                        strokeDasharray={
                          Math.max(share * 100 - (share < 1 ? 0.65 : 0), share * 50) + ' 100'
                        }
                        strokeDashoffset={
                          -100 * rows.slice(0, index).reduce((n, item) => n + item.share, 0)
                        }
                      />
                    ),
                )}
              </svg>
              <div>
                <strong>{number.format(total)}</strong>
                <small>{total === 1 ? 'Message' : 'Messages'}</small>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Received</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ channel, count, share }) => (
                  <tr key={channel} data-source={channel}>
                    <th scope="row">
                      <span>
                        <ChannelIcon channel={channel} />
                        {channelLabels[channel]}
                      </span>
                    </th>
                    <td>{number.format(count)}</td>
                    <td>
                      {share > 0 && share < 0.001
                        ? '<0.1%'
                        : (share * 100).toLocaleString('en-GB', { maximumFractionDigits: 1 }) + '%'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!total && <p>No incoming messages for this period.</p>}
          <div className="volume-note">
            <small>
              Counts individual incoming messages, including archived messages and those awaiting
              review. Excludes outgoing replies and discarded messages. Periods include today,
              London time.
            </small>
            <button onClick={open}>
              Unified Inbox <ArrowUpRight />
            </button>
          </div>
        </>
      )}
    </section>
  )
}
