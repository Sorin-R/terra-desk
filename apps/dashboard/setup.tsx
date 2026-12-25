import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardList } from 'lucide-react'
import { activeBusiness, connectionsPaused, preparing, trial } from './business.ts'
import { Accounts } from './accounts.tsx'
import { useDirectory } from './directory.ts'
import './setup.css'

const steps = ['Business', 'Channels', 'Website form', 'Sales', 'Recovery', 'Test enquiry']
const prefix = () => 'desk.setup.v1.' + (trial ? 'trial.' : 'business.') + activeBusiness
const get = (key: string) => {
  try {
    return sessionStorage.getItem(prefix() + key) ?? ''
  } catch {
    return ''
  }
}
const put = (key: string, value: string) => {
  try {
    sessionStorage.setItem(prefix() + key, value)
    return true
  } catch {
    return false
  }
}

type Profile = { email: string; phone: string; logo: string }
const blank = { email: '', phone: '', logo: '' }
function readProfile(): Profile {
  try {
    const p: unknown = JSON.parse(get('.card'))
    if (
      typeof p === 'object' &&
      p &&
      'email' in p &&
      typeof p.email === 'string' &&
      'phone' in p &&
      typeof p.phone === 'string' &&
      'logo' in p &&
      typeof p.logo === 'string' &&
      (!p.logo || /^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(p.logo))
    ) {
      return { email: p.email, phone: p.phone, logo: p.logo }
    }
  } catch {
    /* A new tab has no profile yet. */
  }
  return blank
}

async function loadLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1024 * 1024)
    throw Error('Choose a JPG, PNG or WebP up to 1 MB.')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 200 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const draw = canvas.getContext('2d')
    if (!draw) throw Error()
    draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    bitmap.close()
  }
}

export default function GuidedSetup({
  business,
  recover,
  inbox,
}: {
  business: string
  recover: () => void
  inbox: boolean
}) {
  const { data } = useDirectory()
  const accounts = (data?.accounts ?? []).filter((a) => a.business === activeBusiness && a.active)
  const mailbox = accounts.some((a) => a.channel === 'email')
  const [step, show] = useState(() => {
    const index = Number(get('.step'))
    return Number.isInteger(index) && index >= 0 && index < steps.length ? index : 0
  })
  const [card, edit] = useState(readProfile)
  const [feedback, tell] = useState('')
  const [doing, busy] = useState(false)
  const [checked, mark] = useState(() => get('.confirmed').split(',').filter(Boolean))
  const [health, verify] = useState<'idle' | 'busy' | 'ok' | 'error'>('idle')
  const image = useRef(0)
  const controller = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      image.current++
      controller.current?.abort()
    },
    [],
  )
  function move(target: number) {
    image.current++
    busy(false)
    put('.step', String(target))
    tell('')
    show(target)
  }
  function confirm(id: string, label: string) {
    return (
      <label className="gs-confirm">
        <input
          type="checkbox"
          checked={checked.includes(id)}
          onChange={(event) => {
            const next = event.currentTarget.checked
              ? [...checked, id]
              : checked.filter((k) => k !== id)
            mark(next)
            if (!put('.confirmed', next.join(',')))
              tell('Browser storage is unavailable. Keep this page open.')
          }}
        />
        {label}
      </label>
    )
  }
  async function check() {
    controller.current?.abort()
    const task = new AbortController()
    controller.current = task
    const timer = window.setTimeout(() => task.abort(), 9000)
    verify('busy')
    try {
      const result = await fetch('/health', {
        signal: task.signal,
        cache: 'no-store',
        credentials: 'omit',
      })
      if (!result.ok || (await result.json())?.ok !== true) throw Error()
      if (controller.current === task) verify('ok')
    } catch {
      if (controller.current === task) verify('error')
    } finally {
      window.clearTimeout(timer)
    }
  }
  const required = trial
    ? ['sample', 'sales']
    : ['channels', 'forms', 'sales', 'backup', 'delivery']
  const complete = !preparing && health === 'ok' && required.every((k) => checked.includes(k))
  return (
    <section className="card gs" aria-label="Guided setup">
      <header className="gs-top">
        <ClipboardList size={22} />
        <strong>{business}</strong>
        <span>{preparing ? 'Read-only' : trial ? 'Practice' : 'Owner setup'}</span>
      </header>
      <nav aria-label="Setup steps">
        {steps.map((name, index) => (
          <button
            key={name}
            aria-current={step === index ? 'step' : undefined}
            onClick={() => move(index)}
          >
            {index + 1}. {name}
          </button>
        ))}
      </nav>
      <div className="gs-body">
        <small aria-live="polite">
          Step {step + 1} of {steps.length}
        </small>
        <h2>{steps[step]}</h2>
        {step === 0 && (
          <>
            <p>
              Choose the business for these enquiries. Each business keeps its own connections. You
              can come back to this guide under Settings.
            </p>
            {!connectionsPaused && <Accounts />}
            {!preparing && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  tell(
                    put('.card', JSON.stringify(card))
                      ? 'Contact card saved in this tab.'
                      : 'Storage unavailable. Changes are temporary.',
                  )
                }}
              >
                <h3>Contact card</h3>
                <p>
                  Optional planning details for this tab only. These do not change your sending
                  address or email signature.
                </p>
                <div className="gs-pair">
                  <label>
                    Contact email
                    <input
                      type="email"
                      maxLength={254}
                      value={card.email}
                      onChange={(e) => edit({ ...card, email: e.target.value })}
                    />
                  </label>
                  <label>
                    Business phone
                    <input
                      type="tel"
                      maxLength={40}
                      value={card.phone}
                      onChange={(e) => edit({ ...card, phone: e.target.value })}
                    />
                  </label>
                </div>
                <label>
                  Logo (JPG, PNG or WebP, up to 1 MB)
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (!file) return
                      const n = ++image.current
                      busy(true)
                      tell('')
                      try {
                        const logo = await loadLogo(file)
                        if (image.current === n) edit((c) => ({ ...c, logo }))
                      } catch {
                        if (image.current === n)
                          tell('Choose a readable JPG, PNG or WebP up to 1 MB.')
                      } finally {
                        if (image.current === n) busy(false)
                      }
                    }}
                  />
                </label>
                {card.logo && (
                  <img width={72} height={72} src={card.logo} alt="Business logo preview" />
                )}
                <div className="gs-buttons">
                  <button disabled={doing}>Save contact card</button>
                  <button
                    type="button"
                    onClick={() => {
                      image.current++
                      edit(blank)
                      busy(false)
                      tell(put('.card', '') ? 'Card cleared.' : 'Storage unavailable.')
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
                ? 'Live inboxes are disabled here. Use the sample enquiry to practise.'
                : 'Add the mailboxes or social accounts that belong to this business. Verifying a live account can start message collection.'}
            </p>
            {!connectionsPaused && (
              <>
                <Accounts />
                <p>
                  {accounts.length} active accounts. Check each connection in Settings before
                  admitting enquiries.
                </p>
                {confirm('channels', 'I checked my chosen channels and reply addresses.')}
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
                ? 'Practise with the sample inbox. Create a receiver only after the live account is ready.'
                : mailbox
                  ? 'Select this business in Forms, connect the mailbox and import the original Terra Forms project JSON. Store the URL and one-time key in the server installer.'
                  : 'Add an active email account before connecting a website form.'}
            </p>
            {mailbox && !connectionsPaused && <a href="/forms/">Open Forms</a>}
            <a
              href="https://terraconnect.co.uk/blog/connect-terra-forms-to-terra-desk/"
              target="_blank"
              rel="noreferrer"
            >
              Read the connection guide
            </a>
            {!connectionsPaused && confirm('forms', 'I tested the form or do not need one.')}
          </>
        )}
        {step === 3 && (
          <>
            <p>
              In Sales, select a pipeline card. Open Edit opportunity &amp; follow-up and save a
              date. Use Preferences to review your sales settings.
            </p>
            {!preparing && (
              <>
                <a href="#sales">Open Sales</a>
                {confirm('sales', 'I checked the pipeline and saved a follow-up.')}
              </>
            )}
          </>
        )}
        {step === 4 && (
          <>
            <p>
              Save your single-use recovery code separately from your authenticator. Ask your server
              operator to confirm that the last restore rehearsal passed and an encrypted copy is
              off-site.
            </p>
            {!preparing && location.protocol === 'https:' && (
              <button onClick={recover}>Password recovery</button>
            )}
            <a
              href="https://github.com/Sorin-R/terra-desk/blob/v0.2.1/docs/OPERATIONS.md"
              target="_blank"
              rel="noreferrer"
            >
              Backup and health checks
            </a>
            {!connectionsPaused &&
              confirm('backup', 'I verified the recovery arrangements with the operator.')}
          </>
        )}
        {step === 5 && (
          <>
            {card.logo && <img width={72} height={72} alt="Business logo" src={card.logo} />}
            <p>{[business, card.email, card.phone].filter(Boolean).join(' · ')}</p>
            <p>
              {preparing
                ? 'Delivery checks are paused.'
                : trial
                  ? 'Find Alex Morgan’s pottery enquiry in Unified Inbox. Confirm the date is still visible on the Sales card.'
                  : 'Use an address you control. Submit a single test enquiry with a unique reference. Check the receiving account, sender and recipient before approving a reply.'}
            </p>
            {inbox && !preparing && <a href="#hostinger">Open Unified Inbox</a>}
            {!preparing &&
              (trial
                ? confirm('sample', 'I found the sample enquiry.')
                : confirm('delivery', 'I verified one enquiry and the authorised test delivery.'))}
            <button disabled={health === 'busy'} onClick={check}>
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
            {!preparing && (
              <strong className="gs-result">
                {complete ? (
                  <>
                    <CheckCircle2 size={17} />{' '}
                    {trial ? 'Practice complete' : 'Owner checklist complete'}
                  </>
                ) : (
                  checked.filter((k) => required.includes(k)).length +
                  ' of ' +
                  required.length +
                  ' confirmations'
                )}
              </strong>
            )}
            <p>
              This checklist records your own checks. It never starts live delivery or promotes
              trial data.
            </p>
          </>
        )}
        {feedback && <p role="status">{feedback}</p>}
      </div>
      <footer className="gs-buttons">
        <button disabled={step === 0} onClick={() => move(step - 1)}>
          <ArrowLeft size={16} /> Back
        </button>
        {step + 1 < steps.length ? (
          <button className="gs-next" onClick={() => move(step + 1)}>
            Next <ArrowRight size={16} />
          </button>
        ) : (
          <a href="#settings">Return to Settings</a>
        )}
      </footer>
    </section>
  )
}
