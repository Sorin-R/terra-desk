import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import { responsePath, total, type ClientQuote } from '../../packages/contracts/quotes.ts'
import { gbp, safeLink } from '../../packages/contracts/billing.ts'
import { Paper } from './quote-paper.tsx'

const token = location.hash.slice(1)
async function call(command: object): Promise<ClientQuote> {
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Open the complete link from the business.')
  const res = await fetch(responsePath, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'content-type': 'application/json', 'x-desk': '1' },
    body: JSON.stringify({ ...command, token }),
  })
  const json = await res.json()
  if (!res.ok) throw Error(json.error || 'This quote is unavailable.')
  return json
}
function Client() {
  const [quote, set] = useState<ClientQuote>(),
    [busy, wait] = useState(false),
    [issue, fail] = useState(''),
    [extras, change] = useState<string[]>([]),
    [name, sign] = useState(''),
    [decision, pick] = useState('accept'),
    [confirmed, confirm] = useState(false)
  async function request(body: object) {
    wait(true)
    fail('')
    try {
      const q = await call(body)
      set(q)
      change(q.selected)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Check your connection and reopen the link.')
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    void request({ op: 'view' })
    const reload = () => location.reload()
    window.addEventListener('hashchange', reload)
    return () => window.removeEventListener('hashchange', reload)
  }, [])
  if (!quote) return <p role="status">{issue || 'Opening your quote…'}</p>
  const q = quote,
    open = q.status === 'Approved',
    amount = total(q.lines, extras)
  return (
    <>
      <Paper
        quote={q}
        chosen={extras}
        {...(open && !busy
          ? {
              choose: (v: string[]) => {
                change(v)
                confirm(false)
              },
            }
          : {})}
      />
      {issue && <p role="alert">{issue}</p>}
      {open ? (
        <form
          className="qt-decision"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy && confirmed)
              void request({
                op: decision,
                name,
                confirmed,
                ...(decision === 'accept' ? { extras, total: amount } : {}),
              })
          }}
        >
          <h2>Your decision</h2>
          <label>
            Full name
            <input
              required
              value={name}
              onChange={(e) => sign(e.target.value)}
              maxLength={120}
              autoComplete="name"
            />
          </label>
          <label>
            Decision
            <select
              value={decision}
              onChange={(e) => {
                pick(e.target.value)
                confirm(false)
              }}
            >
              <option value="accept">Accept this quote</option>
              <option value="decline">Decline this quote</option>
            </select>
          </label>
          <label className="qt-check">
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(e) => confirm(e.target.checked)}
            />
            I confirm I can {decision} version {q.version}
            {decision === 'accept' ? ' for ' + gbp(amount) : ''} on behalf of {q.recipient}.
          </label>
          <button className="qt-action" disabled={!confirmed || busy || !name.trim()}>
            {busy ? 'Recording…' : decision === 'accept' ? 'Accept quote' : 'Decline quote'}
          </button>
        </form>
      ) : (
        <section className="qt-decision" role="status">
          <h2>Quote {q.status.toLowerCase()}</h2>
          <p>Your decision for version {q.version} has been recorded.</p>
          {q.status === 'Accepted' &&
            q.deposit &&
            (safeLink(q.link) ? (
              <a className="qt-action" href={safeLink(q.link)} rel="noreferrer">
                View deposit invoice · {gbp(q.deposit.amount)}
              </a>
            ) : (
              <p>Contact the business if you need the deposit invoice.</p>
            ))}
        </section>
      )}
    </>
  )
}
createRoot(document.getElementById('quote-root')!).render(<Client />)
