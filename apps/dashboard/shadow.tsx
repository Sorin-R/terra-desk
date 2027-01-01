import { SupportDesk } from './support.tsx'
import { SharedPanel } from './shared.tsx'
import type { Thread } from '../../packages/contracts/shared.ts'
import { connectionsPaused, live, preparing, trial } from './business.ts'
import { businessFetch, primaryBusiness, activeBusiness } from './business.ts'
import { AccountFilter, useDirectory } from './accounts.tsx'
import { SalesEditor } from './sales-editor.tsx'
import { AgentCard, AgentFilter, PendingAgent } from './agent.tsx'
import { FilterContext, FilterPanel, PendingMessages, SenderRule } from './inbox-filter.tsx'
import {
  ChannelIcon,
  ChannelMetrics,
  channelLabels,
  MiniMix,
  pendingCount,
} from './inbox-metrics.tsx'
import React, { useState, useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  MailOpen,
  Mail,
  ChevronDown,
  CheckCircle2,
  Star,
  Archive,
  ArchiveRestore,
  MailCheck,
  Inbox,
  ChevronRight,
  PenLine,
  RefreshCw,
} from 'lucide-react'
import {
  mailbox,
  inboxPageSize,
  inboxViews,
  socialNames,
  socialRecipient,
  type InboxView,
  type InboxSource,
  type ShadowSummary,
  type ShadowDetail,
  type ReplyPreview,
  type ReplyState,
  type SentCopyState,
} from '../../packages/contracts/shadow.ts'
import { date } from './activity.ts'
import { categories, isSale } from '../../packages/contracts/agent.ts'
import { MessageHeading } from './message-card.tsx'
import './shadow.css'
import './inbox.css'
type TestCheck = {
  id: string
  messageId: string
  message: { from: string; to: string; subject: string; text: string }
  digest: string
  state: string
  finished: string | null
  smtpCode: number | null
  sentCopy: SentCopyState | null
}
function SentStatus({ state }: { state: SentCopyState | null }) {
  if (!state) return null
  return (
    <small className={state === 'saved' ? 'success' : 'caution'}>
      {
        {
          pending: 'Saving a copy to Sent…',
          saved: 'Saved to Sent',
          retry: 'Checking Sent again automatically. Your email was already accepted.',
          attention:
            'Could not confirm the Sent copy. Check the sending mailbox using the Message-ID. Do not resend.',
        }[state]
      }
    </small>
  )
}
function useDeliveryCheck() {
  return useQuery({
    queryKey: ['desk', 'delivery-check'],
    enabled: primaryBusiness && !connectionsPaused,
    queryFn: async (): Promise<TestCheck | null> => {
      const response = await businessFetch('/v1/delivery-check', {
        cache: 'no-store',
      })
      if (!response.ok) throw Error('Delivery check unavailable')
      return response.json()
    },
    gcTime: 0,
    refetchInterval: (q) =>
      ['approved', 'sending'].includes(q.state.data?.state ?? '') ||
      q.state.data?.sentCopy === 'pending'
        ? 3000
        : 15000,
  })
}
function DeliveryCheck() {
  const [confirmed, check] = useState(false)
  const { data, refetch, error } = useDeliveryCheck()
  const approve = useMutation({
    mutationFn: async () => {
      if (!data || !confirmed) return
      const response = await businessFetch('/v1/delivery-check/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Desk': '1',
          'Idempotency-Key': data.id,
        },
        body: JSON.stringify({
          id: data.id,
          digest: data.digest,
          recipient: data.message.to,
          confirm: true,
        }),
      })
      if (!response.ok) throw Error((await response.json()).error)
      await refetch()
    },
  })
  if (!data) return error ? <p role="alert">{error.message}</p> : null
  const { message, state } = data
  return (
    <section className="card pilot-panel shadow">
      <div className="between">
        <h3>Outgoing test email</h3>
        <span className="badge">{state === 'accepted' ? 'Accepted by Hostinger' : state}</span>
      </div>
      <small>
        From {message.from} · To {message.to}
      </small>
      {state === 'ready' ? (
        <>
          <strong>{message.subject}</strong>
          <p>{message.text}</p>
          <label>
            <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked)} />{' '}
            I approve this one external test to {message.to}
          </label>
          <div className="review-actions">
            <button
              className="primary"
              disabled={!confirmed || approve.isPending}
              onClick={() => approve.mutate()}
            >
              Approve one test email
            </button>
          </div>
          {approve.error && <p role="alert">{approve.error.message}</p>}
        </>
      ) : (
        <details>
          <summary>{message.subject}</summary>
          <p>{message.text}</p>
          <small>Message-ID {data.messageId}</small>
        </details>
      )}
      {state === 'accepted' && data.finished && (
        <small>
          SMTP {data.smtpCode} · {date(data.finished)} UK time
        </small>
      )}
      {state === 'accepted' && <SentStatus state={data.sentCopy} />}
      {state === 'approved' && (
        <small>Awaiting the one-time sender. Approval expires after five minutes.</small>
      )}
      {['unknown', 'sending', 'rejected'].includes(state) && (
        <small>Do not resend. Check the Message-ID with Hostinger.</small>
      )}
    </section>
  )
}

async function get<T>(path: string): Promise<T> {
  const response = await businessFetch('/v1/shadow' + path, {
    cache: 'no-store',
  })
  if (!response.ok) throw Error('Unable to refresh Hostinger status.')
  return response.json()
}
const problems: Record<string, string> = {
  folder_changed: 'Folder identity changed. Verify the mailbox and cursor before continuing.',
  read_only_required: 'The server did not grant read-only access.',
  configuration_required: 'The private reader settings are unavailable.',
  authentication_required: 'Mailbox sign-in needs attention.',
  connection_error: 'The mailbox connection failed. The reader will retry.',
}
const viewLabels = {
  active: 'Inbox',
  unread: 'Unread',
  priority: 'Priority',
  awaiting: 'Awaiting reply',
  drafts: 'Drafts',
  responded: 'Responded',
  archived: 'Archived',
}
function useShadowSummary(
  page = 1,
  channel: InboxSource = 'all',
  view: InboxView = 'active',
  category = 'all',
  scope = 'all',
) {
  const params = new URLSearchParams()
  if (scope !== 'all') params.set('scope', scope)
  if (category !== 'all') params.set('category', category)
  if (page > 1) params.set('page', String(page))
  if (channel !== 'all') params.set('channel', channel)
  if (view !== 'active') params.set('view', view)
  return useQuery({
    queryKey: ['desk', 'shadow', page, channel, view, category, scope],
    queryFn: () => get<ShadowSummary | null>(params.size ? '?' + params : ''),
    refetchInterval: 10000,
    gcTime: 0,
  })
}
export function HostingerOverview({ onOpen }: { onOpen: () => void }) {
  const reader = useShadowSummary()
  const delivery = useDeliveryCheck()
  const test = delivery.data
  const count = reader.data?.total
  const newest = reader.data?.entries[0]
  const status = preparing
    ? 'Paused'
    : trial
      ? 'Sample inbox'
      : !primaryBusiness
        ? 'This business'
        : reader.isPending
          ? 'Checking mailbox…'
          : reader.error || !reader.data?.online
            ? 'Check reader'
            : 'Online · Read-only'
  return (
    <section className="card mail-activity" aria-label="Hostinger activity">
      <div>
        <h3>
          <Inbox /> Unified Inbox <small>{status}</small>
        </h3>
        <small>
          Inbox
          {count !== undefined &&
            ' · ' +
              count +
              (count === 0 ? ' messages' : count === 1 ? ' conversation' : ' conversations')}
          {!!reader.data?.counts?.unread && (
            <b className="unread-count"> · {reader.data.counts.unread} unread</b>
          )}
        </small>
      </div>
      {newest ? (
        <div>
          <h3 data-source={newest.channel} className={newest.unread ? 'newest-unread' : ''}>
            <ChannelIcon channel={newest.channel} />
            {newest.unread && <span className="sr">Unread </span>}
            {newest.subject}
          </h3>
          <small>
            {newest.sender} · {date(newest.received, 'short')}
          </small>
        </div>
      ) : test ? (
        <div>
          <h3>
            {test.state === 'accepted' && <MailCheck />} {test.message.subject}
          </h3>
          <small>
            To {test.message.to} ·{' '}
            {test.state === 'accepted' ? <strong>Accepted by Hostinger</strong> : test.state}
            {test.finished && ' · ' + date(test.finished, 'short')}
          </small>
        </div>
      ) : (
        <small>
          {delivery.error?.message ??
            (count === 0
              ? 'New Inbox messages appear here automatically.'
              : primaryBusiness
                ? mailbox
                : '')}
        </small>
      )}
      <button onClick={onOpen}>
        Open unified inbox <ChevronRight />
      </button>
      {reader.data?.receivedByChannel && <MiniMix metrics={reader.data.receivedByChannel} />}
    </section>
  )
}
function SocialStatus({
  channel,
  meta,
}: {
  channel: keyof typeof socialNames
  meta: ShadowSummary['meta']
}) {
  const state = meta?.find((item) => item.channel === channel)
  const label = !state?.online
    ? 'Receiver offline'
    : state.issue === 'token_expired'
      ? 'Receiving only · Replace expired token in Settings'
      : state.issue === 'configuration'
        ? 'Check configuration'
        : state.issue
          ? 'Check permissions'
          : !state.configured
            ? 'Setup required'
            : state.received
              ? 'Last received ' + date(state.received)
              : state.verified
                ? 'Webhook verified · Waiting for a message'
                : 'Waiting for webhook verification'
  return (
    <div className="social-status">
      <strong>
        {socialNames[channel]} · {label}
      </strong>
      <small>
        {!state?.configured
          ? 'Connect your ' +
            {
              messenger: 'Facebook Page',
              instagram: 'Instagram professional account',
              whatsapp: 'WhatsApp Business number',
            }[channel] +
            ' in Settings.'
          : channel === 'whatsapp'
            ? 'Text replies only. Preview and approve within 24 hours of the latest customer message.'
            : 'Incoming direct messages only. Preview and approve replies within 24 hours.'}{' '}
        {!state?.configured && <a href="#settings">Open connections</a>}
      </small>
    </div>
  )
}
const SocialInbox = React.lazy(() => import('./social.tsx'))
const Upwork = React.lazy(() => import('./upwork.tsx'))

export function Hostinger({ report, samples }: { report: () => void; samples: () => void }) {
  const [social, showSocial] = useState(
    location.hash === '#social/' + activeBusiness ? 'leads' : '',
  )
  React.useEffect(() => {
    const open = () => {
      showSocial('leads')
    }
    if (location.hash === '#social/' + activeBusiness) open()
    window.addEventListener('desk-social', open)
    return () => window.removeEventListener('desk-social', open)
  }, [])
  const [support, showSupport] = useState<'Tickets' | 'Telegram' | null>(null)
  const socialButton = (
    <>
      <button onClick={() => showSupport('Tickets')}>Support tickets</button>
      <button onClick={() => showSupport('Telegram')}>Telegram</button>
      <button onClick={() => showSocial('all')}>Social Inbox</button>
    </>
  )
  const [team, showTeam] = useState(false),
    [handoff, showHandoff] = useState<Thread | null>(null)
  const [current, select] = useState<ShadowSummary['entries'][number] | null>(null)
  const [page, setPage] = useState(1)
  const [channel, setChannel] = useState<InboxSource>('all')
  const directory = useDirectory()
  const [scope, filter] = useState('all')
  const [upwork, showUpwork] = useState(false)
  const canSeeUpwork = primaryBusiness && ['all', 'main', 'email'].includes(scope)
  const [category, setCategory] = useState('lead')
  const qualified = channel === 'all' && category === 'lead'
  const [view, setView] = useState<InboxView>('active')
  const [filterView, setFilterView] = useState('')
  const resume = useRef<{ id: string; scroll: number } | null>(null)
  function openMessage(entry: ShadowSummary['entries'][number]) {
    resume.current = { id: entry.id, scroll: window.scrollY }
    select(entry)
  }
  React.useLayoutEffect(() => {
    if (current) {
      window.scrollTo({ top: 0 })
      document
        .querySelector<HTMLButtonElement>('.mail-detail .review-actions button')
        ?.focus({ preventScroll: true })
    } else if (resume.current) {
      const { id, scroll } = resume.current
      resume.current = null
      const trigger =
        document.getElementById('inbox-' + id) ??
        document.querySelector<HTMLButtonElement>('.inbox-views [aria-pressed=true]')
      window.scrollTo({ top: scroll })
      trigger?.focus({ preventScroll: true })
    }
  }, [current])
  const [composing, compose] = useState(false)
  const client = useQueryClient()
  const { data, error, isPending, isFetching, refetch } = useShadowSummary(
    page,
    channel,
    view,
    category,
    scope,
  )
  function refresh() {
    void refetch()
    void client.invalidateQueries({
      queryKey: ['inbox-filter'],
      type: 'active',
    })
  }
  if (support)
    return (
      <SupportDesk business={activeBusiness} initial={support} back={() => showSupport(null)} />
    )
  if (social)
    return (
      <React.Suspense fallback={<p>Loading conversations…</p>}>
        <SocialInbox
          key={social}
          leads={social === 'leads'}
          back={() => {
            if (location.hash === '#social/' + activeBusiness)
              history.replaceState(null, '', '#hostinger')
            showSocial('')
          }}
        />
      </React.Suspense>
    )
  if (team)
    return handoff ? (
      <ShadowCase
        key={handoff.id}
        entry={handoff}
        supplied={handoff.draft}
        backLabel="Back to team inbox"
        back={() => showHandoff(null)}
      />
    ) : (
      <SharedPanel business={activeBusiness} back={() => showTeam(false)} review={showHandoff} />
    )
  if (isPending || !data)
    return (
      <section className="card">
        {!isPending && socialButton}
        <p>
          {error?.message ?? (isPending ? 'Checking mailbox…' : 'The Hostinger reader is off.')}
        </p>
      </section>
    )
  const mailboxes = directory.data?.accounts?.filter(
    (a) =>
      a.active &&
      a.channel === 'email' &&
      (scope === 'all' || scope === a.business || scope === a.id),
  )
  if (!primaryBusiness && directory.data?.accounts.length === 0)
    return (
      <section className="card empty-business">
        <Inbox size={30} />
        <h1>Unified Inbox</h1>
        {socialButton}
        <p>
          No accounts connected to{' '}
          {directory.data.businesses.find((b) => b.id === activeBusiness)?.name}.
        </p>
        {!connectionsPaused && <a href="#settings">Add an account in Settings</a>}
      </section>
    )
  if (composing)
    return (
      <Composer
        initial={
          primaryBusiness && (scope === 'all' || scope === 'main')
            ? 'email'
            : (mailboxes?.[0]?.id ?? '')
        }
        onClose={() => compose(false)}
      />
    )
  const pages = Math.max(1, Math.ceil(data.total / inboxPageSize))
  const pending = pendingCount(data, channel)
  const showQueue =
    pending > 0 && !data.entries.length && category === 'all' && view === 'active' && page === 1
  return (
    <>
      <div className="inbox-title">
        <div>
          <h1>Unified Inbox</h1>
          {primaryBusiness && !connectionsPaused && (
            <details className="inbox-health">
              <summary>
                <span className={error || !data.online ? 'is-stale' : ''} />
                {mailbox}
                <ChevronDown />
              </summary>
              <div>
                <strong>{error || !data.online ? 'Check reader' : 'Online · Read-only'}</strong>
                <p>Hostinger checks every 30 seconds. Sending requires approval.</p>
                <small>
                  {data.last_ok
                    ? 'Last successful check ' + date(data.last_ok)
                    : 'Waiting for first check'}{' '}
                  · Enquiries reviewed {data.reviewed}/{data.eligible} · Missed deadlines{' '}
                  {data.missed}
                </small>
                {!live && <button onClick={samples}>Sample enquiries</button>}
              </div>
            </details>
          )}
        </div>
        {!current && socialButton}
        {!current && <button onClick={() => showTeam(true)}>Team inbox</button>}
        {!connectionsPaused && !current && !upwork && (primaryBusiness || !!mailboxes?.length) && (
          <button className="primary" onClick={() => compose(true)}>
            <PenLine />
            New email
          </button>
        )}
      </div>
      {(error || (primaryBusiness && !connectionsPaused && !data.online)) && (
        <p role="alert">
          {error?.message ??
            problems[data.status] ??
            'Mailbox checks are stale. Check the local reader.'}
        </p>
      )}
      {current ? (
        <section className="uw-page">
          <MessageRow
            entry={data.entries.find((e) => e.id === current.id) ?? current}
            open={() => select(null)}
          >
            <ShadowCase key={current.id} entry={current} back={() => select(null)} />
          </MessageRow>
        </section>
      ) : (
        <>
          <AccountFilter
            value={scope}
            change={(v) => {
              filter(v)
              showUpwork(false)
              setPage(1)
              setFilterView('')
            }}
          />
          <ChannelMetrics
            summary={data}
            showUpwork={canSeeUpwork}
            channel={upwork ? 'upwork' : qualified ? 'qualified' : channel}
            report={report}
            choose={(c) => {
              setFilterView('')
              showUpwork(c === 'upwork')
              if (c === 'upwork') return
              setChannel(c === 'qualified' ? 'all' : c)
              if (upwork || c === 'qualified' || qualified || c === 'all' || c === 'chat') {
                setCategory(c === 'qualified' ? 'lead' : 'all')
                setView('active')
              }
              setPage(1)
            }}
          />
          {upwork && canSeeUpwork ? (
            <Upwork />
          ) : (
            <section className="uw-page unified">
              <div className="uw-tools">
                <h2 data-source={qualified ? 'qualified' : channel}>
                  <ChannelIcon channel={qualified ? 'qualified' : channel} />
                  {qualified ? 'Qualified messages' : channelLabels[channel]}
                </h2>
                <button className="ag-link" disabled={isFetching} onClick={refresh}>
                  <RefreshCw size={15} /> Refresh
                </button>
              </div>
              {primaryBusiness &&
                !connectionsPaused &&
                (channel === 'messenger' || channel === 'instagram' || channel === 'whatsapp') && (
                  <SocialStatus channel={channel} meta={data.meta} />
                )}
              {channel !== 'chat' &&
                !qualified &&
                (channel !== 'all' || pending > 0 || filterView) && (
                  <FilterPanel
                    key={channel}
                    channel={channel}
                    pending={data.pendingByChannel}
                    scope={scope}
                    count={pending}
                    view={filterView}
                    setView={setFilterView}
                  />
                )}
              {!filterView && (
                <>
                  <div className="uw-views inbox-views" role="group" aria-label="Message status">
                    {inboxViews.map((v) => (
                      <button
                        key={v}
                        aria-label={viewLabels[v]}
                        data-view={v}
                        aria-description={String(data.counts?.[v] ?? 0)}
                        aria-pressed={view === v}
                        onClick={() => {
                          setView(v)
                          setPage(1)
                        }}
                      >
                        {viewLabels[v]} <b>{data.counts?.[v] ?? 0}</b>
                      </button>
                    ))}
                  </div>
                  <AgentFilter
                    value={category}
                    onChange={(value) => {
                      setPage(1)
                      setCategory(value)
                    }}
                  />
                  <div className="ledger inbox" aria-label="Incoming messages">
                    {qualified && view === 'active' && !!data.socialQualified && (
                      <button className="card" onClick={() => showSocial('leads')}>
                        Qualified social opportunities · {data.socialQualified} ↗
                      </button>
                    )}
                    {!data.entries.length &&
                      !showQueue &&
                      !(qualified && view === 'active' && data.socialQualified) && (
                        <p className="card uw-empty">
                          {page > 1
                            ? 'No more messages on this page.'
                            : qualified && view === 'active'
                              ? 'No qualified leads yet. New messages and your corrections appear here when marked Qualified lead. Choose All messages to see the rest.'
                              : category !== 'all'
                                ? 'No messages match this category and view.'
                                : channel in socialNames
                                  ? 'No matching conversations.'
                                  : view === 'active' && channel === 'all'
                                    ? 'Waiting for new mail. Incoming messages appear here automatically.'
                                    : 'No messages match these filters.'}
                        </p>
                      )}
                    {data.entries.map((e) => (
                      <MessageRow key={e.id} entry={e} open={() => openMessage(e)} />
                    ))}
                  </div>
                  {channel !== 'chat' && showQueue && (
                    <PendingMessages
                      scope={scope}
                      channel={channel}
                      pending={data.pendingByChannel}
                    />
                  )}
                </>
              )}
            </section>
          )}
          {!upwork && !filterView && (pages > 1 || page > 1) && (
            <div className="review-actions">
              <button disabled={page === 1} onClick={() => setPage(Math.min(pages, page - 1))}>
                Newer
              </button>
              <small>
                Page {page} of {pages}
              </small>
              <button disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Older
              </button>
            </div>
          )}
          {!upwork && !filterView && !qualified && (
            <>
              <RecentEmails scope={scope} />
              {primaryBusiness &&
                !connectionsPaused &&
                (scope === 'all' || scope === 'main' || scope === 'email') && <DeliveryCheck />}
            </>
          )}
        </>
      )}
    </>
  )
}
function MessageRow({
  entry: e,
  open,
  children,
}: {
  entry: ShadowSummary['entries'][number]
  open: () => void
  children?: React.ReactNode
}) {
  const status = e.delivery
    ? e.delivery === 'accepted'
      ? 'Reply accepted'
      : 'Reply · ' + e.delivery
    : e.responded
      ? 'Replied manually'
      : e.draft
        ? e.reviewed
          ? 'Draft reviewed'
          : 'Draft ready'
        : e.reviewed
          ? 'Reviewed'
          : 'Manual review'
  const detail = e.responded
    ? 'Recorded ' + date(e.responded, 'short')
    : e.eligible
      ? 'Due ' + date(e.due, 'short')
      : e.channel in socialNames
        ? 'Check in ' + channelLabels[e.channel]
        : 'Check in Hostinger'
  const source = e.upwork ? 'upwork' : e.channel
  const label = source === 'quote' ? 'Quote Form' : channelLabels[source]
  const category = e.classification
  const tone = !category
    ? 'pending'
    : isSale(category)
      ? 'qualified'
      : category === 'review' || category === 'spam'
        ? 'review'
        : 'other'
  return (
    <article className="card uw-row" data-source={source}>
      <button
        className="message-trigger"
        id={'inbox-' + e.id}
        data-unread={!!e.unread && !children}
        aria-expanded={!!children}
        onClick={open}
      >
        <MessageHeading
          tone={tone}
          label={category ? (e.sorted ? 'Filed · ' : '') + categories[category] : label}
          received={e.received}
          meta={
            <>
              {category && (
                <span className="row-origin">
                  <ChannelIcon channel={source} />
                  {label}
                </span>
              )}
              <span className={e.responded ? 'answered' : e.draft ? 'drafting' : 'checking'}>
                {e.responded && <CheckCircle2 size={14} />}
                {status}
              </span>
            </>
          }
          subject={
            <>
              {e.unread && !children && (
                <span className="unread-dot">
                  <span className="sr">Unread </span>
                </span>
              )}
              {e.priority && (
                <Star aria-label="Priority" size={15} color="#ffd57a" fill="#ffd57a" />
              )}
              {e.subject || 'No subject'}
            </>
          }
          reason={children ? null : e.reason}
        >
          <span className="message-byline">
            <span>
              {e.legacy && 'Terra Pilot · '}
              {e.sender}
              {e.accountLabel && ' · ' + e.accountLabel} · {e.id.slice(0, 8)}
            </span>
            <span className={e.missed ? 'late' : ''}>
              {e.missed && 'Missed deadline · '}
              {detail}
            </span>
          </span>
        </MessageHeading>
      </button>
      {children}
    </article>
  )
}
async function changeLabel(
  id: string,
  change: { priority: boolean } | { archived: boolean } | { read: boolean },
) {
  const r = await businessFetch('/v1/shadow/' + id + '/labels', {
    method: 'POST',
    headers: { 'X-Desk': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(change),
  })
  if (!r.ok) throw Error('Unable to update this message. Try again.')
}
export function ShadowCase({
  entry,
  back,
  backLabel = 'Back to Inbox',
  supplied = '',
  sales,
}: {
  entry: Pick<ShadowSummary['entries'][number], 'id' | 'channel' | 'received' | 'eligible'> & {
    due?: string
  }
  supplied?: string
  backLabel?: string
  sales?: 'assistant' | 'enquiry'
  back: () => void
}) {
  const { data, error } = useQuery({
    queryKey: ['desk', 'shadow', entry.id],
    queryFn: () => get<ShadowDetail>('/' + entry.id),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: (q) =>
      ['approved', 'sending'].includes(q.state.data?.reply?.state ?? '') ||
      q.state.data?.reply?.sentCopy === 'pending'
        ? 2500
        : q.state.data?.reply?.sentCopy === 'retry'
          ? 10000
          : false,
  })
  const client = useQueryClient()
  const seen = useRef(false)
  const {
    mutate,
    isPending: updating,
    error: readError,
  } = useMutation({
    mutationFn: (read: boolean) => changeLabel(entry.id, { read }),
    onSuccess: (_, read) => {
      client.setQueryData<ShadowDetail>(
        ['desk', 'shadow', entry.id],
        (prev) => prev && { ...prev, unread: !read },
      )
      return client.invalidateQueries({
        queryKey: ['desk', 'shadow'],
        predicate: (q) => q.queryKey[2] !== entry.id,
      })
    },
  })
  useEffect(() => {
    if (!data || seen.current) return
    seen.current = true
    if (!preparing && data.unread) mutate(true)
  }, [data, mutate])
  return (
    <article className="card shadow mail-detail" data-source={entry.channel}>
      <div className="review-actions">
        <button onClick={back}>{backLabel}</button>
        <span className="row-origin">
          <ChannelIcon channel={entry.channel} />
          {channelLabels[entry.channel]} {data?.accountLabel && ' · ' + data.accountLabel}
        </span>
        {data && !preparing && (
          <button onClick={() => mutate(data.unread)} disabled={updating}>
            {data.unread ? <MailOpen /> : <Mail />}
            {data.unread ? 'Mark as read' : 'Mark as unread'}
          </button>
        )}
        <small>
          Received {date(entry.received)}
          {entry.eligible && entry.due && ' · Due ' + date(entry.due)}
        </small>
      </div>
      {readError && <p role="alert">{readError.message}</p>}
      {data ? (
        <ShadowEditor
          key={data.reviews.length}
          id={entry.id}
          data={data}
          supplied={supplied}
          assistantFirst={sales === 'assistant'}
          returnToSales={sales ? back : undefined}
        />
      ) : (
        <p>{error?.message ?? 'Opening enquiry…'}</p>
      )}
    </article>
  )
}
function ShadowEditor({
  supplied,
  data,
  id,
  assistantFirst,
  returnToSales,
}: {
  supplied: string
  data: ShadowDetail
  id: string
  assistantFirst: boolean
  returnToSales: (() => void) | undefined
}) {
  const client = useQueryClient()
  const labels = useMutation({
    mutationFn: (change: { priority: boolean } | { archived: boolean }) => changeLabel(id, change),
    onSuccess: async (_, change) => {
      // A summary refresh may remove an archived row. Keep the open message in
      // sync with the acknowledged label even if an earlier detail GET is slow.
      const key = ['desk', 'shadow', id]
      await client.cancelQueries({ queryKey: key, exact: true })
      client.setQueryData<ShadowDetail>(key, (old) => old && { ...old, ...change })
      await client.invalidateQueries({
        queryKey: ['desk', 'shadow'],
        predicate: (q) => q.queryKey[2] !== id,
      })
    },
  })
  const social = data.social && socialNames[data.social.channel]
  const latest = data.reviews[0]?.body ?? data.draft
  const [body, edit] = useState(supplied || latest),
    [note, setNote] = useState(''),
    [manual, confirm] = useState(false)
  const changed = body.trim() !== latest,
    submitted = data.reply && data.reply.state !== 'ready',
    closed = !!submitted || data.reviews.some((r) => r.action === 'manual')
  const action = changed ? 'corrected' : manual ? 'manual' : 'checked'
  const save = useMutation({
    mutationFn: async () => {
      const r = await businessFetch('/v1/shadow/' + id + '/review', {
        method: 'POST',
        headers: {
          'X-Desk': '1',
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          body,
          note,
          action,
          version: data.reviews.length,
        }),
      })
      if (!r.ok) throw Error((await r.json()).error)
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['desk', 'shadow'] }),
  })
  const { busy, previewPanel, previewButton } = useSend(
    '/v1/shadow/' + id + (social ? '/social' : ''),
    { body, version: data.reviews.length },
    save.isPending || data.archived || !body.trim(),
    undefined,
    social,
  )
  const assistant = (
    <SalesEditor
      assistantFirst={assistantFirst}
      returnToSales={returnToSales}
      id={id}
      canUse={
        !closed && !busy && !save.isPending && !data.archived && !!data.reply && !data.socialHold
      }
      insert={(text) => {
        edit(text)
        confirm(false)
        document.querySelector<HTMLTextAreaElement>('.mail-detail section.review textarea')?.focus()
      }}
    />
  )
  return (
    <>
      {assistantFirst && !previewPanel && (
        <div className="ag ag-card sales-first">
          <strong>
            {social
              ? social + ' · ' + socialRecipient(data.social!)
              : data.customer?.name || data.source.name || data.source.email}
          </strong>
          {assistant}
        </div>
      )}
      <div className="review-actions message-tools">
        <button
          disabled={preparing || labels.isPending || busy || !!previewPanel}
          aria-pressed={data.priority}
          onClick={() => labels.mutate({ priority: !data.priority })}
        >
          <Star size={16} fill={data.priority ? 'currentColor' : 'none'} />
          {data.priority ? 'Remove priority' : 'Mark priority'}
        </button>
        <button
          disabled={preparing || labels.isPending || busy || !!previewPanel}
          onClick={() => labels.mutate({ archived: !data.archived })}
        >
          {data.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
          {data.archived ? 'Restore to Inbox' : 'Archive'}
        </button>
        <small>
          {data.archived
            ? 'Archived locally. Restore to reply.'
            : 'Labels only affect this dashboard.'}
        </small>
      </div>
      {labels.error && <p role="alert">{labels.error.message}</p>}
      <h2>{social ? social + ' conversation' : data.source.subject}</h2>
      {data.social && (
        <div className="social-status">
          <strong>
            {social} user · {socialRecipient(data.social)}
          </strong>
          <small>
            Reply window ends {date(new Date(data.social.sentAt + 86400000).toISOString())} UK time
          </small>

          {data.socialHold && <p role="status">{data.socialHold}</p>}
        </div>
      )}
      {!previewPanel &&
        (data.social || (data.quoteForm ? data.customer?.email : data.source.email)) && (
          <FilterContext.Provider
            key={id}
            value={data.social?.channel ?? (data.quoteForm ? 'quote' : 'email')}
          >
            <SenderRule id={id} />
          </FilterContext.Provider>
        )}
      {!!data.history?.length && (
        <details className="chat-history" open>
          <summary>Earlier messages ({data.history.length})</summary>
          {data.history.map((h, i) => (
            <div key={i}>
              <small>{date(h.received)}</small>
              <div className="body">{h.body}</div>
              {h.id && <PendingAgent id={h.id} />}
              {h.reply && <div className="body prior">You · {h.reply}</div>}
            </div>
          ))}
        </details>
      )}
      {data.customer && (
        <dl className="quote-facts">
          {Object.entries({
            Customer: data.customer.name,
            Email: data.customer.email,
            Company: data.customer.company,
            Service: data.customer.service,
            Budget: data.customer.budget,
            Timeline: data.customer.timeline,
          }).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v || 'Not specified'}</dd>
            </div>
          ))}
        </dl>
      )}
      <strong>
        {data.quoteForm && 'Notification from '}
        {social ? 'Latest message' : data.source.name + ' · ' + data.source.email}
      </strong>
      <div className="body">{data.source.details}</div>
      {data.formFile && (
        <button
          className="secondary"
          onClick={async () => {
            const res = await businessFetch('/v1/agent/forms/file/' + id)
            if (!res.ok) return alert('Unable to download. Check the signed-in business.')
            const a = document.createElement('a')
            a.href = URL.createObjectURL(await res.blob())
            a.download =
              res.headers.get('content-disposition')?.match(/attachment\.(pdf|png|jpg)/)?.[0] ??
              'attachment'
            a.click()
            setTimeout(() => URL.revokeObjectURL(a.href), 30000)
          }}
        >
          Download unverified attachment
        </button>
      )}
      {!previewPanel && <AgentCard id={id}>{!assistantFirst && assistant}</AgentCard>}
      {data.source.flags.map((f) => (
        <p key={f}>{f}</p>
      ))}
      <section className="review">
        <h3>Local assessment · {data.route}</h3>
        <p>{data.brief}</p>
        {previewPanel && !submitted ? (
          previewPanel
        ) : (
          <>
            <label>
              Local draft
              <textarea
                rows={9}
                maxLength={social ? 1000 : 5000}
                disabled={closed || save.isPending || busy}
                value={body}
                onChange={(e) => {
                  edit(e.target.value)
                  confirm(false)
                }}
              />
            </label>
            {submitted && data.reply ? (
              <div role="status">
                <strong>
                  {
                    {
                      accepted:
                        'Reply accepted by ' +
                        (social ||
                          (data.account === 'email' ? 'Hostinger' : data.accountLabel) ||
                          'Hostinger'),
                      approved: 'Reply queued for sending',
                      sending: 'Sending reply…',
                      unknown:
                        'Delivery uncertain. Check ' +
                        (social ||
                          (data.account === 'email' ? 'Hostinger' : data.accountLabel) ||
                          'Hostinger') +
                        ' before any further action.',
                      rejected:
                        (social ||
                          (data.account === 'email' ? 'Hostinger' : data.accountLabel) ||
                          'Hostinger') + ' rejected the reply. No retry.',
                      expired: 'Approval expired before sending.',
                      ready: '',
                    }[data.reply.state]
                  }
                </strong>
                {data.reply.rejectionCode && <p>Meta error {data.reply.rejectionCode}</p>}
                {data.reply.finished && <p>{date(data.reply.finished)} UK time</p>}
                {!social && data.reply.state === 'accepted' && (
                  <div>
                    <SentStatus state={data.reply.sentCopy} />
                  </div>
                )}
                {!social && <small>Message-ID {data.reply.messageId}</small>}
              </div>
            ) : closed ? (
              <strong className="success">Manual reply recorded</strong>
            ) : (
              <>
                {data.reply && !manual && !data.archived && (
                  <div className="reply-preview">
                    <h3>
                      {social
                        ? 'Reply on ' + social
                        : data.customer
                          ? 'Email the customer'
                          : 'Reply to sender'}
                    </h3>
                    <p>
                      To{' '}
                      {data.social
                        ? socialRecipient(data.social)
                        : (data.customer?.email ?? data.source.email)}{' '}
                      · Review the exact message before sending. Your review note stays private.
                    </p>
                    {previewButton}
                  </div>
                )}
                <label>
                  Review note
                  <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
                </label>
                <label className="verify">
                  <input
                    type="checkbox"
                    disabled={changed || busy}
                    checked={manual}
                    onChange={(e) => confirm(e.target.checked)}
                  />
                  I have already replied in{' '}
                  {social ||
                    (data.account === 'email' ? 'Hostinger' : data.accountLabel) ||
                    'Hostinger'}
                </label>
                <div className="review-actions">
                  <button
                    className="primary"
                    disabled={
                      busy || save.isPending || note.trim().length < 3 || (changed && !body.trim())
                    }
                    onClick={() => save.mutate()}
                  >
                    {changed ? 'Save correction' : manual ? 'Record manual reply' : 'Save review'}
                  </button>
                  <small>Stored locally only</small>
                </div>
                {save.error && <p role="alert">{save.error.message}</p>}
              </>
            )}
          </>
        )}
        {data.reviews.map((r, i) => (
          <details key={i}>
            <summary>
              {date(r.recorded)} · {r.action}
            </summary>
            <p>{r.note}</p>
            <div className="body">{r.body}</div>
          </details>
        ))}
      </section>
    </>
  )
}
function useSend(
  path: string,
  draft: { body: string; version: number } | { body: string; subject: string; to: string },
  disabled: boolean,
  onSent?: () => void,
  social?: string,
  account = 'email',
) {
  const title = onSent ? 'Preview email' : 'Preview reply'
  const client = useQueryClient()
  const [preview, setPreview] = useState<ReplyPreview | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [locked, setLocked] = useState(false)
  const request = useMutation({
    retry: false,
    mutationFn: async (operation: 'preview' | 'send') => {
      const headers = { 'X-Desk': '1', 'Content-Type': 'application/json' }
      if (operation === 'send' && (!preview || !confirmed))
        throw Error('Confirm the preview first.')
      const version = 'version' in draft ? draft.version : 0
      const result = await businessFetch(
        path +
          '/' +
          operation +
          (account === 'email' ? '' : '?account=' + encodeURIComponent(account)),
        {
          method: 'POST',
          headers,
          body: JSON.stringify(
            operation === 'preview' ? draft : { ...preview, version, confirm: true },
          ),
        },
      )
      if (!result.ok) throw Error((await result.json()).error)
      if (operation === 'preview') {
        setConfirmed(false)
        setPreview(await result.json())
      } else {
        setLocked(true)
        await client.invalidateQueries({ queryKey: ['desk', 'shadow'] })
        onSent?.()
      }
    },
    onError: (_error, op) => {
      if (op === 'send') void client.invalidateQueries({ queryKey: ['desk', 'shadow'] })
    },
  })
  const busy = locked || request.isPending

  const previewPanel = preview ? (
    <div className="reply-preview">
      <h3>{title}</h3>
      <div>From {preview.from}</div>
      <div>
        To <strong>{preview.to}</strong>
      </div>
      {!social && (
        <div>
          Subject <strong>{preview.subject}</strong>
        </div>
      )}
      <div className="body prior">{preview.body}</div>
      <label className="verify">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        I approve this one {social ? 'message' : 'email'} to {preview.to}.
      </label>
      <div className="review-actions">
        <button
          disabled={busy}
          onClick={() => {
            setPreview(null)
            setConfirmed(false)
            request.reset()
          }}
        >
          Back to edit
        </button>
        <button
          className="primary"
          disabled={!confirmed || busy || request.isError}
          onClick={() => request.mutate('send')}
        >
          {busy ? 'Submitting…' : 'Send'}
        </button>
      </div>
      {request.error && (
        <p role="alert">{request.error.message} Check the delivery status before trying again.</p>
      )}
    </div>
  ) : null
  const previewButton = (
    <>
      <div className="review-actions">
        <button
          className="primary"
          disabled={busy || disabled}
          onClick={() => request.mutate('preview')}
        >
          {title}
        </button>
      </div>
      {request.error && <p role="alert">{request.error.message}</p>}
    </>
  )
  return { busy, previewPanel, previewButton }
}

function Composer({ onClose, initial }: { initial: string; onClose: () => void }) {
  const [account, choose] = useState(initial)
  const { data } = useDirectory()
  const mail = data?.accounts?.filter((a) => a.channel === 'email' && a.active) ?? []
  const [id] = useState(() => crypto.randomUUID())
  const [to, setTo] = useState(''),
    [subject, setSubject] = useState(''),
    [body, setBody] = useState('')
  const { busy, previewPanel, previewButton } = useSend(
    '/v1/mail/' + id,
    { to: to.trim(), subject, body },
    !account || !to.trim() || !subject.trim() || !body.trim(),
    onClose,
    undefined,
    account,
  )
  return (
    <article className="card shadow">
      <div className="between">
        <h2>New email</h2>
        <div className="review-actions">
          <button disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
      <section className="review">
        {previewPanel ?? (
          <>
            {mail.length > 1 || account !== 'email' ? (
              <label>
                From
                <select
                  aria-label="From"
                  value={account}
                  disabled={busy}
                  onChange={(e) => choose(e.target.value)}
                >
                  {!account && <option value="">Choose a sending mailbox</option>}
                  {mail.map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.address}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>From {mailbox}</p>
            )}
            <label>
              To
              <input
                type="email"
                autoComplete="off"
                placeholder="One email address"
                maxLength={254}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                disabled={busy}
              />
            </label>
            <label>
              Subject
              <input
                maxLength={220}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                disabled={busy}
              />
            </label>
            <label>
              Message
              <textarea
                rows={8}
                maxLength={5000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={busy}
              />
            </label>
            {previewButton}
          </>
        )}
      </section>
    </article>
  )
}
type Outgoing = {
  account: string
  business: string
  from: string
  id: string
  subject: string
  to: string
  submitted: string
  finished: string | null
  messageId: string
  state: Exclude<ReplyState, 'ready'>
  sentCopy: SentCopyState | null
}
function RecentEmails({ scope }: { scope: string }) {
  const { data, error } = useQuery({
    queryKey: ['desk', 'shadow', 'outgoing'],
    queryFn: async (): Promise<Outgoing[]> => {
      const r = await businessFetch('/v1/mail', { cache: 'no-store' })
      if (!r.ok) throw Error('Unable to check email status.')
      return r.json()
    },
    gcTime: 0,
    refetchInterval: (q) =>
      q.state.data?.some(
        (m) => m.state === 'approved' || m.state === 'sending' || m.sentCopy === 'pending',
      )
        ? 2500
        : 15000,
  })
  if (error) return <p role="alert">{error.message}</p>
  const emails = data?.filter((m) => scope === 'all' || m.business === scope || m.account === scope)
  if (!emails?.length) return null
  return (
    <section className="uw-page">
      <h3>Recent emails</h3>
      {emails.map((m) => (
        <details key={m.id} className="card uw-row outgoing">
          <summary>
            <MessageHeading
              subject={m.subject}
              received={m.finished ?? m.submitted}
              reason={
                <>
                  {m.from} → {m.to}
                </>
              }
              tone={
                m.state === 'accepted'
                  ? 'qualified'
                  : m.state === 'sending' || m.state === 'approved'
                    ? 'pending'
                    : 'review'
              }
              label={
                {
                  approved: 'Queued',
                  sending: 'Sending…',
                  accepted:
                    m.account === 'email' ? 'Accepted by Hostinger' : 'Accepted by mail provider',
                  rejected: 'Rejected',
                  unknown: 'Delivery uncertain. Do not resend.',
                  expired: 'Approval expired',
                }[m.state]
              }
              meta={m.state === 'accepted' && <SentStatus state={m.sentCopy} />}
            />
          </summary>
          <div className="uw-full">
            <small>Message-ID {m.messageId}</small>
          </div>
        </details>
      ))}
    </section>
  )
}
