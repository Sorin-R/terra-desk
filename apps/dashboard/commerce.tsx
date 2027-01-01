import { useState } from 'react'
import { BookOpen, Store, PackageCheck, Plug, RefreshCw, Download } from 'lucide-react'
import {
  commercePath,
  feedPath,
  type Commerce,
  type Result,
  type Order,
  type Books,
  type Scope,
} from '../../packages/contracts/commerce.ts'
import { moneyFor } from '../../packages/contracts/region.ts'
import { ukDay } from '../../packages/contracts/automation.ts'
import { csv, header } from '../../packages/workflows/ledger.ts'
import { useVisits, field } from './use-visits.ts'
import './quotes.css'
import './visits.css'
import './commerce.css'

type Send = ReturnType<typeof useVisits<Commerce, Result>>['run']
type Section = { data: Commerce; run: Send }
const sections = [
  ['Bookkeeping', BookOpen],
  ['Shopify', Store],
  ['Returns', PackageCheck],
  ['Integrations', Plug],
] as const
export function CommerceDesk({ business }: { business: string }) {
  const { data, busy, error, status, run, refresh, tell, fail } = useVisits<Commerce, Result>(
    commercePath,
    business,
  )
  const [tab, go] = useState('Bookkeeping')
  return (
    <section className="qt card co9" aria-label="Commerce">
      <div className="qt-row">
        <div className="qt-buttons">
          {sections.map(([name, Icon]) => (
            <button
              disabled={busy}
              key={name}
              aria-pressed={tab === name}
              onClick={() => {
                go(name)
                tell('')
                fail('')
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
        <button disabled={busy} onClick={refresh} aria-label="Refresh commerce">
          <RefreshCw />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {status && <small role="status">{status}</small>}
      {data && (
        <fieldset className="visit-fields" disabled={busy}>
          {tab === 'Bookkeeping' ? (
            <Ledger run={run} />
          ) : tab === 'Integrations' ? (
            <Events data={data} run={run} />
          ) : tab === 'Shopify' ? (
            <Shop key={data.shop} data={data} run={run} />
          ) : (
            <Returns data={data} run={run} />
          )}
        </fieldset>
      )}
    </section>
  )
}
function Ledger({ run }: { run: Send }) {
  const today = ukDay(Date.now())
  const [from, start] = useState(today.slice(0, 8) + '01'),
    [to, end] = useState(today),
    [mode, select] = useState('sandbox')
  const [books, set] = useState<Books>(),
    [statement, write] = useState('')
  const [summary, summarise] = useState('')
  function download() {
    if (!books) return
    const url = URL.createObjectURL(new Blob([csv(books)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'desk-' + books.mode + '-' + from + '-' + to + '.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  return (
    <>
      <div>
        <h2>Bookkeeping</h2>
        <small>
          UK accounting dates · recorded transactions only. Fees come from imported statements. No
          exchange rates are applied.
        </small>
      </div>
      <form
        className="co-grid"
        onSubmit={async (e) => {
          e.preventDefault()
          set(undefined)
          set(
            (await run({ op: 'ledger', period: { from, to, mode } }, 'Period loaded.', false))
              ?.books,
          )
        }}
      >
        <label>
          Billing mode
          <select
            value={mode}
            onChange={(e) => {
              select(e.target.value)
              set(undefined)
              write('')
              summarise('')
            }}
          >
            <option value="sandbox">Sandbox</option>
            <option value="live">Live records</option>
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            required
            min="2000-01-01"
            value={from}
            onChange={(e) => {
              start(e.target.value)
              set(undefined)
            }}
          />
        </label>
        <label>
          To
          <input
            type="date"
            required
            min={from}
            value={to}
            onChange={(e) => {
              end(e.target.value)
              set(undefined)
            }}
          />
        </label>
        <button className="primary">Load period</button>
      </form>
      {books && (
        <>
          {books.issues.length > 0 && (
            <div role="alert">
              Check the following before using this export.
              {books.issues.map((v, i) => (
                <p key={i}>{v}</p>
              ))}
            </div>
          )}
          {books.totals.map((g) => (
            <div className="visit-panel qt" key={g.currency}>
              <h3>
                {g.currency} · {books.mode}
              </h3>
              <div className="co-grid">
                {(
                  [
                    ['Invoiced', g.invoiced],
                    ['Payments', g.paid],
                    ['Refunds', g.refunded],
                    ['Imported fees', g.fees],
                    ['Net receipts', g.net],
                  ] as const
                ).map(([k, n]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <strong>{moneyFor(n, g)}</strong>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <div className="qt-row">
            <h3>{books.rows.length} ledger entries</h3>
            <button disabled={!books.rows.length} onClick={download}>
              <Download />
              Download CSV
            </button>
          </div>
          <div className="co-list">
            {books.rows.map((r) => (
              <div className="qt-row" key={r.kind + r.reference}>
                <div>
                  <strong>
                    {r.kind} · {r.number || r.invoice}
                  </strong>
                  <small>
                    {r.date} · {r.reference} · {r.status}
                  </small>
                </div>
                <strong>{moneyFor(r.amount, r)}</strong>
              </div>
            ))}
          </div>
        </>
      )}
      <details className="visit-panel">
        <summary>Match a statement and import fees</summary>
        <form
          className="qt"
          onSubmit={async (e) => {
            e.preventDefault()
            set(undefined)
            summarise('')
            const result = await run(
              { op: 'import', mode, csv: statement },
              'Statement checked.',
              false,
            )
            if (result) {
              write('')
              summarise(result.matched + ' matched · ' + result.added + ' new fees in ' + mode)
            }
          }}
        >
          <small>
            Paste up to 300 rows with this header. Use Payment, Refund or Fee, YYYY-MM-DD, the
            invoice ID from the export, a unique reference and a positive decimal amount such as
            12.50. Payments and refunds must match recorded movements. Only fees are added.
          </small>
          <code>{header}</code>
          <label>
            Statement CSV
            <textarea
              required
              rows={5}
              maxLength={48000}
              value={statement}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <button>Import into {mode}</button>
          <strong>{summary}</strong>
        </form>
      </details>
      <small>
        Open <a href="#invoices">Invoices</a> to choose a new project’s currency and language. Only
        GBP lines offer the existing UK VAT settings. Included tax in the export is an estimate from
        those lines.
      </small>
    </>
  )
}

const admin = (shop: string, id: string) =>
  'https://admin.shopify.com/store/' +
  encodeURIComponent(shop) +
  '/orders/' +
  encodeURIComponent(id)
function Shop({ data, run }: Section) {
  const [order, set] = useState<Order>()
  if (!data.shop)
    return (
      <form
        className="qt visit-panel"
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          e.currentTarget.reset()
          await run(
            { op: 'connect', shop: field(f, 'shop'), token: field(f, 'token') },
            'Verified read-only Shopify access.',
          )
        }}
      >
        <h2>Connect Shopify</h2>
        <small>
          Use the shop prefix from its myshopify.com domain and an Admin API token with read_orders.
          Write scopes are rejected. The token is stored encrypted.
        </small>
        <label>
          Shop prefix
          <input name="shop" placeholder="example-store" required />
        </label>
        <label>
          Read-only access token
          <input name="token" type="password" autoComplete="off" required />
        </label>
        <button className="primary">Verify and connect</button>
      </form>
    )
  return (
    <>
      <div className="qt-row">
        <div>
          <h2>{data.shop}.myshopify.com</h2>
          <small>Read-only · order and delivery lookup</small>
        </div>
        <button
          onClick={() => {
            if (confirm('Remove shop access? Existing cases will remain.'))
              void run({ op: 'disconnect' }, 'Disconnected.')
          }}
        >
          Disconnect
        </button>
      </div>
      <form
        className="co-grid"
        onChange={() => set(undefined)}
        onSubmit={async (e) => {
          e.preventDefault()
          set(undefined)
          const f = new FormData(e.currentTarget)
          set(
            (
              await run(
                { op: 'lookup', person: field(f, 'person'), order: field(f, 'order') },
                'Matched one contact.',
                false,
              )
            )?.order,
          )
        }}
      >
        <label>
          Desk contact
          <select name="person" required>
            <option value="">Choose a buyer</option>
            {data.people
              .filter((p) => p.email)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.email}
                </option>
              ))}
          </select>
        </label>
        <label>
          Shopify order ID
          <input
            name="order"
            required
            inputMode="numeric"
            pattern="[1-9][0-9]{0,18}"
            placeholder="Number from the order URL"
          />
        </label>
        <button className="primary">Look up order</button>
      </form>
      <small>
        Only a unique email match is shown. Verify the buyer’s identity separately before discussing
        delivery.
      </small>
      {order && (
        <div className="co-grid co-top">
          <div className="qt visit-panel">
            <div className="qt-row">
              <h3>{order.number}</h3>
              <a href={admin(order.shop, order.order)} rel="noreferrer" target="_blank">
                Original order ↗
              </a>
            </div>
            <strong>
              {order.cancelled ? 'Cancelled · ' : ''}
              {order.payment} · {order.status}
            </strong>
            {order.items.map((i) => (
              <div key={i.id}>
                {i.quantity} × {i.name}
              </div>
            ))}
            <h3>Delivery</h3>
            {!order.shipments.length && <small>No shipment reported.</small>}
            {order.shipments.map((s, i) => (
              <div key={i}>
                {s.status} {s.delivered && '· ' + ukDay(Date.parse(s.delivered))}
                <small>{s.tracking.join(' · ')}</small>
              </div>
            ))}
          </div>
          <form
            className="qt visit-panel"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              if (
                await run(
                  { op: 'return', id: order.id, ...Object.fromEntries(f) },
                  'Case recorded. Check Returns for the next step.',
                )
              )
                set(undefined)
            }}
          >
            <h3>Return or exchange</h3>
            <label>
              Product
              <select name="line" required>
                {order.items.map((i) => (
                  <option key={i.id} value={i.id} disabled={!i.quantity}>
                    {i.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Request
              <select name="kind">
                <option>Return</option>
                <option>Exchange</option>
              </select>
            </label>
            <label>
              Reason
              <input name="reason" required maxLength={250} />
            </label>
            <label>
              Evidence or ticket reference
              <textarea name="evidence" required maxLength={1000} />
            </label>
            <button>Create case for review</button>
            <small>One case per order line. No refund or shop change.</small>
          </form>
        </div>
      )}
    </>
  )
}
function Returns({ data, run }: Section) {
  return (
    <>
      <div>
        <h2>Returns and exchanges</h2>
        <small>
          These are internal decisions. Confirm any remedy separately with the customer and the
          shop.
        </small>
      </div>
      {data.shop && (
        <details className="visit-panel">
          <summary>
            {data.policy ? 'Edit' : 'Set'} return policy · {data.shop}
          </summary>
          <form
            key={JSON.stringify(data.policy)}
            className="qt"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              await run(
                {
                  op: 'policy',
                  policy: {
                    days: Number(field(f, 'days')),
                    until: field(f, 'until'),
                    instruction: field(f, 'instruction'),
                  },
                },
                'Policy saved for new cases.',
              )
            }}
          >
            <div className="co-grid">
              <label>
                Days after delivery
                <input
                  name="days"
                  required
                  type="number"
                  min="1"
                  max="365"
                  defaultValue={data.policy?.days}
                />
              </label>
              <label>
                Policy valid through
                <input
                  type="date"
                  required
                  name="until"
                  min={ukDay(Date.now())}
                  defaultValue={data.policy?.until}
                />
              </label>
            </div>
            <label>
              Suggested next step
              <textarea
                required
                name="instruction"
                minLength={5}
                maxLength={1000}
                defaultValue={data.policy?.instruction}
              />
            </label>
            <button>Save policy</button>
          </form>
        </details>
      )}
      {!data.cases.length && <p>No cases yet. Open a verified order under Shopify to start one.</p>}
      {data.cases.map((c) => (
        <article className="qt visit-panel" key={c.id}>
          <div className="qt-row">
            <h3>
              {c.kind} · {c.product}
            </h3>
            <a href={admin(c.shop, c.order)} target="_blank" rel="noreferrer">
              {c.shop} · {c.number} ↗
            </a>
          </div>
          <div>
            {c.reason}
            <small>Evidence · {c.evidence}</small>
          </div>
          <p>{c.advice}</p>
          <strong>
            {c.decision} · {c.note || 'Owner review required'}
          </strong>
          {['Pending', 'More information'].includes(c.decision) && (
            <form
              className="co-grid"
              key={c.version}
              onSubmit={async (e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                await run(
                  { op: 'decide', id: c.id, version: c.version, ...Object.fromEntries(f) },
                  'Internal decision recorded.',
                )
              }}
            >
              <label>
                Decision
                <select required name="outcome">
                  <option value="">Choose</option>
                  <option>More information</option>
                  <option>Approved</option>
                  <option>Declined</option>
                </select>
              </label>
              <label>
                Decision notes
                <input name="note" required maxLength={250} />
              </label>
              <button>Record decision</button>
            </form>
          )}
        </article>
      ))}
    </>
  )
}

function Events({ data, run }: Section) {
  const [credentials, save] = useState<Result>()
  const [push, choose] = useState(false)
  return (
    <>
      <div>
        <h2>Event subscriptions</h2>
        <small>
          Subscribe to future changes for this business. Customer events contain names and email
          addresses. Task events contain task text, due dates and completion status.
        </small>
      </div>
      {credentials ? (
        <div className="qt visit-panel">
          <strong>Save these credentials now. They are shown once.</strong>
          {credentials.token && (
            <label>
              API token
              <input
                readOnly
                type="password"
                value={credentials.token}
                onFocus={(e) => e.target.select()}
              />
            </label>
          )}
          <label>
            Signing key
            <input
              readOnly
              type="password"
              value={credentials.signing}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button onClick={() => save(undefined)}>Dismiss credentials</button>
        </div>
      ) : (
        <form
          className="qt visit-panel"
          onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const result = await run(
              {
                op: 'subscribe',
                name: field(f, 'name'),
                url: push ? field(f, 'url') : null,
                scopes: f.getAll('scope') as Scope[],
              },
              'Subscription created.',
            )
            if (result) save(result)
          }}
        >
          <div className="co-grid">
            <label>
              Connection name
              <input required name="name" maxLength={250} placeholder="Customer follow-up" />
            </label>
            <label>
              Delivery
              <select
                value={push ? 'push' : 'pull'}
                onChange={(e) => choose(e.target.value === 'push')}
              >
                <option value="pull">Signed pull API</option>
                <option value="push">Make or n8n Cloud webhook</option>
              </select>
            </label>
          </div>
          {push ? (
            <label>
              Production webhook URL
              <input type="password" name="url" autoComplete="off" required />
              <small>
                HTTPS endpoints on Make or n8n Cloud only. Test webhooks and redirects are disabled.
              </small>
            </label>
          ) : (
            <small>
              POST {location.origin + feedPath} · Bearer token · next and ack operations
            </small>
          )}
          <div className="qt-buttons">
            <label className="qt-check">
              <input type="checkbox" name="scope" value="customer" />
              Customers
            </label>
            <label className="qt-check">
              <input type="checkbox" name="scope" value="task" />
              Tasks
            </label>
          </div>
          <label className="qt-check">
            <input type="checkbox" required />I authorise sharing the selected records with this
            integration.
          </label>
          <button className="primary">Create subscription</button>
        </form>
      )}
      {data.subscriptions.map((s) => (
        <div key={s.id} className="qt-row visit-panel">
          <div>
            <strong>{s.name}</strong>
            <small>
              {s.revoked ? 'Revoked' : s.host} · {s.scopes.join(' · ')}
            </small>
          </div>
          {!s.revoked && (
            <button
              onClick={async () => {
                if (
                  confirm('Revoke this subscription immediately?') &&
                  (await run({ op: 'revoke', id: s.id }, 'Access revoked.')) &&
                  s.id === credentials?.id
                )
                  save(undefined)
              }}
            >
              Revoke
            </button>
          )}
        </div>
      ))}
      <h3>Delivery history</h3>
      <small>
        Latest 150 events over 30 days. Deduplicate by event ID. Three delivery attempts and one
        manual replay are allowed.
      </small>
      <div className="co-list">
        {data.history.map((h) => (
          <div className="qt-row" key={h.id}>
            <div>
              <strong>
                {h.type} · {data.subscriptions.find((s) => s.id === h.subscription)?.name}
              </strong>
              <small>
                {new Date(h.at).toLocaleString('en-GB')} · {h.id}
              </small>
            </div>
            <strong>
              {h.state} · {h.attempts} attempts
            </strong>
            {h.state === 'Failed' && !h.replayed && (
              <button onClick={() => void run({ op: 'retry', id: h.id }, 'Queued once.')}>
                Replay once
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
