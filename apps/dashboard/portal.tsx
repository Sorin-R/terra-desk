import { translate } from './portal-language.ts'
import { languageNames, languages, type Language } from '../../packages/contracts/region.ts'
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { portalPath, type Portal, type SharedItem } from '../../packages/contracts/support.ts'
import { safeLink } from '../../packages/contracts/billing.ts'
import { saveDownload } from './support-file.ts'
import './quotes.css'
import './visits.css'
import './support.css'

const token = location.hash.slice(1)
function Client() {
  const [language, setLanguage] = useState<Language>('en-GB')
  const tr = (s: string) => translate(language, s)
  const [data, set] = useState<Portal>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [status, tell] = useState('')
  const [item, pick] = useState<SharedItem | null>(null),
    [tab, select] = useState('Shared with me')
  const code = useRef(''),
    attempt = useRef(new WeakMap<HTMLFormElement, { id: string; text: string }>()),
    epoch = useRef(0)
  function lock() {
    epoch.current++
    code.current = ''
    set(undefined)
    pick(null)
    select('Shared with me')
    wait(false)
    fail('')
    tell('')
  }
  useEffect(() => {
    const reload = () => location.reload()
    window.addEventListener('hashchange', reload)
    window.addEventListener('pagehide', lock)
    return () => {
      window.removeEventListener('hashchange', reload)
      window.removeEventListener('pagehide', lock)
    }
  }, [])
  useEffect(() => {
    if (!data) return
    const timer = setTimeout(lock, 15 * 60 * 1000)
    return () => clearTimeout(timer)
  }, [data])
  async function request(body: object) {
    const id = epoch.current
    wait(true)
    fail('')
    tell('')
    try {
      if (!/^[0-9a-f]{64}$/.test(token))
        throw Error(tr('Open the complete link from your contact.'))
      const response = await fetch(portalPath, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: { 'x-desk': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, token, code: code.current }),
      })
      const value = await response.json()
      if (id !== epoch.current) return false
      if (!response.ok) {
        if ([403, 410].includes(response.status)) lock()
        throw Error((language === 'en-GB' && value.error) || tr('Could not complete your request.'))
      }
      if (value.file) saveDownload(value.file)
      else set(value)
      return true
    } catch (e) {
      if (id === epoch.current || !code.current) fail((e as Error).message)
      return false
    } finally {
      if (id === epoch.current) wait(false)
    }
  }
  async function message(form: HTMLFormElement, ticket?: string) {
    const f = new FormData(form),
      text = String(f.get('message')).trim()
    const command = ticket
      ? { op: 'follow', id: ticket, text }
      : {
          op: 'create',
          title: item ? 'Change request · ' + item.kind : String(f.get('title')),
          item: item?.key ?? null,
          text,
        }
    const prior = attempt.current.get(form),
      serial = JSON.stringify(command)
    const id = prior?.text === serial ? prior.id : crypto.randomUUID()
    attempt.current.set(form, { id, text: serial })
    if (await request({ ...command, request: id })) {
      attempt.current.delete(form)
      form.reset()
      pick(null)
      tell(tr('Message received. Check here for a reply.'))
      select('Support requests')
    }
  }
  return (
    <div className="qt qt-paper visit-public sp-portal" lang={language}>
      <div className="qt-row">
        <span>Terra Desk</span>
        <select
          aria-label="Language · Langue · Limbă"
          value={language}
          onChange={(e) => {
            setLanguage(e.target.value as Language)
            tell('')
            fail('')
          }}
        >
          {languages.map((l) => (
            <option key={l} value={l}>
              {languageNames[l]}
            </option>
          ))}
        </select>
      </div>
      {!data ? (
        <form
          className="qt"
          onSubmit={(e) => {
            e.preventDefault()
            code.current = String(new FormData(e.currentTarget).get('code')).trim()
            void request({ op: 'view' })
          }}
        >
          <small>{tr('Private access')}</small>
          <h1>{tr('Client portal')}</h1>
          <p>{tr('Enter the access code you received separately from your invitation.')}</p>
          <label>
            {tr('Access code')}
            <input
              type="password"
              required
              autoComplete="off"
              name="code"
              minLength={16}
              maxLength={16}
            />
          </label>
          <button disabled={busy} className="primary">
            {busy ? tr('Checking…') : tr('Open portal')}
          </button>
        </form>
      ) : (
        <>
          <div className="qt-row">
            <strong>{data.business}</strong>
            <button onClick={lock}>{tr('Lock portal')}</button>
          </div>
          <h1>
            {tr('Welcome,')} {data.name}
          </h1>
          {status && <p role="status">{status}</p>}
          <fieldset className="visit-fields" disabled={busy}>
            {data.feedback?.map((v) => (
              <form
                key={v.id}
                className="qt visit-panel"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const f = new FormData(e.currentTarget),
                    text = String(f.get('text')).trim()
                  if (
                    await request(
                      v.review
                        ? { op: 'review', id: v.id, text }
                        : {
                            op: 'feedback',
                            id: v.id,
                            score: Number(f.get('score')),
                            text,
                            complaint: f.has('complaint'),
                          },
                    )
                  )
                    tell(tr('Thank you. Your response was received.'))
                }}
              >
                <strong>
                  {v.review ? tr('Would you like to leave a review?') : tr('How did we do?')}
                </strong>
                <small>
                  {v.label} · {tr('Optional and private. Nothing is published.')}
                </small>
                {!v.review && (
                  <label>
                    {tr('Rating')}
                    <select name="score" defaultValue="" required>
                      <option value="" disabled>
                        {tr('Select a rating')}
                      </option>
                      {[1, 2, 3, 4, 5].map((i) => (
                        <option key={i} value={i}>
                          {i} {tr('of 5')}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  {v.review ? tr('Your review') : tr('Comments')}
                  <textarea name="text" required={v.review} maxLength={1200} />
                </label>
                {!v.review && (
                  <label className="qt-check">
                    <input type="checkbox" name="complaint" />
                    {tr('I need someone to follow up on a problem')}
                  </label>
                )}
                <button className="primary">
                  {v.review ? tr('Submit review') : tr('Send feedback')}
                </button>
              </form>
            ))}
            {data.optedOut !== undefined &&
              (data.optedOut ? (
                <small>{tr('Feedback invitations are switched off.')}</small>
              ) : (
                <button onClick={() => void request({ op: 'optout' })}>
                  {tr('Stop feedback and review invitations')}
                </button>
              ))}
            <div className="qt-buttons">
              {['Shared with me', 'Support requests'].map((t) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => {
                    select(t)
                    pick(null)
                    tell('')
                  }}
                >
                  {tr(t)}
                </button>
              ))}
              <button onClick={() => void request({ op: 'view' })}>{tr('Refresh')}</button>
            </div>
            {tab === 'Shared with me' ? (
              <>
                {!data.items.length && <p>{tr('No documents have been shared yet.')}</p>}
                {data.items.map((i) => (
                  <article key={i.key} className="qt visit-panel">
                    <small>{tr(i.kind)}</small>
                    <h2>{i.label}</h2>
                    <p className="visit-pre">{i.detail}</p>
                    <div className="qt-buttons">
                      {i.kind === 'File' && (
                        <button onClick={() => void request({ op: 'file', item: i.key })}>
                          {tr('Download file')}
                        </button>
                      )}
                      {i.url && safeLink(i.url) && (
                        <a
                          className="qt-action"
                          href={safeLink(i.url)}
                          rel="noreferrer"
                          target="_blank"
                        >
                          {tr('Open Stripe invoice ↗')}
                        </a>
                      )}
                      <button
                        onClick={() => {
                          pick(i)
                          select('Support requests')
                        }}
                      >
                        {tr('Request a change')}
                      </button>
                    </div>
                  </article>
                ))}
              </>
            ) : (
              <>
                <form
                  className="qt visit-panel"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void message(e.currentTarget)
                  }}
                >
                  <h2>{item ? tr('Request a change') : tr('Ask for help')}</h2>
                  {item ? (
                    <div>
                      {item.label}
                      <button type="button" onClick={() => pick(null)}>
                        {tr('Clear selection')}
                      </button>
                    </div>
                  ) : (
                    <label>
                      {tr('Subject')}
                      <input name="title" required maxLength={120} />
                    </label>
                  )}
                  <label>
                    {tr('Message')}
                    <textarea rows={3} name="message" required maxLength={3000} />
                  </label>
                  <small>
                    {tr(
                      'A member of the team will review your request. Leave out passwords and payment details.',
                    )}
                  </small>
                  <button className="primary">{tr('Send request')}</button>
                </form>
                {data.tickets.map((t) => (
                  <article className="qt visit-panel" key={t.id}>
                    <small>
                      {t.closed ? tr('Resolved') : tr('Open')} · {t.id.slice(0, 8).toUpperCase()}
                    </small>
                    <h2>{t.title}</h2>
                    {t.events.map((m, n) => (
                      <div key={n} className="sp-event">
                        <small>
                          {m.type === 'Reply' ? tr('Team') : tr('You')} ·{' '}
                          {new Date(m.at).toLocaleString(language)}
                        </small>
                        <p>{m.text}</p>
                      </div>
                    ))}
                    <form
                      className="qt"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void message(e.currentTarget, t.id)
                      }}
                    >
                      <label>
                        {tr('Follow-up')}
                        <textarea name="message" required maxLength={3000} />
                      </label>
                      <button>{t.closed ? tr('Reopen with reply') : tr('Reply')}</button>
                    </form>
                  </article>
                ))}
              </>
            )}
          </fieldset>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
createRoot(document.getElementById('quote-root')!).render(<Client />)
