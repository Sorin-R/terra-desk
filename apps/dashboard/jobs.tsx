import { kits } from '../../packages/contracts/automation.ts'
import { useState } from 'react'
import { Plus, RefreshCw, ClipboardCheck, MapPin, Paperclip, CheckCircle2 } from 'lucide-react'
import { jobsPath } from '../../packages/contracts/visits.ts'
import {
  template,
  reportText,
  missing,
  type Job,
  type Jobs,
  type Site,
} from '../../packages/contracts/jobs.ts'
import { reminderDate } from '../../packages/contracts/sales.ts'
import { field, useVisits, type Run } from './use-visits.ts'
import { JobMedia, prepareFile } from './job-media.tsx'
import './quotes.css'
import './visits.css'
type Context = { data: Jobs; run: Run }
const lines = (v: string) =>
  v
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
export function JobBoard({ business }: { business: string }) {
  const { data, busy, error, status, run, fail, tell, refresh } = useVisits<Jobs>(
    jobsPath,
    business,
  )
  const [selected, pick] = useState(''),
    [mode, show] = useState('jobs')
  const job = data?.jobs.find((j) => j.id === selected) ?? data?.jobs[0]
  const select = (id: string) => {
    show('jobs')
    pick(id)
    fail('')
    tell('')
  }
  return (
    <section className="qt card">
      <div className="qt-row">
        <div>
          <h2>{data?.owner ? 'Job delivery' : 'My assignments'}</h2>
          <small>
            {data?.jobs.filter((j) => !j.closed).length ?? 0} open ·{' '}
            {data?.jobs.filter((j) => j.closed).length ?? 0} complete
          </small>
        </div>
        <div className="qt-buttons">
          <button onClick={refresh} aria-label="Refresh jobs">
            <RefreshCw />
          </button>
          {data?.owner && (
            <>
              <button
                aria-pressed={mode === 'sites'}
                onClick={() => show(mode === 'sites' ? 'jobs' : 'sites')}
              >
                <MapPin />
                Sites & equipment
              </button>
              <button className="primary" onClick={() => show('new')}>
                <Plus />
                New job
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {status && <small role="status">{status}</small>}
      {data && (
        <fieldset className="visit-fields" disabled={busy}>
          {data.accepted.map((q) => (
            <button
              key={q.id}
              onClick={async () => {
                const r = await run({ op: 'convert', id: q.id })
                if (r?.id) select(r.id)
              }}
            >
              Create job from {q.title}
            </button>
          ))}
          {mode === 'sites' ? (
            <Sites data={data} run={run} />
          ) : mode === 'new' || mode === 'edit' ? (
            <Editor
              key={mode}
              prior={mode === 'edit' ? job : undefined}
              data={data}
              run={run}
              select={select}
            />
          ) : (
            <div className="qt-layout">
              <div className="qt-side">
                {data.jobs.map((j) => (
                  <button aria-pressed={job?.id === j.id} key={j.id} onClick={() => select(j.id)}>
                    <strong>{j.title}</strong>
                    <small>
                      {j.closed
                        ? 'Completed'
                        : j.due +
                          ' · ' +
                          j.done.filter(Boolean).length +
                          '/' +
                          j.tasks.length +
                          ' tasks'}
                    </small>
                  </button>
                ))}
              </div>
              {job ? (
                <JobView
                  key={job.id}
                  job={job}
                  run={run}
                  data={data}
                  edit={() => show('edit')}
                  fail={fail}
                />
              ) : (
                <p>
                  {data.owner ? 'Accept a quote or create a job to begin.' : 'No jobs assigned.'}
                </p>
              )}
            </div>
          )}
        </fieldset>
      )}
    </section>
  )
}
function Sites({ data, run }: Context) {
  return (
    <>
      <form
        className="qt visit-panel"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget,
            f = new FormData(form)
          if (
            await run({
              op: 'site',
              input: {
                name: field(f, 'name'),
                address: field(f, 'address'),
                assets: lines(field(f, 'assets')),
              },
            })
          )
            form.reset()
        }}
      >
        <h3>Register a site</h3>
        <div className="visit-grid">
          <label>
            Site name
            <input name="name" required />
          </label>
          <label>
            Address
            <input name="address" required />
          </label>
        </div>
        <label>
          Equipment · one item or asset number per line
          <textarea name="assets" />
        </label>
        <button>Add site</button>
      </form>
      {data.sites.map((s) => (
        <div key={s.id} className="qt visit-panel">
          <h3>{s.name}</h3>
          <p>{s.address}</p>
          <p>{s.assets.join(' · ')}</p>
          <form
            className="qt-buttons"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget
              if (
                await run({
                  op: 'equipment',
                  id: s.id,
                  version: s.version,
                  asset: field(new FormData(form), 'asset'),
                })
              )
                form.reset()
            }}
          >
            <input
              name="asset"
              aria-label="Equipment"
              placeholder="Asset name or number"
              required
            />
            <button>Add equipment</button>
          </form>
          <History site={s} />
        </div>
      ))}
    </>
  )
}
function History({ site }: { site: Site }) {
  return (
    <details>
      <summary>Maintenance history · {site.history.length}</summary>
      {site.history.map((h, i) => (
        <p key={i}>
          {new Date(h.at).toLocaleDateString('en-GB')} · {h.asset || 'Site'} · {h.note}
        </p>
      ))}
    </details>
  )
}
function Editor({
  data,
  run,
  prior,
  select,
}: Context & { prior: Job | undefined; select: (s: string) => void }) {
  const [checks, write] = useState((prior?.tasks ?? template).join('\n'))
  const [site, choose] = useState(prior?.site ?? ''),
    [person, assign] = useState(prior?.member ?? 'owner')
  return (
    <form
      className="qt visit-panel"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        const r = await run({
          op: 'save',
          previous: prior ? { id: prior.id, version: prior.version } : null,
          input: {
            ...Object.fromEntries(f.entries()),
            site: site || null,
            appointment: field(f, 'appointment') || null,
            tasks: lines(field(f, 'tasks')),
          },
        })
        if (r?.id) select(r.id)
      }}
    >
      <h3>{prior ? 'Edit job' : 'New job'}</h3>
      <label>
        Job title
        <input required name="title" defaultValue={prior?.title} />
      </label>
      <div className="visit-grid">
        <label>
          Assign checklist to
          <select name="member" value={person} onChange={(e) => assign(e.target.value)}>
            {data.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Appointment
          <select key={person} name="appointment" defaultValue={prior?.appointment ?? ''}>
            <option value="">No appointment</option>
            {data.appointments
              .filter((a) => a.member === person && a.label.startsWith('Booked'))
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
          </select>
        </label>
        <label>
          Due date
          <input
            type="date"
            name="due"
            defaultValue={prior?.due ?? reminderDate(new Date().toISOString(), 7)}
            required
          />
        </label>
        <label>
          Site
          <select value={site} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose later</option>
            {data.sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Equipment
          <select key={site} name="asset" defaultValue={prior?.asset}>
            <option value="">Site visit</option>
            {data.sites
              .find((s) => s.id === site)
              ?.assets.map((a) => (
                <option key={a}>{a}</option>
              ))}
          </select>
        </label>
      </div>
      <label>
        Private access notes
        <textarea name="access" defaultValue={prior?.access} />
      </label>
      {!prior &&
        data.templates?.map((i) => (
          <div key={i} className="qt-row">
            <small>
              {kits[i].label} · {kits[i].skill}
            </small>
            <button
              type="button"
              onClick={() =>
                write(
                  checks === template.join('\n')
                    ? kits[i].tasks.join('\n')
                    : [...new Set([...lines(checks), ...kits[i].tasks])].join('\n'),
                )
              }
            >
              Add {i} checklist
            </button>
          </div>
        ))}
      <label>
        Delivery checklist · one task per line
        <textarea
          rows={4}
          name="tasks"
          required
          value={checks}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <small>
        Changing the checklist resets completed tasks. A new assignee can view the job’s existing
        notes and files.
      </small>
      <div className="qt-buttons">
        <button className="primary">Save job</button>
        <button type="button" onClick={() => select(prior?.id ?? '')}>
          Cancel
        </button>
      </div>
    </form>
  )
}
function JobView({
  data,
  run,
  job: j,
  edit,
  fail,
}: Context & { job: Job; edit: () => void; fail: (s: string) => void }) {
  const [originals, keep] = useState<string[]>([])
  const [draft, write] = useState<string | null>(null),
    [preview, view] = useState(false)
  const notes = draft ?? j.notes,
    ref = { id: j.id, version: j.version }
  const site = data.sites.find((s) => s.id === j.site)
  const gaps = missing(j)
  const generate = async (ai: boolean) => {
    if (await run({ op: 'draft', ...ref, ai, text: notes, originals }, 'Draft saved for review.')) {
      keep([])
      write(null)
      view(false)
    }
  }
  return (
    <div className="qt">
      <div className="qt-row">
        <div>
          <small>
            {j.origin ? 'Accepted quote · Q-' + j.origin.slice(0, 8).toUpperCase() : 'Job card'} ·{' '}
            {j.closed ? 'Completed' : 'Due ' + j.due}
          </small>
          <h2>{j.title}</h2>
          <small>
            {data.members.find((m) => m.id === j.member)?.name ??
              (data.owner ? 'Assign a colleague' : 'Assigned to you')}
          </small>
        </div>
        {data.owner && !j.closed && <button onClick={edit}>Edit job</button>}
      </div>
      {j.appointment && (
        <strong>
          {data.appointments.find((a) => a.id === j.appointment)?.label ?? 'Check appointment'}
        </strong>
      )}
      {j.origin && data.scopes[j.origin] && (
        <details>
          <summary>Agreed work</summary>
          <p className="visit-pre">{data.scopes[j.origin]}</p>
        </details>
      )}
      {site ? (
        <div className="qt visit-panel">
          <strong>
            {site.name} · {j.asset || 'Site visit'}
          </strong>
          <small>{site.address}</small>
          {j.access && <p>Access · {j.access}</p>}
          <History site={site} />
          {!j.closed && (
            <form
              className="qt-buttons"
              onSubmit={async (e) => {
                e.preventDefault()
                const form = e.currentTarget
                if (
                  await run({ op: 'maintenance', ...ref, note: field(new FormData(form), 'note') })
                )
                  form.reset()
              }}
            >
              <input
                aria-label="Maintenance note"
                name="note"
                placeholder="Maintenance note"
                required
              />
              <button>Add note</button>
            </form>
          )}
        </div>
      ) : (
        <small>Choose a site before adding evidence.</small>
      )}
      <div className="qt visit-panel">
        <strong className="visit-sub">
          <ClipboardCheck /> Delivery checklist
        </strong>
        {j.tasks.map((task, index) => (
          <label key={index} className="qt-check">
            <input
              type="checkbox"
              checked={j.done[index]}
              disabled={!!j.closed}
              onChange={(e) => void run({ op: 'task', ...ref, index, done: e.target.checked })}
            />
            {task}
          </label>
        ))}
      </div>
      <div className="qt visit-panel">
        <strong className="visit-sub">
          <Paperclip /> Restricted evidence
        </strong>
        {j.files.map((file) => (
          <div className="qt-row" key={file.id}>
            <button
              onClick={async () => {
                const r = await run(
                  { op: 'file', id: j.id, file: file.id },
                  'Downloaded to this device.',
                  false,
                )
                if (!r?.bytes) return
                const href = URL.createObjectURL(
                  new Blob([Uint8Array.from(atob(r.bytes), (v) => v.charCodeAt(0))], {
                    type: file.type,
                  }),
                )
                const a = document.createElement('a')
                a.download = file.name
                a.href = href
                a.click()
                setTimeout(() => URL.revokeObjectURL(href), 30000)
              }}
            >
              {file.name}
            </button>
            <small>
              {file.proof ? 'Proof' : 'Reference'} · expires{' '}
              {new Date(file.expires).toLocaleDateString('en-GB')}
            </small>
            {data.owner && (
              <button
                onClick={() => {
                  if (confirm('Delete this file from Desk?'))
                    void run({ op: 'remove', ...ref, file: file.id })
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        {site && !j.closed && (
          <form
            className="qt"
            onSubmit={async (e) => {
              e.preventDefault()
              const form = e.currentTarget,
                f = new FormData(form)
              try {
                const file = await prepareFile(f.get('upload') as File)
                if (
                  await run({
                    op: 'attach',
                    ...ref,
                    ...file,
                    days: Number(f.get('days')),
                    proof: f.has('proof'),
                  })
                )
                  form.reset()
              } catch (e) {
                fail((e as Error).message)
              }
            }}
          >
            <label>
              Photo or text reference
              <input
                type="file"
                name="upload"
                accept="image/jpeg,image/webp,image/png,text/plain"
                required
              />
            </label>
            <small>
              Photos are reduced to 560 px. Text files up to 64 KB. Downloaded copies remain on the
              device.
            </small>
            <div className="qt-buttons">
              <label>
                Access in days
                <input type="number" name="days" min="1" max="365" defaultValue={30} required />
              </label>
              <label className="qt-check">
                <input type="checkbox" name="proof" />
                Completion proof
              </label>
              <button>Add file</button>
            </div>
          </form>
        )}
      </div>
      <div className="qt visit-panel">
        <h3>Visit report</h3>
        {!!j.transcripts?.length && (
          <details>
            <summary>Saved original transcripts</summary>
            {j.transcripts.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </details>
        )}
        {originals.length > 0 && (
          <div>
            Saving keeps the original dictation with this report.{' '}
            <button type="button" onClick={() => keep([])}>
              Keep edited notes only
            </button>
          </div>
        )}
        <JobMedia
          key={j.id + ':' + (j.report ? 'saved' : 'empty')}
          job={j}
          run={run}
          append={(text) => {
            keep((prev) => [...prev, text])
            write((s) => [s ?? j.notes, text].filter(Boolean).join('\n'))
          }}
        />
        {!j.closed && (
          <>
            <label>
              Visit notes
              <textarea
                rows={5}
                value={notes}
                onChange={(e) => write(e.target.value)}
                placeholder="Checked the pump. Used 2 seals. Action: arrange a service."
              />
            </label>
            <small>
              One finding per sentence. AI grouping sends masked notes to your provider. Saving a
              new draft clears the previous approval.
            </small>
            <div className="qt-buttons">
              <button disabled={!notes.trim()} onClick={() => void generate(false)}>
                Draft locally
              </button>
              <button disabled={!notes.trim()} onClick={() => void generate(true)}>
                Group with AI
              </button>
              {draft !== null && (
                <button
                  onClick={() => {
                    write(null)
                    keep([])
                  }}
                >
                  Discard changes
                </button>
              )}
            </div>
          </>
        )}
        {j.report && (
          <>
            <strong>{j.reviewed ? 'Reviewed report' : 'Draft for review'}</strong>
            {j.report.items.map((i) => (
              <div key={i.source}>
                <small>
                  {i.kind} · Note {i.source}
                </small>
                <p>{j.report!.notes[i.source - 1]}</p>
                {i.kind === 'Material' && (
                  <small>
                    Quantity · {i.quantity || '—'}　Price · {i.price || '—'}
                  </small>
                )}
              </div>
            ))}
            {j.report.missing.length > 0 && (
              <small>Check before sharing · {j.report.missing.join(', ')}</small>
            )}
            {!j.reviewed && (
              <button disabled={draft !== null} onClick={() => void run({ op: 'review', ...ref })}>
                Mark reviewed
              </button>
            )}
            {data.owner && j.reviewed && (
              <>
                <button disabled={draft !== null} onClick={() => view(!preview)}>
                  Preview customer copy
                </button>
                {preview && (
                  <>
                    <p className="visit-pre">{reportText(j.report)}</p>
                    <small>
                      Check for private details. Approval releases one copy to the clipboard for
                      manual delivery.
                    </small>
                    <button
                      disabled={draft !== null}
                      onClick={async () => {
                        if (!confirm('Approve this exact customer copy?')) return
                        if (
                          await run({ op: 'approve', ...ref, confirmed: true }, 'Copy approved.')
                        ) {
                          try {
                            await navigator.clipboard.writeText(reportText(j.report!))
                            view(false)
                          } catch {
                            fail('Clipboard unavailable. Review and approve again to retry.')
                          }
                        }
                      }}
                    >
                      Approve and copy
                    </button>
                  </>
                )}
              </>
            )}
            <button
              onClick={async () => {
                if (
                  confirm('Delete the saved report and transcript?') &&
                  (await run({ op: 'erase', ...ref }, 'Report deleted.'))
                ) {
                  write(null)
                  keep([])
                  view(false)
                }
              }}
            >
              Delete report and transcript
            </button>
          </>
        )}
      </div>
      {data.owner && !j.closed && (
        <div className="qt visit-panel">
          <strong>{gaps.length ? 'Before closing' : 'Ready to close'}</strong>
          {gaps.map((g, i) => (
            <small key={i}>{g}</small>
          ))}
          <button
            className="primary"
            disabled={!!gaps.length || draft !== null}
            onClick={() => {
              if (confirm('Close this job?')) void run({ op: 'close', ...ref })
            }}
          >
            <CheckCircle2 />
            Close job
          </button>
        </div>
      )}
    </div>
  )
}
