import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus, FileText, Copy, RefreshCw } from 'lucide-react'
import { businessFetch, activeBusiness } from './business.ts'
import {
  quotesPath,
  maximum,
  total,
  type OwnerQuote,
  type QuoteBoard,
  type Suggestion,
  type Selection,
} from '../../packages/contracts/quotes.ts'
import { gbp, parsePounds } from '../../packages/contracts/billing.ts'
import { reminderDate } from '../../packages/contracts/sales.ts'
import { Paper } from './quote-paper.tsx'

async function request(body?: object) {
  const res = await businessFetch(quotesPath, {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: { 'x-desk': '1', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error || 'Refresh and try again.')
  return data
}
type Send = (body: object, done?: (value: Suggestion & { id: string }) => void) => void
export default function Quotes({ back }: { back: () => void }) {
  const client = useQueryClient()
  const [selected, choose] = useState(''),
    [edit, editor] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  const q = useQuery<QuoteBoard>({
    queryKey: ['desk', 'quotes', activeBusiness],
    queryFn: () => request(),
    retry: false,
    gcTime: 0,
  })
  const data = q.data
  const send: Send = async (body, done) => {
    if (busy) return
    wait(true)
    fail('')
    try {
      const value = await request(body)
      if (!value.engine) {
        await q.refetch()
        for (const key of ['agent', 'performance', 'shared', 'billing'])
          void client.invalidateQueries({ queryKey: ['desk', key] })
      }
      done?.(value)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  const current = data?.quotes.filter((x) => x.current) ?? []
  const quote = data?.quotes.find((x) => key(x) === selected) ?? (!edit ? current[0] : undefined)
  function select(value: string, editing = false) {
    choose(value)
    editor(editing)
    fail('')
  }
  return (
    <section className="qt" aria-label="Quotes">
      <div className="qt-row">
        <div>
          <h2>Quotes</h2>
          <small>{data?.brand} · GBP · UK dates</small>
        </div>
        <div className="qt-buttons">
          <button onClick={back}>
            <ArrowLeft /> Sales
          </button>
          <button onClick={() => void q.refetch()}>
            <RefreshCw />
            Refresh
          </button>
          <button className="primary" onClick={() => select('', true)}>
            <Plus />
            New quote
          </button>
        </div>
      </div>
      {(error || q.error) && <p role="alert">{error || q.error?.message}</p>}
      {busy && <p role="status">Working…</p>}
      {data && !q.error ? (
        <fieldset disabled={busy} className="qt-layout">
          <section className="card qt-side">
            <h3>Recent quotes · {current.length}</h3>
            {current.map((c) => (
              <button key={c.id} aria-pressed={quote?.id === c.id} onClick={() => select(key(c))}>
                <small>
                  {c.ref} · v{c.version} · {c.status}
                </small>
                <strong>{c.title}</strong>
                <span>
                  {c.input.recipient} · {gbp(total(c.lines, c.selected))}
                </span>
              </button>
            ))}
            {!current.length && <p>Choose New quote to prepare your first offer.</p>}
          </section>
          {edit ? (
            <Editor
              key={quote ? key(quote) : 'new'}
              prior={quote}
              data={data}
              send={send}
              cancel={() => select(quote ? key(quote) : '')}
              saved={(id) => select(id + ':' + ((quote?.version ?? 0) + 1))}
            />
          ) : quote ? (
            <Review
              key={key(quote) + quote.status}
              quote={quote}
              history={data.quotes.filter((c) => c.id === quote.id)}
              select={select}
              send={send}
            />
          ) : (
            <div className="card">
              <FileText />
              <h3>Prepare a quote</h3>
              <p>
                Choose fixed-price services, review a draft and share a private link when you are
                ready.
              </p>
            </div>
          )}
        </fieldset>
      ) : (
        q.isPending && <p>Loading quotes…</p>
      )}
    </section>
  )
}
const key = (q: OwnerQuote) => q.id + ':' + q.version
function Review({
  quote: q,
  history,
  select,
  send,
}: {
  quote: OwnerQuote
  history: OwnerQuote[]
  select: (key: string, edit?: boolean) => void
  send: Send
}) {
  const [ok, confirm] = useState(false),
    [notice, tell] = useState('')
  const base = { id: q.id, version: q.version }
  const link = location.origin + '/quote.html#' + q.token
  return (
    <div className="qt-stack">
      <section className="card qt-stack">
        <div className="qt-row">
          <strong>
            {q.status} · {q.input.email}
          </strong>
          <label>
            Version history
            <select value={key(q)} onChange={(e) => select(e.target.value)}>
              {history.map((item) => (
                <option key={key(item)} value={key(item)}>
                  v{item.version} · {item.status} ·{' '}
                  {new Date(item.created).toLocaleDateString('en-GB')}
                </option>
              ))}
            </select>
          </label>
        </div>
        {q.signed && (
          <p>
            {q.status} by {q.signed} ·{' '}
            {new Date(q.decided!).toLocaleString('en-GB', { timeZone: 'Europe/London' })} UK
          </p>
        )}
        {q.balance !== null && (
          <p>
            {q.invoiceState} · {gbp(q.balance)} outstanding on project · See Invoices
          </p>
        )}
        {q.current && q.status === 'Draft' && (
          <>
            <p>
              Check the recipient, scope and optional extras. Maximum total {gbp(maximum(q.lines))}.{' '}
              {q.deposit &&
                'Acceptance requests a ' +
                  q.deposit.mode +
                  ' deposit invoice for ' +
                  gbp(q.deposit.amount) +
                  '.'}
            </p>
            <label className="qt-check">
              <input type="checkbox" checked={ok} onChange={(e) => confirm(e.target.checked)} />I
              approve this version
              {q.deposit?.mode === 'live' ? ' and authorise the live Stripe deposit invoice' : ''}.
            </label>
            <button
              className="primary"
              disabled={!ok}
              onClick={() =>
                send({
                  ...base,
                  op: 'approve',
                  maximum: maximum(q.lines),
                  confirmLive: ok && q.deposit?.mode === 'live',
                })
              }
            >
              Approve and create link
            </button>
          </>
        )}
        {q.token && (
          <>
            <p>
              Anyone with this private link can respond until expiry. Share it only with the
              intended customer.
            </p>
            <div className="qt-buttons">
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link)
                    tell('Link copied.')
                  } catch {
                    tell('Select and copy the private link below.')
                  }
                }}
              >
                <Copy />
                Copy private link
              </button>
              <a href={link} target="_blank" rel="noreferrer">
                Open client page ↗
              </a>
            </div>
            {notice && <p role="status">{notice}</p>}
            {notice.startsWith('Select') && (
              <input
                readOnly
                aria-label="Private link"
                value={link}
                onFocus={(e) => e.target.select()}
              />
            )}
          </>
        )}
        {q.current && q.status !== 'Accepted' && (
          <div className="qt-buttons">
            <button onClick={() => select(key(q), true)}>Revise quote</button>
            {['Draft', 'Approved', 'Expired'].includes(q.status) && (
              <button
                onClick={() => {
                  if (window.confirm('Withdraw this version and disable its link?'))
                    send({ ...base, op: 'withdraw' })
                }}
              >
                Withdraw
              </button>
            )}
          </div>
        )}
      </section>
      <Paper quote={q} chosen={q.selected} />
    </div>
  )
}
function Editor({
  prior,
  data,
  send,
  cancel,
  saved,
}: {
  prior: OwnerQuote | undefined
  data: QuoteBoard
  send: Send
  cancel: () => void
  saved: (id: string) => void
}) {
  const initial = prior?.input
  const [lines, set] = useState<Selection[]>(initial?.lines ?? []),
    [scope, write] = useState(initial?.scope ?? ''),
    [brief, type] = useState(''),
    [proposal, suggest] = useState<Suggestion>(),
    [source, link] = useState(initial?.source ?? ''),
    [name, recipient] = useState(initial?.recipient ?? ''),
    [email, address] = useState(initial?.email ?? ''),
    [client, select] = useState(
      initial?.deposit ? initial.deposit.mode + ':' + initial.deposit.client : '',
    ),
    [issue, fail] = useState('')
  const billing = data.clients.find((c) => c.mode + ':' + c.id === client)
  const priced = lines.map((l) => ({
    ...l,
    name: '',
    unit: data.offers.find((o) => o.id === l.product)?.unit ?? 0,
  }))
  const fixed = data.pricing === 'catalogue'
  function update(index: number, patch: Partial<Selection>) {
    set(lines.map((l, i) => (index === i ? { ...l, ...patch } : l)))
  }
  function match(ai: boolean) {
    send({ op: 'suggest', source: source || null, brief, ai }, (s) => suggest(s))
  }
  return (
    <form
      className="card qt-stack"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        if (!lines.length || lines.some((l) => !l.product) || (client && !billing)) {
          fail('Check the selected services and billing customer.')
          return
        }
        fail('')
        const input = {
          title: f.get('title'),
          expires: f.get('expires'),
          recipient: name,
          email,
          source: source || null,
          scope,
          lines,
          deposit: billing
            ? {
                mode: billing.mode,
                amount: parsePounds(String(f.get('deposit'))),
                client: billing.id,
              }
            : null,
        }
        send(
          {
            op: 'save',
            previous: prior ? { id: prior.id, version: prior.version } : null,
            catalogue: data.catalogue,
            input,
          },
          (result) => saved(result.id),
        )
      }}
    >
      <h3>{prior ? 'Revise ' + prior.ref + ' · v' + (prior.version + 1) : 'New quote'}</h3>
      {prior && <p>Saving a revision immediately retires the previous link.</p>}
      <label>
        Opportunity
        <select
          value={source}
          onChange={(e) => {
            const v = e.target.value
            link(v)
            const s = data.sources.find((o) => o.id === v)
            if (s && !client) {
              recipient(s.name)
              address(s.email.includes('@') ? s.email : '')
            }
          }}
        >
          <option value="">Standalone quote</option>
          {data.sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} · {s.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Quote title
        <input required name="title" maxLength={120} defaultValue={initial?.title} />
      </label>
      <label>
        Deposit customer
        <select
          value={client}
          onChange={(e) => {
            const v = e.target.value
            select(v)
            const c = data.clients.find((c) => c.mode + ':' + c.id === v)
            if (c) {
              recipient(c.name)
              address(c.email)
            }
          }}
        >
          <option value="">No Stripe deposit</option>
          {data.clients.map((c) => (
            <option key={c.mode + c.id} value={c.mode + ':' + c.id}>
              {c.mode} · {c.name} · {c.email}
            </option>
          ))}
        </select>
      </label>
      {billing ? (
        <label>
          Deposit in GBP · {billing.mode}
          <input
            name="deposit"
            required
            type="number"
            min="0.30"
            step="0.01"
            defaultValue={initial?.deposit ? initial.deposit.amount / 100 : ''}
          />
        </label>
      ) : (
        <small>For a deposit, add a customer in Invoices first.</small>
      )}
      <div className="qt-pair">
        <label>
          Customer name
          <input
            value={name}
            readOnly={!!billing}
            required
            maxLength={120}
            onChange={(e) => recipient(e.target.value)}
          />
        </label>
        <label>
          Customer email
          <input
            type="email"
            value={email}
            readOnly={!!billing}
            required
            onChange={(e) => address(e.target.value)}
          />
        </label>
      </div>
      <label>
        Valid through (UK)
        <input
          name="expires"
          type="date"
          required
          defaultValue={initial?.expires ?? reminderDate(new Date().toISOString(), 14)}
        />
      </label>
      <details>
        <summary>Sales and quote assistant</summary>
        <div className="qt-stack">
          <label>
            Customer request
            <textarea
              rows={3}
              maxLength={4000}
              value={brief}
              onChange={(e) => {
                type(e.target.value)
                suggest(undefined)
              }}
            />
          </label>
          <small>
            Catalogue matching runs locally. AI drafting shares the masked request with the
            configured provider.
          </small>
          <div className="qt-buttons">
            <button type="button" disabled={!brief.trim()} onClick={() => match(false)}>
              Match catalogue
            </button>
            <button type="button" disabled={!brief.trim()} onClick={() => match(true)}>
              Ask sales agent
            </button>
          </div>
          {proposal && (
            <>
              <strong>{proposal.engine}</strong>
              <p>{proposal.scope}</p>
              {proposal.lines.map((l) => {
                const o = data.offers.find((x) => x.id === l.product)
                return o ? (
                  <span key={o.id}>
                    {l.optional ? 'Optional · ' : ''}
                    {o.name} · {gbp(o.unit)}
                  </span>
                ) : null
              })}
              {!!proposal.missing.length && (
                <p>Check before approval · {proposal.missing.join(', ')}</p>
              )}
              <button
                type="button"
                disabled={!proposal.scope}
                onClick={() => {
                  write(proposal.scope)
                  set(proposal.lines)
                }}
              >
                Replace scope and lines
              </button>
            </>
          )}
        </div>
      </details>
      <label>
        Scope of work
        <textarea
          required
          maxLength={2500}
          rows={4}
          value={scope}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <h3>Services and extras</h3>
      {!data.offers.length && (
        <p role="alert">
          Enable pricing in Sales preferences and set fixed GBP prices in Skills before drafting a
          quote.
        </p>
      )}
      {lines.map((l, i) => (
        <div key={i} className="qt-line">
          <label>
            Service {i + 1}
            <select
              value={l.product}
              required
              onChange={(e) => update(i, { product: e.target.value })}
            >
              <option value="">Choose service</option>
              {data.offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {gbp(o.unit)}
                </option>
              ))}
            </select>
          </label>
          <div className="qt-buttons">
            <label>
              Units
              <input
                type="number"
                min={1}
                max={fixed ? 1 : 9999}
                required
                readOnly={fixed}
                value={l.quantity || ''}
                onChange={(e) => update(i, { quantity: Number(e.target.value) })}
              />
            </label>
            <label className="qt-check">
              <input
                type="checkbox"
                checked={l.optional}
                onChange={(e) => update(i, { optional: e.target.checked })}
              />
              Optional extra
            </label>
            <button type="button" onClick={() => set(lines.filter((_, j) => i !== j))}>
              Remove
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        disabled={lines.length >= Math.min(20, data.offers.length)}
        onClick={() => set([...lines, { product: '', quantity: 1, optional: false }])}
      >
        Add service
      </button>
      <strong>
        Base {gbp(total(priced, []))} · With extras {gbp(maximum(priced))}
      </strong>
      {issue && <p role="alert">{issue}</p>}
      <div className="qt-buttons">
        <button className="primary" disabled={!lines.length}>
          Save for review
        </button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
