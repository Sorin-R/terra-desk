import { DeskLogo } from './desk-logo.tsx'
import { gbp } from '../../packages/contracts/billing.ts'
import { total, type ClientQuote } from '../../packages/contracts/quotes.ts'
import './quotes.css'
export function Paper({
  quote: q,
  chosen,
  choose,
}: {
  quote: ClientQuote
  chosen: string[]
  choose?: (extras: string[]) => void
}) {
  const amount = total(q.lines, chosen)
  return (
    <article className="qt-paper">
      <header>
        <div className="qt-row">
          {q.card.logo ? (
            <DeskLogo pixels={q.card.logo} size={52} />
          ) : (
            <span className="qt-mark">{q.brand.slice(0, 1)}</span>
          )}
          <div>
            <strong>{q.brand}</strong>
            <small>{[q.card.email, q.card.phone].filter(Boolean).join(' · ')}</small>
          </div>
        </div>
        <div>
          <strong>
            {q.ref} · v{q.version}
          </strong>
          <small>{q.status === 'Approved' ? 'Awaiting your decision' : q.status}</small>
        </div>
      </header>
      {q.deposit?.mode === 'sandbox' && (
        <p className="qt-test">Sandbox quote · Test payment only</p>
      )}
      <h1>{q.title}</h1>
      <div className="qt-row">
        <span>
          For <strong>{q.recipient}</strong>
        </span>
        <span>
          Valid through{' '}
          {new Date(q.expires + 'T12:00:00Z').toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'Europe/London',
          })}{' '}
          UK
        </span>
      </div>
      <p className="qt-copy">{q.scope}</p>
      {q.lines.map((l) => {
        const selected = !l.optional || chosen.includes(l.product)
        return (
          <div key={l.product} className="qt-item">
            <label>
              {l.optional && choose && (
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={(e) =>
                    choose(
                      e.target.checked
                        ? [...chosen, l.product]
                        : chosen.filter((x) => x !== l.product),
                    )
                  }
                />
              )}
              <span>
                <strong>{l.name}</strong>
                <small>
                  {l.optional ? (selected ? 'Extra included' : 'Optional extra') + ' · ' : ''}
                  {l.quantity} × {gbp(l.unit)}
                </small>
              </span>
            </label>
            <strong>
              {!selected && '+ '}
              {gbp(l.quantity * l.unit)}
            </strong>
          </div>
        )
      })}
      <div className="qt-sum">
        <div className="qt-row">
          <strong>Total in GBP</strong>
          <b>{gbp(amount)}</b>
        </div>
        {q.deposit && (
          <>
            <div className="qt-row">
              <span>Deposit requested on acceptance</span>
              <strong>{gbp(q.deposit.amount)}</strong>
            </div>
            <div className="qt-row">
              <span>Balance after deposit</span>
              <strong>{gbp(amount - q.deposit.amount)}</strong>
            </div>
          </>
        )}
      </div>
    </article>
  )
}
