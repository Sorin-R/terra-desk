import { businessFetch } from './business.ts'
import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { FileCheck2, Send, ArrowUpRight } from 'lucide-react'
import type { Case } from '../../packages/contracts/index.ts'
import {
  sender,
  type Review,
  type Revision,
  type OverviewData,
  type Usage,
} from '../../packages/contracts/review.ts'
import { date } from './activity.ts'
import './review.css'
import { PilotReview } from './pilot.tsx'
import { canReply } from '../../packages/contracts/pilot.ts'

function useDesk<T>(path: string) {
  return useQuery<T>({
    queryKey: ['desk', path],
    queryFn: async () => {
      const r = await businessFetch('/v1/' + path)
      if (!r.ok) throw Error('Unable to load this record')
      return r.json()
    },
    refetchInterval: 4000,
    retry: 1,
  })
}
function Run({ run }: { run: Usage }) {
  const elapsed = run.finished
    ? ((Date.parse(run.finished) - Date.parse(run.started)) / 1000).toFixed(1) + 's'
    : 'In progress'
  return (
    <div className="run">
      <strong>
        {run.model} · {run.status}
      </strong>
      <span>
        {run.cost_usd === null ? 'Cost unconfirmed' : '$' + Number(run.cost_usd).toFixed(5)} ·{' '}
        {elapsed}
      </span>
      <small>
        {date(run.started)} · {run.prompt} · {run.catalogue}
      </small>
      {run.provider === 'claude' && (
        <small>
          Tokens · {run.input_tokens ?? '—'} input · {run.output_tokens ?? '—'} output ·{' '}
          {run.cache_read ?? '—'} cache read · {run.cache_write ?? '—'} cache write
        </small>
      )}
    </div>
  )
}
export function Ledger({
  page,
  cases,
  open,
}: {
  page: string
  cases: Case[]
  open: (item: Case) => void
}) {
  const { data, error } = useDesk<OverviewData>('review-summary')
  if (!data) return <p>{error?.message ?? 'Loading…'}</p>
  const isCRM = page === 'CRM'
  const entries = isCRM ? data.crm : data.usage
  const total = data.usage.reduce((sum, event) => sum + Number(event.cost_usd), 0)
  return (
    <section className="card ledger">
      <h3>
        {isCRM
          ? data.crm.length +
            (data.crm.length === 1 ? ' accepted opportunity' : ' accepted opportunities')
          : 'Recorded cost · $' + total.toFixed(5)}
      </h3>
      <p>
        {isCRM
          ? 'Select an opportunity to review the original enquiry and reply.'
          : 'Latest ' +
            data.usage.length +
            (data.usage.length === 1 ? ' run' : ' runs') +
            ' · Qualification ' +
            (data.qualifier ? 'online' : 'offline') +
            ' · Mailpit dispatcher ' +
            (data.dispatcher ? 'online' : 'offline')}
      </p>
      {entries.map((row) => {
        const id = 'case_id' in row ? row.case_id : row.id
        const item = cases.find((c) => c.id === id)
        return (
          <button key={row.id} disabled={!item} onClick={() => item && open(item)}>
            <div>
              <strong>{item?.info.name ?? id.slice(0, 8)}</strong>
              <small>{item?.info.company || item?.info.subject}</small>
              {'email' in row && <small>{row.email}</small>}
            </div>
            {'case_id' in row ? (
              <Run run={row} />
            ) : (
              <div>
                <strong>
                  {row.stage} · {row.next_task}
                </strong>
                <small>
                  Due {date(row.follow_up)} · Added {date(row.created)}
                </small>
              </div>
            )}
            <ArrowUpRight size={18} />
          </button>
        )
      })}
      {!entries.length && (
        <p>{isCRM ? 'Use “Accept into CRM” on a reviewed draft to add a lead.' : 'No runs yet.'}</p>
      )}
    </section>
  )
}

function Editor({ review, latest, email }: { review: Review; latest: Revision; email: string }) {
  const [to, setTo] = useState(latest.to),
    [subject, setSubject] = useState(latest.subject),
    [body, setBody] = useState(latest.body)
  const [reason, setReason] = useState(''),
    [confirmed, confirm] = useState(false),
    [rejecting, reject] = useState(false)
  const client = useQueryClient()
  const dirty = to !== latest.to || subject !== latest.subject || body !== latest.body
  const locked = !!review.pilot?.manual || !['ready', 'rejected'].includes(review.state)
  const ready = !locked && review.state === 'ready'
  const update = useMutation({
    mutationFn: async (action: 'edit' | 'approve' | 'reject' | 'crm') => {
      const edit = action === 'edit'
      const path = edit
        ? 'cases/' + review.id + '/revisions'
        : 'approvals/' + review.id + '/decision'
      const data = edit
        ? { to, subject, body }
        : {
            action,
            hash: latest.digest,
            ...(action === 'approve' && review.pilot ? { policy: review.pilot.version } : {}),
            ...(action === 'reject' ? { reason } : { recipient: to }),
          }
      const r = await businessFetch('/v1/' + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Desk': '1',
          'Idempotency-Key': crypto.randomUUID(),
          ...(edit ? { 'If-Match': latest.digest } : {}),
        },
        body: JSON.stringify(data),
      })
      if (!r.ok) throw Error((await r.json()).error)
    },
    onSuccess: async () => {
      reject(false)
      setReason('')
      confirm(false)
      await Promise.all(
        ['today', 'desk'].map((name) => client.invalidateQueries({ queryKey: [name] })),
      )
    },
  })
  const disabled = update.isPending
  const changed =
    (fn: (s: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      confirm(false)
      fn(e.target.value)
    }
  const previous = review.drafts[1]
  return (
    <>
      <div className="between">
        <h3>Reply · v{latest.revision}</h3>
        <span className="badge">{latest.actor}</span>
      </div>
      <small>From {sender} · Mailpit only</small>
      <fieldset disabled={disabled || locked}>
        <label>
          Recipient
          <input
            type="email"
            maxLength={254}
            value={to}
            readOnly={review.crm || !!review.pilot}
            onChange={changed(setTo)}
          />
        </label>
        {to !== email && (
          <strong className="caution">
            Recipient differs from the original address. Check before confirming.
          </strong>
        )}
        <label>
          Subject
          <input maxLength={220} value={subject} onChange={changed(setSubject)} />
        </label>
        <label>
          Reply body
          <textarea rows={11} maxLength={5000} value={body} onChange={changed(setBody)} />
        </label>
      </fieldset>
      {review.reason && <p className="caution">Last rejection · {review.reason}</p>}
      {previous && (
        <details>
          <summary>Revision history · {review.drafts.length} versions</summary>
          {review.drafts.map((draft, index) => {
            const prior = review.drafts[index + 1]
            const changes = prior
              ? (['to', 'subject', 'body'] as const).filter((k) => prior[k] !== draft[k])
              : []
            return (
              <div className="prior" key={draft.digest}>
                <strong>
                  v{draft.revision} · {draft.actor} · {date(draft.created)}
                </strong>
                {prior && <p>Changed · {changes.join(', ') || 'Resubmitted'}</p>}
                {index > 0 && (
                  <>
                    <p>
                      {draft.to} · {draft.subject}
                    </p>
                    <div>{draft.body}</div>
                  </>
                )}
              </div>
            )
          })}
        </details>
      )}
      {!locked && (
        <div className="review-actions">
          <button
            disabled={disabled || !dirty || !to || !subject.trim() || !body.trim()}
            onClick={() => update.mutate('edit')}
          >
            Save revision
          </button>
          {ready && (
            <button disabled={disabled || dirty} onClick={() => reject(!rejecting)}>
              {rejecting ? 'Cancel' : 'Reject'}
            </button>
          )}
          {dirty && <small>Save your edits before review.</small>}
        </div>
      )}
      {review.state === 'rejected' && (
        <strong>Rejected · Edit and save a new revision to reopen.</strong>
      )}
      {ready && rejecting && (
        <>
          <label>
            Reason for rejection
            <input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="review-actions">
            <button
              disabled={dirty || disabled || !reason.trim()}
              onClick={() => update.mutate('reject')}
            >
              Confirm rejection
            </button>
          </div>
        </>
      )}
      {review.pilot && <PilotReview review={review} dirty={dirty} />}
      {review.crm && <strong className="success">Accepted into CRM</strong>}
      {review.delivery && (
        <strong className={review.delivery === 'accepted' ? 'success' : 'caution'}>
          {review.delivery === 'accepted' ? 'Captured by Mailpit' : 'Mailpit · ' + review.delivery}
        </strong>
      )}
      {!rejecting && (ready || (!review.crm && review.state === 'approved')) && (
        <>
          <label className="verify">
            <input
              type="checkbox"
              disabled={dirty || disabled}
              checked={confirmed}
              onChange={(e) => confirm(e.target.checked)}
            />
            I confirm the recipient is {latest.to}
          </label>
          <div className="review-actions">
            {!review.crm && (
              <button
                disabled={disabled || dirty || !confirmed}
                onClick={() => update.mutate('crm')}
              >
                <FileCheck2 size={16} />
                Accept into CRM
              </button>
            )}
            {ready && (!review.pilot || canReply(review.pilot)) && (
              <button
                className="primary"
                disabled={disabled || dirty || !confirmed}
                onClick={() => update.mutate('approve')}
              >
                <Send size={16} />
                Approve to Mailpit
              </button>
            )}
          </div>
        </>
      )}
      {update.error && <p role="alert">{update.error.message}</p>}
    </>
  )
}
export function ReviewPane({ item }: { item: Case }) {
  const { data, error } = useDesk<Review>('cases/' + item.id)
  if (!data) return <p>{error?.message ?? 'Loading review…'}</p>
  const q = data.qualification,
    latest = data.drafts[0]
  return (
    <section className="review">
      <div className="between">
        <h3>Internal brief</h3>
        <span className="badge">
          {q?.scope.services.join(' · ') || q?.scope.route || data.state}
        </span>
      </div>
      {data.error && <p className="caution">Qualification issue · {data.error}</p>}
      {q && (
        <>
          <p>{q.scope.brief}</p>
          <div className="facts">
            <span>Budget · {q.scope.budget?.quote ?? 'Unknown'}</span>
            <span>Timing · {q.scope.timeline?.quote ?? 'Unknown'}</span>
            {q.scope.budget && (
              <span>
                {q.band ? q.band + ' · ' : ''}
                {q.priceNote}
              </span>
            )}
            {q.scope.missing.length > 0 && <span>To confirm · {q.scope.missing.join(', ')}</span>}
            {q.scope.risks.map((risk, i) => (
              <span key={i} className="caution">
                {risk}
              </span>
            ))}
          </div>
          <details>
            <summary>
              Source evidence · {q.scope.requirements.length}{' '}
              {q.scope.requirements.length === 1 ? 'requirement' : 'requirements'}
            </summary>
            {q.scope.requirements.map((f, i) => (
              <p key={i}>
                <strong>{f.evidence}</strong> · {f.quote}
              </p>
            ))}
            {q.spans.map((s) => (
              <div key={s.id}>
                <small>
                  {s.id} · {s.field} · {s.text}
                </small>
              </div>
            ))}
          </details>
        </>
      )}
      {!latest && data.pilot && <PilotReview review={data} />}
      {latest ? (
        <Editor key={latest.digest} latest={latest} review={data} email={item.info.email} />
      ) : (
        <p>
          {data.state === 'held'
            ? 'Held for manual review · ' + q?.scope.route
            : 'Qualification · ' + data.state}
        </p>
      )}
      <details>
        <summary>
          Usage · {data.usage.length} {data.usage.length === 1 ? 'run' : 'runs'}
        </summary>
        {data.usage.map((r) => (
          <Run run={r} key={r.id} />
        ))}
      </details>
    </section>
  )
}
