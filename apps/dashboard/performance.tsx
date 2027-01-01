import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { activeBusiness, businessFetch } from './business.ts'
import { sumRows, type Performance } from '../../packages/contracts/performance.ts'
import { reportPath } from '../../packages/contracts/quotes.ts'
import { amounts, moneyFor } from '../../packages/contracts/region.ts'
import { type Mode } from '../../packages/contracts/billing.ts'
import { reminderDate } from '../../packages/contracts/sales.ts'
import './quotes.css'
const labels = {
  leads: 'Lead sources',
  replies: 'First reply',
  decisions: 'Quote decisions',
  sales: 'Booked sales',
  cash: 'Net collected',
}
const basis = {
  leads: 'Opportunities created in this range. Linked messages count once per purchase.',
  replies:
    'Eligible messages received in this range. Average elapsed time to first recorded reply. Unanswered messages are excluded from the average.',
  decisions: 'Accepted or declined in this range. Revised drafts and expired links are excluded.',
  sales:
    'Accepted quotes by decision date and other current wins by opportunity creation date. A linked win is counted once.',
  cash: 'Payments by recorded payment date, less successful refunds by refund creation date. Legacy payments use the invoice paid date.',
}
type Tab = keyof typeof labels
function duration(ms: number) {
  const mins = Math.round(ms / 60000)
  return mins >= 60 ? Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm' : mins + ' min'
}
export default function PerformanceReport() {
  const date = new Date().toISOString()
  const [from, start] = useState(reminderDate(date, -29)),
    [to, end] = useState(reminderDate(date, 0)),
    [mode, switchMode] = useState<Mode>('live'),
    [tab, select] = useState<Tab>('leads'),
    [filter, choose] = useState('')
  const q = useQuery<Performance>({
    queryKey: ['desk', 'performance', activeBusiness, from, to, mode],
    retry: false,
    queryFn: async () => {
      const res = await businessFetch(reportPath + '?' + new URLSearchParams({ from, to, mode }), {
        cache: 'no-store',
      })
      if (!res.ok) throw Error('Unable to load the report. Check the dates and refresh.')
      return res.json()
    },
  })
  const data = q.data,
    rows = data?.[tab] ?? []
  const answered = data?.replies.filter((r) => r.value !== null) ?? []
  const groups = new Map<string, number>()
  for (const r of rows) groups.set(r.detail, (groups.get(r.detail) ?? 0) + 1)
  const metrics = data && {
    leads: data.leads.length,
    replies: answered.length ? duration(sumRows(answered) / answered.length) : '—',
    decisions:
      data.decisions.filter((r) => r.detail === 'Accepted').length + ' / ' + data.decisions.length,
    sales: amounts(data.sales, sumRows),
    cash: amounts(data.cash, sumRows),
  }
  return (
    <section className="card qt qt-stack" aria-label="Business performance">
      <div className="qt-row">
        <div>
          <h2>Business performance</h2>
          <small>Inclusive UK dates · Separate currency totals</small>
        </div>
        <button onClick={() => void q.refetch()}>
          <RefreshCw />
          Refresh report
        </button>
      </div>
      <div className="qt-buttons">
        <label>
          From
          <input
            type="date"
            value={from}
            onChange={(e) => {
              start(e.target.value)
              choose('')
            }}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            value={to}
            onChange={(e) => {
              end(e.target.value)
              choose('')
            }}
          />
        </label>
        <label>
          Sales and cash
          <select
            value={mode}
            onChange={(e) => {
              switchMode(e.target.value as Mode)
              choose('')
            }}
          >
            <option value="live">Live business</option>
            <option value="sandbox">Stripe sandbox</option>
          </select>
        </label>
      </div>
      {mode === 'sandbox' && (
        <p className="qt-test">
          Test quotes and payments only. Lead sources and first replies still describe the business
          inbox.
        </p>
      )}
      {q.error ? (
        <p role="alert">{q.error.message}</p>
      ) : !data || !metrics ? (
        <p>Loading performance…</p>
      ) : (
        <>
          <div className="qt-metrics">
            {(Object.keys(labels) as Tab[]).map((k) => (
              <button
                key={k}
                aria-pressed={tab === k}
                onClick={() => {
                  select(k)
                  choose('')
                }}
              >
                <small>{labels[k]}</small>
                <strong>{metrics[k]}</strong>
                <small>
                  {k === 'decisions'
                    ? 'Accepted / decided'
                    : k === 'replies'
                      ? answered.length + ' answered'
                      : data[k].length + (data[k].length === 1 ? ' record' : ' records')}
                </small>
              </button>
            ))}
          </div>
          <div className="qt-row">
            <h3>{labels[tab]}</h3>
            {tab === 'cash' && (
              <strong>
                Gross{' '}
                {amounts(
                  rows.filter((r) => (r.value ?? 0) > 0),
                  sumRows,
                )}{' '}
                · Refunded{' '}
                {amounts(
                  rows.filter((r) => (r.value ?? 0) < 0),
                  (r) => -sumRows(r) || 0,
                )}
              </strong>
            )}
          </div>
          <small>
            {mode === 'sandbox' && tab === 'sales'
              ? 'Sandbox quote totals by acceptance date.'
              : basis[tab]}
          </small>
          {tab === 'cash' && !!data.incomplete && (
            <p role="alert">
              {data.incomplete} invoices need a refresh or have undated activity. Check Invoices
              before relying on totals.
            </p>
          )}
          <div className="qt-buttons">
            {[...groups].map(([group, n]) => (
              <button
                key={group}
                aria-pressed={filter === group}
                onClick={() => choose(filter === group ? '' : group)}
              >
                {group} · {n}
              </button>
            ))}
          </div>
          {!rows.length && <p>No matching activity for these dates.</p>}
          <div className="qt-drill">
            {rows
              .filter((r) => !filter || filter === r.detail)
              .map((r, i) => (
                <div className="qt-row" key={i}>
                  <div>
                    <strong>{r.name}</strong>
                    <small>
                      {r.detail} ·{' '}
                      {new Date(r.at).toLocaleString('en-GB', { timeZone: 'Europe/London' })} UK ·{' '}
                      {r.ref}
                    </small>
                  </div>
                  <strong>
                    {r.value === null
                      ? tab === 'replies'
                        ? 'Awaiting reply'
                        : '—'
                      : tab === 'replies'
                        ? duration(r.value)
                        : moneyFor(r.value, r)}
                  </strong>
                </div>
              ))}
          </div>
        </>
      )}
    </section>
  )
}
