import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  Upload,
} from 'lucide-react'
import { activeBusiness, businessFetch, connectionsPaused, preparing, trial } from './business.ts'
import { Accounts } from './accounts.tsx'
import { DeskLogo } from './desk-logo.tsx'
import { loadLogo } from './setup-logo.ts'
import {
  emptyCard,
  missingSteps,
  setupSteps as steps,
  setupInput,
  type Check as CheckId,
  type Setup,
} from '../../packages/contracts/setup.ts'
import './setup.css'

const endpoint = '/v1/agent/setup'
const localKey = () => 'desk.setup.v1.trial.' + activeBusiness
type Props = { business: string; recover: () => void; inbox: boolean }
type State = { source: Setup; sample: boolean }
function practice(business: string): State {
  const initial: Setup = {
    name: business,
    days: 3,
    step: 0,
    revision: 0,
    settingsRevision: 0,
    checked: [],
    card: emptyCard,
    finished: false,
    readiness: { channels: 0, mailbox: false, form: false },
  }
  try {
    if (preparing) return { source: initial, sample: false }
    const data = JSON.parse(sessionStorage.getItem(localKey()) || 'null')
    const parsed = setupInput.safeParse(data?.draft)
    if (parsed.success)
      return {
        source: {
          ...initial,
          ...parsed.data,
          name: business,
          finished:
            parsed.data.finished &&
            parsed.data.step === 5 &&
            parsed.data.checked.includes('sales') &&
            data.sample === true,
        },
        sample: data.sample === true,
      }
  } catch {
    /* Private browsing may block storage. */
  }
  return { source: initial, sample: false }
}

export default function GuidedSetup(props: Props) {
  const [revision, reload] = useState(0)
  const [state, setState] = useState<State | null>(() =>
    trial || preparing ? practice(props.business) : null,
  )
  const [error, fail] = useState(false)
  useEffect(() => {
    if (connectionsPaused) return
    const task = new AbortController()
    const timer = setTimeout(() => task.abort(), 12000)
    let disposed = false
    async function load() {
      try {
        const result = await businessFetch(endpoint, { cache: 'no-store', signal: task.signal })
        if (!result.ok) throw Error()
        const { readiness, ...draft } = await result.json()
        const valid = setupInput.parse(draft)
        if (
          !Number.isInteger(readiness.channels) ||
          typeof readiness.form !== 'boolean' ||
          typeof readiness.mailbox !== 'boolean'
        )
          throw Error()
        if (!disposed) setState({ source: { ...valid, readiness }, sample: false })
      } catch {
        if (!disposed) fail(true)
      } finally {
        clearTimeout(timer)
      }
    }
    void load()
    return () => {
      disposed = true
      clearTimeout(timer)
      task.abort()
    }
  }, [revision])
  function refresh() {
    setState(null)
    fail(false)
    reload((n) => n + 1)
  }
  if (!state)
    return (
      <section className="card gs" aria-label="Guided setup">
        {error ? (
          <>
            <p role="alert">Could not load saved setup. Check your connection or sign in again.</p>
            <button onClick={refresh}>Try again</button>
          </>
        ) : (
          <p role="status">Loading your saved setup…</p>
        )}
      </section>
    )
  return <Wizard key={revision} {...props} initial={state} refresh={refresh} />
}

function Wizard({
  initial,
  refresh,
  recover,
  inbox,
  business,
}: Props & { initial: State; refresh: () => void }) {
  const client = useQueryClient()
  const [value, set] = useState(initial.source)
  const [sample, found] = useState(initial.sample)
  const [days, setDays] = useState(String(initial.source.days))
  const { card, checked, step, readiness } = value
  const [feedback, tell] = useState('')
  const [conflict, block] = useState(false)
  const [busy, setBusy] = useState(false)
  const [imageBusy, decoding] = useState(false)
  const [health, verify] = useState<'idle' | 'busy' | 'ok' | 'error'>('idle')
  const [done, finish] = useState(initial.source.finished)
  const [dirty, changed] = useState(false)
  const [storageWarning, warn] = useState(false)
  const [needsValidation, invalid] = useState(false)
  const saving = useRef(false),
    image = useRef(0),
    task = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const mounted = useRef(true)
  const blocked = busy || imageBusy || conflict
  const missing = trial
    ? [!checked.includes('sales') ? 3 : -1, !sample ? 5 : -1].filter((i) => i >= 0)
    : missingSteps(checked, readiness)
  const complete = !preparing && health === 'ok' && !missing.length
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      image.current++
      task.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!dirty || connectionsPaused) return
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', leave)
    return () => window.removeEventListener('beforeunload', leave)
  }, [dirty])
  function change(patch: Partial<Setup>) {
    set((v) => ({ ...v, ...patch, finished: false }))
    changed(true)
    finish(false)
    tell('')
    invalid(false)
  }
  function remember(next: Setup, isSample = sample) {
    if (!trial) return
    const { readiness: _, ...draft } = next
    try {
      sessionStorage.setItem(localKey(), JSON.stringify({ draft, sample: isSample }))
      warn(false)
    } catch {
      warn(true)
    }
  }
  function toggle(id: CheckId, on: boolean) {
    const next = checked.filter(
      (k) =>
        k !== id &&
        !(id === 'forms' && k === 'skipForms') &&
        !(id === 'skipForms' && k === 'forms'),
    )
    if (on) next.push(id)
    change({ checked: next })
    if (trial) remember({ ...value, checked: next, finished: false })
  }
  function confirm(id: CheckId, label: string, disabled = false) {
    return (
      <label className="gs-confirm">
        <input
          type="checkbox"
          checked={checked.includes(id)}
          disabled={disabled && !checked.includes(id)}
          onChange={(e) => toggle(id, e.currentTarget.checked)}
        />
        {label}
      </label>
    )
  }
  function go(next: number) {
    verify('idle')
    window.requestAnimationFrame(() => heading.current?.focus())
    set((v) => ({ ...v, step: next }))
  }
  async function save(next = step, final = false) {
    if (saving.current || imageBusy || conflict) return
    // Looking back over a completed checklist must not reopen or rewrite it.
    if (preparing || (done && !dirty && next !== step)) {
      go(next)
      return
    }
    const { readiness: _, ...draft } = value
    const parsed = setupInput.safeParse({
      ...draft,
      step: next,
      finished: final,
      days: days.trim() === '' ? null : Number(days),
      card: { ...card, email: card.email.trim(), phone: card.phone.trim() },
    })
    if (!parsed.success) {
      invalid(true)
      const field = parsed.error.issues[0]?.path[0]
      go(field === 'days' ? 3 : 0)
      tell(
        field === 'days'
          ? 'Choose a whole number from 0 to 90.'
          : 'Enter a business name and check the optional email and phone number.',
      )
      return
    }
    if (final && !complete) return
    if (trial) {
      const nextValue = { ...parsed.data, readiness }
      remember(nextValue)
      set(nextValue)
      changed(false)
      finish(final)
      tell(
        next !== step
          ? ''
          : final
            ? 'Practice finished. No live settings changed.'
            : 'Contact card saved in this tab.',
      )
      if (next !== step) go(next)
      return
    }
    saving.current = true
    setBusy(true)
    tell('')
    invalid(false)
    const abort = new AbortController()
    task.current = abort
    const timer = setTimeout(() => abort.abort(), 15000)
    try {
      const r = await businessFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Desk': '1' },
        body: JSON.stringify(parsed.data),
        signal: abort.signal,
      })
      const result = await r.json()
      if (!mounted.current) return
      if (!r.ok) {
        if (r.status === 409 && result?.error?.includes('another tab')) block(true)
        invalid(true)
        tell(
          r.status === 401
            ? 'Sign in again to save setup.'
            : result?.error || 'Could not save. Please try again.',
        )
        return
      }
      if (!Number.isInteger(result.revision) || !result.readiness) throw Error()
      set({
        ...parsed.data,
        revision: result.revision,
        settingsRevision: result.settingsRevision,
        readiness: result.readiness,
      })
      setDays(String(parsed.data.days))
      changed(false)
      finish(final)
      if (next !== step) go(next)
      else tell(final ? 'Setup saved for this business.' : 'Progress saved for this business.')
      void client.invalidateQueries({ queryKey: ['desk'] })
    } catch {
      if (mounted.current) {
        invalid(true)
        tell('Save not confirmed. Check the connection and retry. Your edits are still here.')
      }
    } finally {
      clearTimeout(timer)
      saving.current = false
      if (mounted.current) setBusy(false)
    }
  }
  async function check() {
    if (saving.current) return
    task.current?.abort()
    const job = new AbortController()
    task.current = job
    const timer = setTimeout(() => job.abort(), 9000)
    verify('busy')
    try {
      const response = await fetch('/health', {
        signal: job.signal,
        cache: 'no-store',
        credentials: 'omit',
      })
      if (!response.ok || (await response.json())?.ok !== true) throw Error()
      if (mounted.current && task.current === job) verify('ok')
    } catch {
      if (mounted.current && task.current === job) verify('error')
    } finally {
      clearTimeout(timer)
    }
  }
  const status = preparing
    ? 'Read-only'
    : trial
      ? 'Practice'
      : done
        ? 'Saved'
        : dirty
          ? 'Unsaved changes'
          : 'Owner setup'
  return (
    <section className="card gs" aria-label="Guided setup">
      <header className="gs-top">
        <ClipboardList size={22} />
        <strong>{business}</strong>
        <span>{status}</span>
      </header>
      <fieldset className="gs-fields" disabled={busy || health === 'busy' || conflict}>
        <nav aria-label="Setup steps">
          {steps.map((name, i) => (
            <button
              key={name}
              aria-current={i === step ? 'step' : undefined}
              disabled={imageBusy}
              onClick={() => {
                if (step !== i) void save(i)
              }}
            >
              <span>{i + 1}.</span> {name}
            </button>
          ))}
        </nav>
        <div className="gs-progress" aria-hidden="true">
          <span style={{ width: ((step + 1) / steps.length) * 100 + '%' }} />
        </div>
        <div className="gs-body">
          <small aria-live="polite">
            Step {step + 1} of {steps.length}
          </small>
          <h2 tabIndex={-1} ref={heading}>
            {steps[step]}
          </h2>
          {step === 0 && (
            <>
              <p>
                {trial
                  ? 'Use fictional details to practise. This card stays in this tab until you sign out.'
                  : preparing
                    ? 'Review the steps here. Changes are paused while the server is being prepared.'
                    : 'Select a business or add one. Save changes before switching workspaces. The name also appears in Skills.'}
              </p>
              {!connectionsPaused && <Accounts section="business" />}
              {!preparing && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void save()
                  }}
                >
                  <h3>{trial ? 'Practice contact card' : 'Business profile'}</h3>
                  <p>
                    {trial
                      ? 'Try a logo and contact details.'
                      : 'The logo appears on the Account button. Contact details stay inside Desk. They do not change the sending address or signature.'}
                  </p>
                  {!trial && (
                    <label>
                      Business name
                      <input
                        maxLength={100}
                        required
                        value={value.name}
                        onChange={(e) => change({ name: e.target.value })}
                      />
                    </label>
                  )}
                  <div className="gs-pair">
                    <label>
                      Contact email
                      <input
                        type="email"
                        autoComplete="off"
                        maxLength={254}
                        value={card.email}
                        onChange={(e) => change({ card: { ...card, email: e.target.value } })}
                      />
                    </label>
                    <label>
                      Business phone
                      <input
                        type="tel"
                        autoComplete="off"
                        maxLength={40}
                        value={card.phone}
                        onChange={(e) => change({ card: { ...card, phone: e.target.value } })}
                      />
                    </label>
                  </div>
                  <div className="gs-upload">
                    {card.logo ? (
                      <DeskLogo pixels={card.logo} />
                    ) : (
                      <Upload aria-hidden="true" size={28} />
                    )}
                    <label>
                      Logo (JPG, PNG or WebP, up to 1 MB)
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={async (e) => {
                          const file = e.target.files?.[0]
                          e.target.value = ''
                          if (!file) return
                          const id = ++image.current
                          decoding(true)
                          tell('')
                          try {
                            const logo = await loadLogo(file)
                            if (image.current === id) {
                              set((v) => ({ ...v, card: { ...v.card, logo }, finished: false }))
                              changed(true)
                              finish(false)
                              invalid(false)
                            }
                          } catch {
                            if (image.current === id) {
                              invalid(true)
                              tell(
                                'Choose a readable JPG, PNG or WebP up to 1 MB and 16 megapixels.',
                              )
                            }
                          } finally {
                            if (image.current === id) decoding(false)
                          }
                        }}
                      />
                    </label>
                    {card.logo && (
                      <button
                        type="button"
                        onClick={() => {
                          image.current++
                          decoding(false)
                          change({ card: { ...card, logo: '' } })
                        }}
                      >
                        Remove logo
                      </button>
                    )}
                  </div>
                  <div className="gs-buttons">
                    <button disabled={blocked}>
                      {trial ? 'Save contact card' : 'Save profile'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        image.current++
                        decoding(false)
                        change({ card: emptyCard })
                        if (trial) remember({ ...value, card: emptyCard, finished: false })
                      }}
                    >
                      Clear card
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
          {step === 1 && (
            <>
              <p>
                {connectionsPaused
                  ? 'Live inboxes are disabled here. Review the sample enquiry in the trial.'
                  : 'Only connect accounts you control. Verification can start message collection. Use Settings for primary accounts and callback details.'}
              </p>
              {!connectionsPaused && (
                <>
                  <Accounts section="channels" />
                  <div className="gs-inline">
                    <strong>
                      {readiness.channels} configured{' '}
                      {readiness.channels === 1 ? 'channel' : 'channels'}
                    </strong>
                    <button onClick={() => void save()}>
                      <RefreshCw size={15} /> Refresh channels
                    </button>
                    <a href="#settings">Open Settings</a>
                  </div>
                  {readiness.channels === 0 && (
                    <p>
                      Connect an account, then refresh channels. A primary mailbox needs a
                      successful read. Empty account slots do not count.
                    </p>
                  )}
                  {confirm(
                    'channels',
                    'I checked my chosen channels and reply addresses.',
                    !readiness.channels,
                  )}
                </>
              )}
              <a
                href="https://terraconnect.co.uk/terra-desk/docs/#channels"
                target="_blank"
                rel="noreferrer"
              >
                Channel setup instructions
              </a>
            </>
          )}
          {step === 2 && (
            <>
              <p>
                {connectionsPaused
                  ? 'Review the guide below. Live receivers are unavailable here.'
                  : readiness.mailbox
                    ? 'In Forms, select this business and connect its mailbox. Import the original Terra Forms project JSON. Keep the receiver URL and one-time key in the server installer.'
                    : 'Connect an active email account before adding a website form. You can also skip this step.'}
              </p>
              {!connectionsPaused && (
                <>
                  <div className="gs-inline">
                    {readiness.mailbox && (
                      <a href="/forms/" target="_blank" rel="noreferrer">
                        Open Forms
                      </a>
                    )}
                    <button onClick={() => void save()}>
                      <RefreshCw size={15} /> Refresh form status
                    </button>
                  </div>
                  <p>
                    {readiness.form
                      ? 'A published form is connected to this business.'
                      : 'No connected, published form found.'}
                  </p>
                  {confirm('forms', 'I tested my connected form.', !readiness.form)}
                  {confirm('skipForms', 'I do not need a website form.')}
                </>
              )}
              <a
                href="https://terraconnect.co.uk/blog/connect-terra-forms-to-terra-desk/"
                target="_blank"
                rel="noreferrer"
              >
                Read the connection guide
              </a>
            </>
          )}
          {step === 3 && (
            <>
              {trial ? (
                <p>
                  Open Sales and select Alex Morgan’s pottery enquiry. Use Edit opportunity &amp;
                  follow-up to save a date. Return here through Settings.
                </p>
              ) : (
                <p>
                  Choose the default delay for new sales reminders. Zero leaves dates unset.
                  Existing follow-ups keep their dates.
                </p>
              )}
              {!connectionsPaused && (
                <div className="gs-inline">
                  <label>
                    Default reminder (days){' '}
                    <input
                      type="number"
                      min="0"
                      max="90"
                      step="1"
                      value={days}
                      onChange={(e) => {
                        setDays(e.target.value)
                        change({ checked: checked.filter((id) => id !== 'sales') })
                      }}
                    />
                  </label>
                  <button onClick={() => void save()}>Save reminder</button>
                </div>
              )}
              {!preparing && (
                <>
                  <a href="#sales">Open Sales</a>
                  {confirm(
                    'sales',
                    trial
                      ? 'I saved a follow-up on the sample enquiry.'
                      : 'I reviewed the pipeline and reminder setting.',
                  )}
                </>
              )}
            </>
          )}
          {step === 4 && (
            <>
              <p>
                {trial
                  ? 'Recovery for a live server requires separate credentials and a verified encrypted backup. No live credentials are needed in practice mode.'
                  : 'Keep a recovery code separately from your authenticator. Ask the operator to confirm a successful restore and an encrypted backup away from the server.'}
              </p>
              {!connectionsPaused && location.protocol === 'https:' && (
                <button onClick={recover}>Password recovery</button>
              )}
              <a
                href="https://github.com/Sorin-R/terra-desk/blob/v0.3.1/docs/OPERATIONS.md"
                target="_blank"
                rel="noreferrer"
              >
                Backup and health checks
              </a>
              {!connectionsPaused &&
                confirm(
                  'backup',
                  'I checked recovery access and a verified backup with the operator.',
                )}
            </>
          )}
          {step === 5 && (
            <>
              <div className="gs-summary">
                {card.logo && <DeskLogo pixels={card.logo} />}
                <div>
                  <strong>{value.name}</strong>
                  {card.email && <div>{card.email}</div>}
                  {card.phone && <div>{card.phone}</div>}
                  {!connectionsPaused && (
                    <small>
                      {readiness.channels} configured ·{' '}
                      {readiness.form
                        ? 'Form connected'
                        : checked.includes('skipForms')
                          ? 'Form skipped'
                          : 'Form pending'}{' '}
                      · {value.days ? value.days + ' day reminder' : 'No default reminder'}
                    </small>
                  )}
                </div>
              </div>
              {done ? (
                <div className="gs-result">
                  <CheckCircle2 size={20} />
                  {trial ? 'Practice complete' : 'Setup complete'}
                </div>
              ) : (
                <>
                  <p>
                    {preparing
                      ? 'Delivery checks are paused.'
                      : trial
                        ? 'Find Alex Morgan’s pottery enquiry in Unified Inbox. Confirm the date is still visible in Sales.'
                        : 'Send one enquiry from an address or account you control. Use a unique reference. Check the sender and recipient before approving a reply, then verify delivery at the other end.'}
                  </p>
                  {inbox && !preparing && <a href="#hostinger">Open Unified Inbox</a>}
                  {!preparing &&
                    (trial ? (
                      <label className="gs-confirm">
                        <input
                          type="checkbox"
                          checked={sample}
                          onChange={(e) => {
                            found(e.target.checked)
                            remember(value, e.target.checked)
                          }}
                        />
                        I found the sample enquiry.
                      </label>
                    ) : (
                      confirm('delivery', 'I verified an enquiry and its authorised test delivery.')
                    ))}
                  <button disabled={health === 'busy'} onClick={() => void check()}>
                    Check server health
                  </button>
                  <p role="status">
                    {health === 'ok'
                      ? 'API and database responded.'
                      : health === 'error'
                        ? 'Health check unavailable. Try again or contact the operator.'
                        : health === 'busy'
                          ? 'Checking…'
                          : 'Checks the API and database without sending a message.'}
                  </p>
                  {!preparing &&
                    (complete ? (
                      <strong className="gs-result">
                        <CheckCircle2 size={17} />
                        {trial ? 'Practice complete' : 'Owner checklist complete'}
                      </strong>
                    ) : (
                      <div className="gs-inline">
                        {missing.map((i) => (
                          <button key={i} onClick={() => void save(i)}>
                            Review {steps[i]}
                          </button>
                        ))}
                      </div>
                    ))}
                </>
              )}
              <p>
                {done
                  ? 'You can revisit these steps at any time through Settings.'
                  : 'Delivery and recovery are your own confirmations. Desk never sends a test message or activates a live server from this screen.'}
              </p>
            </>
          )}
          {storageWarning && (
            <p role="alert">Browser storage is unavailable. Keep this page open.</p>
          )}
          {feedback && <p role={needsValidation ? 'alert' : 'status'}>{feedback}</p>}
        </div>
        <footer className="gs-buttons">
          <button disabled={blocked || step === 0} onClick={() => void save(step - 1)}>
            <ArrowLeft size={16} /> Back
          </button>
          {!connectionsPaused && !done && (
            <button disabled={blocked} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save progress'}
            </button>
          )}
          {step + 1 < steps.length ? (
            <button disabled={blocked} className="gs-next" onClick={() => void save(step + 1)}>
              Next <ArrowRight size={16} />
            </button>
          ) : done || preparing ? (
            <a href="#settings">Return to Settings</a>
          ) : (
            <button
              className="gs-next"
              disabled={!complete || blocked}
              onClick={() => void save(step, true)}
            >
              <Check size={16} /> {trial ? 'Finish practice' : 'Finish setup'}
            </button>
          )}
        </footer>
      </fieldset>
      {conflict && (
        <button className="gs-next" onClick={refresh}>
          Reload saved version
        </button>
      )}
      {!connectionsPaused && !done && (
        <small className="gs-note">
          Next and Back save your progress. Save before leaving this guide.
        </small>
      )}
    </section>
  )
}
