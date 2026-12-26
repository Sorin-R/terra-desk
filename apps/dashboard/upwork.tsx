import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { BriefcaseBusiness, ChevronDown, RefreshCw } from 'lucide-react'
import { categories } from '../../packages/contracts/agent.ts'
import {
  upworkPage,
  views,
  type UpworkItem,
  type UpworkView,
} from '../../packages/contracts/upwork.ts'
import { activeBusiness, businessFetch } from './business.ts'
import './upwork.css'

const titles = {
  all: 'All mail',
  qualified: 'Qualified',
  review: 'Needs review',
  other: 'Other mail',
  pending: 'Unchecked',
}
const when = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
})

function Message({ item, enabled }: { item: UpworkItem; enabled: boolean }) {
  const label =
    item.state === 'other' && item.category ? categories[item.category] : titles[item.state]
  return (
    <details className="card uw-row">
      <summary>
        <span className="uw-meta">
          <span className={'uw-state uw-' + item.state}>{label}</span>
          {item.reviewed && <span>Reviewed manually</span>}
          {item.held && <span>Held by inbox filter</span>}
          {item.state === 'qualified' && item.score !== null && <strong>{item.score}/100</strong>}
          <time dateTime={item.received}>{when.format(new Date(item.received))} UK</time>
        </span>
        <strong className="uw-subject">{item.subject || 'No subject'}</strong>
        <span className="uw-reason">
          {item.reason ||
            (enabled ? 'Waiting for qualification.' : 'Email qualification is paused.')}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div className="uw-full">
        {item.product && (
          <p>
            <b>Service</b> {item.product}
          </p>
        )}
        {item.budget && (
          <p>
            <b>Budget</b> {item.budget}
          </p>
        )}
        {item.evidence && (
          <p>
            <b>Evidence</b> “{item.evidence}”
          </p>
        )}
        {item.next && (
          <p>
            <b>Next step</b> {item.next}
          </p>
        )}
        {!!item.skills.length && (
          <p>
            <b>Skills used</b> {item.skills.join(' · ')}
          </p>
        )}
        <h3>From {item.sender}</h3>
        <p className="uw-body">{item.body}</p>
      </div>
    </details>
  )
}

export default function Upwork() {
  const [view, setView] = useState<UpworkView>('all')
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['desk', 'upwork', activeBusiness, view, page],
    queryFn: async ({ signal }) => {
      const res = await businessFetch('/v1/agent/upwork?view=' + view + '&page=' + page, {
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      })
      if (!res.ok) throw Error('Unable to load Upwork')
      return upworkPage.parse(await res.json())
    },
    refetchInterval: (q) =>
      q.state.data?.enabled && q.state.data.counts.pending > 0 ? 15000 : 60000,
    retry: false,
    gcTime: 0,
  })
  const data = query.isError ? undefined : query.data
  return (
    <section className="uw-page" aria-label="Upwork mail">
      <div className="uw-tools">
        <h2>
          <BriefcaseBusiness size={20} />
          Upwork opportunities
        </h2>
        <button
          className="ag-link"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </div>
      <p className="uw-intro">
        Upwork notifications from your primary inbox. Open a message to see the assessment and
        suggested next step. Verify the listing on Upwork before applying.
      </p>
      {query.isError ? (
        <p role="alert">Could not load Upwork mail. Check your connection and refresh.</p>
      ) : !data ? (
        <p role="status">Loading Upwork mail…</p>
      ) : (
        <>
          <div className="uw-views" role="group" aria-label="Filter Upwork mail">
            {views.map((k) => (
              <button
                key={k}
                aria-pressed={view === k}
                onClick={() => {
                  setView(k)
                  setPage(1)
                }}
              >
                {titles[k]} <b>{data.counts[k]}</b>
              </button>
            ))}
          </div>
          {!data.enabled && (
            <p role="status">
              Email qualification is paused. Review your <a href="#skills">Skills settings</a>.
            </p>
          )}
          {data.items.length === 0 ? (
            <div className="card uw-empty">
              <BriefcaseBusiness size={25} />
              <p>{data.counts.all ? 'No messages in this view.' : 'No Upwork messages yet.'}</p>
            </div>
          ) : (
            data.items.map((item) => <Message key={item.id} item={item} enabled={data.enabled} />)
          )}
          {data.pages > 1 && (
            <div className="uw-tools">
              <button
                className="ag-link"
                disabled={data.page <= 1}
                onClick={() => setPage(data.page - 1)}
              >
                Previous
              </button>
              <span>
                Page {data.page} of {data.pages}
              </span>
              <button
                className="ag-link"
                disabled={data.page >= data.pages}
                onClick={() => setPage(data.page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
