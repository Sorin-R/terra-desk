import { businessFetch } from './business.ts'
import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, FlaskConical } from 'lucide-react'
import type { Case } from '../../packages/contracts/index.ts'
import type { Review } from '../../packages/contracts/review.ts'
import { controlled, eligible, type PilotReport } from '../../packages/contracts/pilot.ts'
import { date } from './activity.ts'
import './pilot.css'

function useAction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ path, body }: { path: string; body: object }) => {
      const r = await businessFetch('/v1/pilot/' + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Desk': '1',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(body),
      })
      if (!r.ok) throw Error((await r.json()).error)
    },
    onSuccess: () =>
      Promise.all(['today', 'desk'].map((k) => client.invalidateQueries({ queryKey: [k] }))),
  })
}
export function Pilot({ cases, open }: { cases: Case[]; open: (c: Case) => void }) {
  const { data, error } = useQuery<PilotReport>({
    queryKey: ['desk', 'pilot'],
    queryFn: async () => {
      const r = await businessFetch('/v1/pilot')
      if (!r.ok) throw Error('Unable to load the pilot')
      return r.json()
    },
    refetchInterval: 4000,
  })
  const act = useAction()
  if (!data) return <p>{error?.message ?? 'Loading pilot…'}</p>
  const group = data.cases.filter((r) => r.requested && r.revision > 0).slice(0, 20)
  const stats = [
    ['Reviewed', group.filter((r) => r.grade).length + ' / ' + group.length],
    ['Corrections', group.reduce((sum, r) => sum + r.corrections, 0)],
    ['Missed deadlines', group.filter((r) => r.missed).length],
    [
      'Recorded cost',
      group.some((r) => r.cost === null)
        ? 'Pending'
        : '$' + group.reduce((sum, r) => sum + Number(r.cost), 0).toFixed(5),
    ],
  ]
  const shadow = data.mode === 'shadow'
  const change = (mode: string) =>
    act.mutate({ path: 'policy', body: { mode, version: data.version, confirm: true } })
  return (
    <>
      <section className="card pilot-panel">
        <div className="between">
          <h3>
            <FlaskConical size={17} /> Local pilot
          </h3>
          <span className="badge">
            {data.mode === 'off'
              ? 'Off'
              : data.mode === 'shadow'
                ? 'Shadow review'
                : 'Controlled reply'}
          </span>
        </div>
        <p>GreenMail · desk@terra.test / Pilot → {controlled} · Mailpit only</p>
        <p>
          Review up to 20 eligible requests. Shadow mode collects drafts without sending. Select one
          reviewed draft to allow a controlled reply. Final approval is separate.
        </p>
        <div className="review-actions">
          {!shadow && (
            <button className="primary" disabled={act.isPending} onClick={() => change('shadow')}>
              {data.mode === 'off' ? 'Start shadow pilot' : 'Return to shadow'}
            </button>
          )}
          {shadow &&
            [1, 20].map((count) => (
              <button
                key={count}
                disabled={act.isPending}
                onClick={() => act.mutate({ path: 'samples', body: { count } })}
              >
                Add {count === 1 ? 'one sample' : '20 samples'}
              </button>
            ))}
          {data.mode !== 'off' && (
            <>
              <button disabled={act.isPending} onClick={() => change('off')}>
                Stop pilot
              </button>
              <small>
                {data.online ? 'Folder online' : 'Waiting for folder'} · Policy v{data.version}
              </small>
            </>
          )}
        </div>
        {act.error && <p role="alert">{act.error.message}</p>}
        {act.isSuccess && (
          <small role="status">
            {act.variables.path === 'samples'
              ? 'Samples submitted. This list updates automatically.'
              : 'Local policy saved.'}
          </small>
        )}
      </section>
      <div className="priority">
        {stats.map(([label, value]) => (
          <div key={label} className="card metric">
            <strong>{value}</strong>
            <small>{label}</small>
          </div>
        ))}
      </div>
      <section className="card ledger">
        <h3>Pilot enquiries</h3>
        <p>
          Totals cover the first 20 eligible drafts. Each row shows its own response status and
          cost.
        </p>
        {!data.cases.length && <p>No pilot messages yet.</p>}
        {data.cases.map((r) => {
          const item = cases.find((c) => c.id === r.case_id)
          return (
            <button key={r.case_id} disabled={!item} onClick={() => item && open(item)}>
              <div>
                <strong>{item?.info.subject ?? 'Syncing…'}</strong>
                <small>
                  {date(r.received)} · {r.grade ?? (r.revision ? 'Needs review' : r.state)}
                </small>
              </div>
              <div>
                <strong>
                  {r.pause
                    ? 'Thread update · ' + r.pause
                    : r.manual
                      ? 'Manual reply'
                      : r.delivery === 'accepted'
                        ? 'Captured by Mailpit'
                        : (r.delivery ??
                          (r.selected
                            ? 'Selected for approval'
                            : r.revision
                              ? 'Draft v' + r.revision
                              : 'Qualification · ' + r.state))}
                </strong>
                <small>
                  {r.responded ? 'Responded ' + date(r.responded) : 'Due ' + date(r.due)}
                  {r.missed ? ' · Missed deadline' : ''} · {r.corrections}{' '}
                  {r.corrections === 1 ? 'edit' : 'edits'} ·{' '}
                  {r.cost === null ? 'Cost pending' : '$' + Number(r.cost).toFixed(5)}
                </small>
              </div>
              <ArrowUpRight size={17} />
            </button>
          )
        })}
      </section>
    </>
  )
}

export function PilotReview({ review, dirty = false }: { review: Review; dirty?: boolean }) {
  const p = review.pilot!
  const act = useAction()
  const [note, setNote] = useState('')
  const latest = review.drafts[0]
  const disabled = act.isPending || dirty
  const record = (action: string) =>
    act.mutate(
      { path: review.id + '/notes', body: { digest: latest?.digest ?? null, action, note } },
      { onSuccess: () => setNote('') },
    )
  const grade =
    review.state === 'ready' && p.requested && p.mode === 'shadow' && !p.grade && !p.manual
  const manual =
    ['ready', 'held', 'failed', 'rejected'].includes(review.state) && !review.delivery && !p.manual
  const uncertain = review.delivery === 'unknown'
  return (
    <section className="pilot-panel">
      <h3>
        <FlaskConical size={16} /> Pilot · {p.mode} · {p.grade ?? 'Unreviewed'}
      </h3>
      {p.pause && (
        <strong className="caution">
          Reply paused · {p.pause}. Check the thread before handling manually.
        </strong>
      )}
      {p.manual && <strong className="success">Manual reply recorded {date(p.manual)}</strong>}
      {p.outbound && <small>Message-ID {p.outbound}</small>}
      {p.accepted && (
        <small>Mailpit accepted {date(p.accepted)} · Follow up on the discovery call</small>
      )}
      {p.events.map((event, i) => (
        <div key={i} className="pilot-event">
          <small>
            {date(event.received)} · {event.kind}
          </small>
          <p>{event.text}</p>
        </div>
      ))}
      {uncertain && (
        <p className="caution">
          Outcome unknown. Check Mailpit for the exact Message-ID. Missing evidence leaves the reply
          on hold. No automatic retry.
        </p>
      )}
      {(grade || manual || uncertain) && (
        <>
          <label>
            {uncertain ? 'Recovery evidence' : 'Review note'}
            <input
              maxLength={500}
              placeholder={
                uncertain
                  ? 'Describe the matching message'
                  : 'Record checks, edits or a manual response'
              }
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="review-actions">
            {grade && (
              <button
                disabled={disabled || note.trim().length < 3}
                onClick={() => record(latest!.revision > 1 ? 'corrected' : 'checked')}
              >
                {latest!.revision > 1 ? 'Record correction' : 'Mark reviewed'}
              </button>
            )}
            {manual && (
              <button
                disabled={disabled || note.trim().length < 3}
                onClick={() => record('manual')}
              >
                I replied manually
              </button>
            )}
            {uncertain && (
              <button
                disabled={disabled || note.trim().length < 3}
                onClick={() => record('reconciled')}
              >
                Verify Mailpit acceptance
              </button>
            )}
          </div>
        </>
      )}
      {p.mode === 'shadow' && eligible(p) && p.grade && review.state === 'ready' && (
        <div className="review-actions">
          <button
            disabled={disabled}
            onClick={() =>
              act.mutate({
                path: 'policy',
                body: {
                  version: p.version,
                  mode: 'controlled',
                  selected: review.id,
                  hash: latest!.digest,
                  confirm: true,
                },
              })
            }
          >
            Allow this controlled reply
          </button>
          <small>Only this version can be approved for Mailpit.</small>
        </div>
      )}
      {act.error && <p role="alert">{act.error.message}</p>}
    </section>
  )
}
