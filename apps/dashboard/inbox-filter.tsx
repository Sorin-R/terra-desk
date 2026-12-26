import { businessFetch, primaryBusiness } from './business.ts'
import { useDirectory } from './accounts.tsx'
import { MessageHeading } from './message-card.tsx'
import { PendingAgent } from './agent.tsx'
import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Settings2,
  ListChecks,
  Check,
  UserRoundCheck,
  ShieldOff,
  Plus,
  Trash2,
  ListFilter,
} from 'lucide-react'
import {
  filterNames,
  type FilterChannel,
  type ContactDecision,
  type ChannelFilter,
  type ChannelReview,
} from '../../packages/contracts/inbox-filter.ts'
import {
  inboxChannels,
  type InboxChannel,
  type ShadowSummary,
} from '../../packages/contracts/shadow.ts'
import { date } from './activity.ts'
import './inbox-filter.css'

export const FilterContext = React.createContext<FilterChannel>('whatsapp')
async function fetchData<T>(channel: FilterChannel, path: string): Promise<T> {
  const response = await businessFetch('/v1/inbox-filter/' + channel + '/' + path, {
    cache: 'no-store',
  })
  if (!response.ok) throw Error('Could not load inbox filters. Refresh the dashboard.')
  return response.json()
}
function useRules() {
  const channel = React.useContext(FilterContext)
  return useQuery({
    queryKey: ['inbox-filter', channel, 'filters'],
    queryFn: () => fetchData<ChannelFilter>(channel, 'filters'),
    gcTime: 0,
  })
}
function useChange(path: 'filters' | 'review') {
  const channel = React.useContext(FilterContext)
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (body: object) => {
      const response = await businessFetch('/v1/inbox-filter/' + channel + '/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Desk': '1' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw Error((await response.json()).error || 'Please try again.')
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['inbox-filter', channel] }),
        client.invalidateQueries({ queryKey: ['desk', 'shadow'] }),
      ])
    },
  })
}
const ruleText = {
  approve: 'Move pending and future messages from this contact to the inbox?',
  exclude:
    'Discard pending and future messages from this contact? Existing inbox history will stay. This does not block them on your phone.',
}
function setRule(channel: FilterChannel, decision: ContactDecision, callback: () => void) {
  if (
    window.confirm(
      decision === 'exclude' && channel !== 'whatsapp'
        ? 'Keep this sender’s messages in Needs review on this channel? You can still move individual messages to the inbox.'
        : ruleText[decision],
    )
  )
    callback()
}
export function SenderRule({ id }: { id: string }) {
  const channel = React.useContext(FilterContext)
  const rules = useRules()
  const change = useChange('filters')
  const apply = (decision: ContactDecision) =>
    setRule(channel, decision, () =>
      change.mutate({
        action: 'sender',
        id,
        decision,
        revision: rules.data?.revision,
      }),
    )
  return (
    <div className="wa-controls">
      <button disabled={change.isPending || !rules.data} onClick={() => apply('approve')}>
        <UserRoundCheck />
        Approve customer
      </button>
      <button disabled={change.isPending || !rules.data} onClick={() => apply('exclude')}>
        <ShieldOff />
        {channel === 'whatsapp' ? 'Exclude contact' : 'Always review'}
      </button>
      {change.isSuccess && <small>Contact rule saved.</small>}
      {change.error && <small role="alert">{change.error.message}</small>}
    </div>
  )
}
export function FilterSettings() {
  const channel = React.useContext(FilterContext)
  const { data, error } = useRules()
  const change = useChange('filters')
  const directory = useDirectory()
  const sources =
    directory.data?.accounts.filter(
      (a) => a.channel === (channel === 'quote' ? 'email' : channel),
    ) ?? []
  const [selected, selectAccount] = useState('')
  const account =
    sources.find((a) => a.id === selected)?.id ??
    sources.find((a) => a.id === 'email' || a.id === 'whatsapp')?.id ??
    sources[0]?.id
  const [address, setAddress] = useState('')
  const [label, setLabel] = useState('')
  const [savingMode, setSavingMode] = useState<boolean>()
  const [decision, choose] = useState<ContactDecision>('exclude')
  if (!data) return <p>{error?.message ?? 'Opening filters…'}</p>
  const revision = data.revision
  const automatic = savingMode ?? data.automatic
  function save(input: object, after?: () => void) {
    change.mutate({ ...input, revision }, { onSuccess: () => after?.() })
  }
  return (
    <div className="wa-box">
      <div className="wa-heading">
        <ListFilter />
        <h3>Filtering settings</h3>
      </div>
      <p>
        Local rules sort new messages from {filterNames[channel]} on this PC. Existing inbox history
        stays in place. Filtering runs locally. Enabled agent skills can then analyse retained
        messages with OpenAI.
      </p>
      <label className="wa-mode">
        <input
          type="checkbox"
          checked={automatic}
          disabled={change.isPending}
          onChange={(event) => {
            const enabled = event.target.checked
            setSavingMode(enabled)
            change.mutate(
              { action: 'mode', revision, automatic: enabled },
              { onSettled: () => setSavingMode(undefined) },
            )
          }}
        />
        <span>
          Hybrid filtering
          <small>
            {automatic
              ? channel !== 'whatsapp'
                ? 'Business enquiries go to the inbox. Personal, promotional and uncertain messages go to Needs review. Nothing is automatically discarded by the filter.'
                : 'Business enquiries go to the inbox. Clear personal messages and promotions are discarded. Uncertain messages go to Needs review.'
              : 'All unlisted senders go to Needs review. Your contact lists still apply.'}
          </small>
        </span>
      </label>
      <p>
        Set a rule from a conversation or Needs review. These lists only apply to{' '}
        {filterNames[channel]}.{' '}
        {channel === 'quote' && 'Only matching customer and Reply-To addresses can have rules.'}
      </p>
      {(channel === 'whatsapp' || channel === 'email' || channel === 'quote') && (
        <form
          className="wa-add"
          onSubmit={(e) => {
            e.preventDefault()
            setRule(channel, decision, () =>
              save({ action: 'add', address, label, decision, account }, () => {
                setAddress('')
                setLabel('')
              }),
            )
          }}
        >
          {(sources.length > 1 || !primaryBusiness) && (
            <label>
              Account
              <select
                required
                value={account ?? ''}
                onChange={(e) => selectAccount(e.target.value)}
              >
                {sources.map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {channel === 'whatsapp'
              ? 'WhatsApp number'
              : channel === 'quote'
                ? 'Customer email'
                : 'Sender email'}
            <input
              type={channel === 'whatsapp' ? 'tel' : 'email'}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              autoComplete="off"
              placeholder={channel === 'whatsapp' ? '+44 7700 900123' : 'customer@example.com'}
              required
              maxLength={channel === 'whatsapp' ? 40 : 254}
            />
          </label>
          <label>
            Contact name (optional)
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              autoComplete="off"
              placeholder="Name"
              maxLength={60}
            />
          </label>
          <label>
            Contact list
            <select value={decision} onChange={(e) => choose(e.target.value as ContactDecision)}>
              <option value="exclude">
                {channel === 'whatsapp' ? 'Excluded contacts' : 'Always review'}
              </option>
              <option value="approve">Approved customers</option>
            </select>
          </label>
          <button className="primary" disabled={change.isPending || !address.trim()}>
            <Plus />
            Add contact
          </button>
        </form>
      )}
      {change.error && <p role="alert">{change.error.message}</p>}
      {change.isSuccess && <small className="wa-saved">Changes saved</small>}
      {(['exclude', 'approve'] as const).map((d) => {
        const items = data.contacts.filter((c) => c.decision === d)
        const target = d === 'approve' ? 'exclude' : 'approve'
        return (
          <section key={d} className="wa-list">
            <strong>
              {d === 'approve'
                ? 'Approved customers'
                : channel === 'whatsapp'
                  ? 'Excluded contacts'
                  : 'Always review'}{' '}
              · {items.length}
            </strong>
            {!items.length && <small>No contacts yet</small>}
            {items.map((c) => (
              <div key={c.id} className="wa-contact">
                <span>
                  {c.label && <b>{c.label} · </b>}
                  {c.address}
                </span>
                <div className="wa-controls">
                  <button
                    disabled={change.isPending}
                    onClick={() =>
                      setRule(channel, target, () =>
                        save({ action: 'update', id: c.id, decision: target }),
                      )
                    }
                  >
                    {target === 'approve'
                      ? 'Approve'
                      : channel === 'whatsapp'
                        ? 'Exclude'
                        : 'Always review'}
                  </button>
                  <button
                    disabled={change.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Remove this rule? Future messages will follow your settings for unlisted senders.',
                        )
                      )
                        save({ action: 'remove', id: c.id })
                    }}
                  >
                    <Trash2 />
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}
function ReviewQueue({ scope, ordinary }: { scope: string; ordinary: boolean }) {
  const channel = React.useContext(FilterContext)
  const [page, select] = useState(1)
  const { data, error } = useQuery({
    queryKey: ['inbox-filter', channel, 'review', page, scope, ordinary],
    queryFn: () =>
      fetchData<ChannelReview>(
        channel,
        'review?page=' +
          page +
          (ordinary ? '&ordinary=1' : '') +
          (scope === 'all' ? '' : '&scope=' + encodeURIComponent(scope)),
      ),
    gcTime: 0,
    refetchInterval: 15000,
  })
  const change = useChange('review')
  const act = (id: string, action: string) =>
    change.mutate(
      { id, action },
      {
        onSuccess: () => {
          if (data?.items.length === 1 && page > 1) select(page - 1)
        },
      },
    )
  return (
    <div className="wa-box wa-queue">
      <div className="wa-heading">
        <ListChecks />
        <h3>
          {filterNames[channel]} · Needs review
          {data ? ' (' + data.total + ')' : ''}
        </h3>
      </div>
      <p>
        Choose <strong>Move to inbox</strong> to keep a message and review it for a reply.{' '}
        {channel === 'whatsapp'
          ? 'Unreviewed messages expire after seven days.'
          : 'The filter never discards messages automatically. Unreviewed messages expire after 12 months.'}{' '}
        Contact rules also apply to other pending messages from that sender.
      </p>
      {error && <p role="alert">{error.message}</p>}
      {change.error && <p role="alert">{change.error.message}</p>}
      {change.isSuccess &&
        change.variables &&
        'action' in change.variables &&
        change.variables.action === 'exclude' &&
        channel !== 'whatsapp' && (
          <small>Sender added to Always review. Decide each message separately.</small>
        )}
      {!data && !error && <p>Checking messages…</p>}
      {data && !data.items.length && <p className="wa-saved">No messages waiting for review.</p>}
      {data?.items.map((item) => (
        <article className="card uw-row wa-review" key={item.id}>
          <details>
            <summary>
              <MessageHeading
                label="Needs review"
                tone="review"
                received={item.received}
                subject={item.address}
                reason={item.reason}
                meta={<span>Expires {date(item.expires)}</span>}
              />
            </summary>
            <p className="uw-full wa-body">{item.text}</p>
          </details>
          <PendingAgent id={item.id} />
          <div className="wa-controls">
            <button
              className="primary"
              disabled={change.isPending}
              onClick={() => act(item.id, 'admit')}
            >
              <Check />
              Move to inbox
            </button>
            <button
              disabled={change.isPending}
              onClick={() => {
                if (window.confirm('Discard this message from the dashboard?'))
                  act(item.id, 'discard')
              }}
            >
              <Trash2 />
              Discard
            </button>
            {item.canSetRule && (
              <>
                <button
                  disabled={change.isPending}
                  onClick={() => setRule(channel, 'approve', () => act(item.id, 'approve'))}
                >
                  <UserRoundCheck />
                  Approve customer
                </button>
                <button
                  disabled={change.isPending}
                  onClick={() => setRule(channel, 'exclude', () => act(item.id, 'exclude'))}
                >
                  <ShieldOff />
                  {channel === 'whatsapp' ? 'Exclude contact' : 'Always review'}
                </button>
              </>
            )}
          </div>
        </article>
      ))}
      <div className="wa-controls">
        {page > 1 && <button onClick={() => select(page - 1)}>Newer</button>}
        {data && data.total > page * 20 && <button onClick={() => select(page + 1)}>Older</button>}
      </div>
    </div>
  )
}
export function PendingMessages({
  scope,
  channel,
  pending,
}: {
  scope: string
  channel: InboxChannel
  pending: ShadowSummary['pendingByChannel']
}) {
  const channels = inboxChannels.filter(
    (c): c is FilterChannel => c !== 'all' && (channel === 'all' ? !!pending?.[c] : c === channel),
  )
  if (!channels.length) return <p className="wa-box wa-saved">No messages waiting for review.</p>
  return channels.map((c) => (
    <FilterContext.Provider key={scope + ':' + c} value={c}>
      <ReviewQueue scope={scope} ordinary={channel === 'email' && !!pending?.upwork} />
    </FilterContext.Provider>
  ))
}
export function FilterPanel({
  channel,
  pending,
  scope = 'all',
  count,
  view,
  setView,
}: {
  channel: InboxChannel
  pending: ShadowSummary['pendingByChannel']
  scope?: string
  count: number
  view: string
  setView: (v: string) => void
}) {
  return (
    <>
      <div className="wa-controls wa-nav">
        <button
          aria-pressed={view === 'review'}
          onClick={() => setView(view === 'review' ? '' : 'review')}
        >
          <ListChecks />
          Needs review <b>{count}</b>
        </button>
        {channel !== 'all' && (
          <button
            aria-pressed={view === 'settings'}
            onClick={() => setView(view === 'settings' ? '' : 'settings')}
          >
            <Settings2 />
            Filtering settings
          </button>
        )}
        {view && <button onClick={() => setView('')}>Back to messages</button>}
      </div>
      {view === 'review' ? (
        <PendingMessages scope={scope} channel={channel} pending={pending} />
      ) : view === 'settings' && channel !== 'all' ? (
        <FilterContext.Provider value={channel}>
          <FilterSettings />
        </FilterContext.Provider>
      ) : null}
    </>
  )
}
