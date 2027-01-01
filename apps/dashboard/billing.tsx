import {
  byCurrency,
  moneyFor,
  code,
  currencies,
  languages,
  languageNames,
  type Currency,
  type Language,
} from '../../packages/contracts/region.ts'
import { useState, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  CreditCard,
  ReceiptText,
  CheckCircle2,
  Clock,
  RotateCcw,
  RefreshCw,
  Plus,
  Settings2,
  ArrowUpRight,
  AlertCircle,
  Copy,
  Download,
  Send,
  Trash2,
} from 'lucide-react'
import { api } from './agent.tsx'
import { activeBusiness, live } from './business.ts'
import {
  parsePounds,
  state,
  progress,
  totals,
  validBill,
  type Bill,
  type Board,
  type Command,
  type Mode,
  type Project,
} from '../../packages/contracts/billing.ts'
import type { Opportunity, SalesData } from '../../packages/contracts/sales.ts'
import './billing.css'

type Run = (action: Command) => Promise<boolean>
const uid = () => crypto.randomUUID()
const date = (d: number | string | null, lang: Language = 'en-GB') =>
  d
    ? new Date(d).toLocaleDateString(lang, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Europe/London',
      })
    : '—'
export default function Billing({ source, clear }: { source: string; clear: () => void }) {
  const [mode, setMode] = useState<Mode>('sandbox')
  const [busy, block] = useState(false)
  return (
    <section className="billing">
      <div className="bill-head">
        <h1>
          <ReceiptText /> Invoices &amp; payments
        </h1>
        <div className="bill-switch" role="group" aria-label="Stripe mode">
          {(['sandbox', 'live'] as const).map((v) => (
            <button key={v} disabled={busy} aria-pressed={mode === v} onClick={() => setMode(v)}>
              {v === 'live' ? 'Live' : 'Sandbox'}
            </button>
          ))}
        </div>
      </div>
      {!live ? (
        <article className="card">
          Stripe is available on an active HTTPS installation with owner sign-in.
        </article>
      ) : (
        <Workspace key={mode} {...{ mode, source, clear, busy, block }} />
      )}
    </section>
  )
}
function Workspace({
  mode,
  source,
  clear,
  busy,
  block,
}: {
  mode: Mode
  source: string
  clear: () => void
  busy: boolean
  block: (v: boolean) => void
}) {
  const path = 'billing/' + mode
  const board = useQuery({
    queryKey: ['desk', activeBusiness, path],
    queryFn: () => api<Board>(path),
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  })
  const data = board.data
  const [error, warn] = useState(''),
    [notice, note] = useState(''),
    [settings, configure] = useState(false)
  const [tab, select] = useState('Invoices'),
    [form, edit] = useState(''),
    [filter, choose] = useState(''),
    [query, search] = useState('')
  const [project, setProject] = useState(''),
    [client, setClient] = useState(''),
    [deal, setDeal] = useState<Opportunity>()
  const sales = useQuery({
    queryKey: ['desk', 'billing-deals', activeBusiness],
    queryFn: () => api<SalesData>('sales'),
    enabled: !!source && !!data?.connected,
    retry: false,
    gcTime: 0,
  })
  const pending = useRef(false)
  useEffect(() => {
    if (!source || !sales.data || !data?.connected) return
    const linked = data.projects.find((p) => p.source === source)
    const opportunity = sales.data.deals.find((d) => d.id === source)
    if (linked) {
      setProject(linked.id)
      edit('invoice')
    } else if (opportunity) {
      setDeal(opportunity)
      const known = data.clients.find((c) => c.email === opportunity.address.toLowerCase())
      if (known) setClient(known.id)
      edit(known ? 'project' : 'client')
    } else warn('This opportunity is no longer available.')
    clear()
  }, [source, sales.data, data, clear])
  async function run(action: Command) {
    if (pending.current) return false
    pending.current = true
    block(true)
    warn('')
    note('')
    try {
      await api(path, action)
      const fresh = await board.refetch()
      if (!fresh.data || fresh.isError) {
        warn('Request accepted. Refresh the list before continuing.')
        return false
      }
      note(
        {
          connect: 'Connection and webhook verified.',
          test: 'Connection and webhook verified.',
          disconnect: 'Disconnected. Invoice history retained.',
          client: 'Customer linked.',
          project: 'Project created.',
          invoice: 'Invoice created. Review it before sharing.',
          send: 'Stripe accepted the email request.',
          void: 'Invoice voided.',
          refund: 'Refund submitted.',
          start: 'Project started.',
          complete: 'Project completed.',
          sync: 'Synced with Stripe.',
          retry: 'Invoice refreshed.',
        }[action.op],
      )
      if (action.op === 'connect') configure(false)
      if (action.op === 'disconnect') {
        edit('')
        setDeal(undefined)
      }
      if (action.op === 'client') {
        setClient(action.id)
        edit('project')
      }
      if (action.op === 'project') {
        setProject(action.id)
        setDeal(undefined)
        edit('invoice')
      }
      if (action.op === 'invoice') {
        edit('')
        select('Invoices')
        choose('')
        search('')
      }
      return true
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Check Stripe before retrying.')
      await board.refetch()
      return false
    } finally {
      pending.current = false
      block(false)
    }
  }
  if (!data)
    return (
      <article className="card">
        {board.isError ? (
          <p role="alert">
            Unable to load billing. <button onClick={() => void board.refetch()}>Retry</button>
          </p>
        ) : (
          'Opening invoices…'
        )}
      </article>
    )
  const groups = byCurrency(data.bills)
  const clientFor = (p?: Project) => data.clients.find((c) => c.id === p?.client)
  const projectFor = (b: Bill) => data.projects.find((p) => p.id === b.project)
  const invoices = data.bills.filter((b) => {
    const p = projectFor(b),
      c = clientFor(p)
    return (
      (!filter || p?.client === filter) &&
      [b.number, b.description, b.type, p?.name, c?.name, c?.email, state(b)]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase())
    )
  })
  function start(kind: string, id = '') {
    setDeal(undefined)
    setClient(kind === 'project' ? id : '')
    setProject(kind === 'invoice' ? id : '')
    edit(kind)
    warn('')
    note('')
  }
  const connected = data.connected
  return (
    <>
      <div className="bill-head">
        <span className={'bill-mode ' + mode}>
          {mode === 'sandbox'
            ? 'Sandbox · No real payments or emails'
            : 'Live · Real invoices and payments'}
        </span>
        <div className="bill-actions">
          <button disabled={busy} onClick={() => void board.refetch()}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button aria-expanded={settings || !connected} onClick={() => configure(!settings)}>
            <Settings2 size={16} /> Stripe settings
          </button>
        </div>
      </div>
      {(error || board.isError || sales.isError) && (
        <p role="alert">{error || 'Data unavailable. Refresh before taking action.'}</p>
      )}
      {notice && <p role="status">{notice}</p>}
      <fieldset disabled={busy || board.isError} aria-busy={busy}>
        {(settings || !connected) && <Connection {...{ data, run }} />}
        {groups.map((g) => {
          const figures = totals(g.rows)
          return (
            <div className="bill-stats" key={g.currency}>
              {(
                [
                  ['Net payments', figures.paid, CheckCircle2],
                  ['Outstanding', figures.outstanding, Clock],
                  ['Overdue', figures.overdue, AlertCircle],
                  ['Refunds', figures.refunds, RotateCcw],
                ] as const
              ).map(([name, value, Icon]) => (
                <article className="card" key={name}>
                  <span>
                    <Icon size={17} />
                    {name}
                  </span>
                  <strong>{moneyFor(value, g)}</strong>
                </article>
              ))}
            </div>
          )
        })}
        <small>
          All Desk invoices in this mode · Payments less refunds, before fees. Outstanding includes
          overdue amounts.
        </small>
        <div className="bill-head">
          <div className="bill-actions">
            {['Invoices', 'Clients', 'Projects'].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                onClick={() => {
                  select(t)
                  edit('')
                  choose('')
                  search('')
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {connected && (
            <div className="bill-actions">
              <button onClick={() => start('client')}>New client</button>
              <button onClick={() => start(data.clients.length ? 'project' : 'client')}>
                New project
              </button>
              <button
                className="primary"
                onClick={() =>
                  start(
                    data.projects.length ? 'invoice' : data.clients.length ? 'project' : 'client',
                  )
                }
              >
                <Plus size={16} />
                New invoice
              </button>
            </div>
          )}
        </div>
        {form && connected && (
          <article className="card bill-panel" key={form + project + client}>
            <div className="bill-head">
              <h2>
                {form === 'invoice'
                  ? 'Create invoice'
                  : form === 'project'
                    ? 'Accepted project'
                    : 'Link a customer'}
              </h2>
              <button onClick={() => edit('')}>Cancel</button>
            </div>
            {deal && <p>From Sales · {deal.subject}</p>}
            {form === 'client' ? (
              <CustomerForm run={run} deal={deal} />
            ) : form === 'project' ? (
              <ProjectForm run={run} data={data} customer={client} deal={deal} />
            ) : (
              <InvoiceForm run={run} data={data} id={project} />
            )}
          </article>
        )}
        {tab === 'Invoices' ? (
          <>
            <div className="bill-fields">
              <input
                aria-label="Search invoices"
                type="search"
                placeholder="Search invoices, status or client"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <select
                aria-label="Client filter"
                value={filter}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">All clients</option>
                {data.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {!invoices.length && (
              <div className="card uw-empty">
                <ReceiptText />
                <p>
                  {query || filter
                    ? 'No matching invoices.'
                    : connected
                      ? 'Create your first invoice from a project or a sales quotation.'
                      : 'Connect Stripe to start invoicing.'}
                </p>
              </div>
            )}
            {invoices.map((b) => {
              const p = projectFor(b),
                c = clientFor(p)
              if (!p || !c) return null
              const status = state(b)
              return (
                <details key={b.id} className="card bill-row">
                  <summary>
                    <div className="bill-head">
                      <span className="bill-kind" data-status={status}>
                        {status}
                      </span>
                      <small>
                        {b.number || 'Draft'} · Due {date(b.due, b.language)}
                      </small>
                    </div>
                    <div className="bill-head">
                      <strong>
                        {c.name} · {b.type}
                      </strong>
                      <strong>{moneyFor(b.amount, b)}</strong>
                    </div>
                    <span>
                      {p.name} · {b.description}
                    </span>
                    {b.error && (
                      <p role="alert">Not up to date. Check Stripe and refresh before sharing.</p>
                    )}
                  </summary>
                  <div className="bill-detail">
                    <p>
                      {c.email} · Created {date(b.created, b.language)} · Last checked{' '}
                      {date(b.checked, b.language)}
                    </p>
                    {b.lines?.map((l, i) => (
                      <p key={i}>
                        {l.name} · {l.quantity} × {moneyFor(l.unit, b)}{' '}
                        {l.vat !== 'none' && 'including ' + l.vat + '% VAT'}
                      </p>
                    ))}
                    <p>
                      Paid {moneyFor(b.paid, b)}{' '}
                      {b.paidAt ? 'on ' + date(b.paidAt, b.language) : ''} · Refunded{' '}
                      {moneyFor(b.refunded, b)} · Due{' '}
                      {moneyFor(b.status === 'open' ? b.remaining : 0, b)}
                    </p>
                    <div className="bill-actions">
                      {connected && (
                        <button
                          onClick={() =>
                            void run({ op: b.status === 'draft' ? 'retry' : 'sync', id: b.id })
                          }
                        >
                          <RefreshCw size={14} />
                          {b.status === 'draft' ? 'Retry invoice' : 'Sync'}
                        </button>
                      )}
                      {b.pdf && (
                        <a href={b.pdf} target="_blank" rel="noreferrer">
                          <Download size={15} />
                          Invoice PDF
                        </a>
                      )}
                      {b.link && (
                        <a href={b.link} target="_blank" rel="noreferrer">
                          View in Stripe <ArrowUpRight size={15} />
                        </a>
                      )}
                      {connected && !b.error && b.status === 'open' && b.link && (
                        <button
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(b.link)
                              note('Payment link copied.')
                            } catch {
                              warn('Open the Stripe page and copy its address.')
                            }
                          }}
                        >
                          <Copy size={15} />
                          Copy payment link
                        </button>
                      )}
                      {connected &&
                        !b.error &&
                        (['send', 'void', 'refund'] as const)
                          .filter((op) =>
                            op === 'refund'
                              ? b.status === 'paid' &&
                                !b.refunded &&
                                !b.refundPending &&
                                b.charges.length === 1
                              : b.status === 'open' && (op === 'send' ? mode === 'live' : !b.paid),
                          )
                          .map((op) => {
                            const label =
                              op === 'send'
                                ? b.sent
                                  ? 'Resend invoice'
                                  : 'Send invoice'
                                : op === 'void'
                                  ? 'Void invoice'
                                  : 'Refund in full'
                            return (
                              <button
                                key={op}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      label +
                                        ' · ' +
                                        b.number +
                                        ' · ' +
                                        moneyFor(b.amount, b) +
                                        ' · ' +
                                        c.email +
                                        '?\n' +
                                        (op === 'send'
                                          ? 'Stripe will email the payment link.'
                                          : op === 'void'
                                            ? 'The payment link will stop working.'
                                            : 'The payment will be returned to its original payment method.'),
                                    )
                                  )
                                    void run({
                                      op,
                                      id: b.id,
                                      amount: b.amount,
                                      confirm: c.email,
                                      request: uid(),
                                    })
                                }}
                              >
                                {op === 'send' && <Send size={14} />}
                                {label}
                              </button>
                            )
                          })}
                    </div>
                  </div>
                </details>
              )
            })}
          </>
        ) : tab === 'Clients' ? (
          <>
            {!data.clients.length && <p>No customers linked yet.</p>}
            {data.clients.map((c) => {
              const breakdown = byCurrency(data.bills.filter((b) => projectFor(b)?.client === c.id))
              return (
                <article className="card bill-panel" key={c.id}>
                  <h3>{c.name}</h3>
                  <p>
                    {c.email} · {c.stripe}
                  </p>
                  {breakdown.map((g) => {
                    const t = totals(g.rows)
                    return (
                      <p key={g.currency}>
                        Net payments {moneyFor(t.paid, g)} · Outstanding{' '}
                        {moneyFor(t.outstanding, g)} · Refunded {moneyFor(t.refunds, g)}
                      </p>
                    )
                  })}
                  <div className="bill-actions">
                    <button
                      onClick={() => {
                        choose(c.id)
                        select('Invoices')
                        edit('')
                      }}
                    >
                      Payment history
                    </button>
                    {connected && (
                      <>
                        <button onClick={() => void run({ op: 'sync', id: c.id })}>
                          Sync customer
                        </button>
                        <button onClick={() => start('project', c.id)}>New project</button>
                      </>
                    )}
                  </div>
                </article>
              )
            })}
          </>
        ) : (
          <>
            {!data.projects.length && <p>No accepted projects yet.</p>}
            {data.projects.map((p) => {
              const info = progress(p, data.bills)
              return (
                <article key={p.id} className="card bill-panel">
                  <div className="bill-head">
                    <h3>{p.name}</h3>
                    <span className="bill-kind">{info.stage}</span>
                  </div>
                  <p>
                    {clientFor(p)?.name} · Agreed {moneyFor(p.total, p)} · Paid{' '}
                    {moneyFor(info.paid, p)} · Remaining {moneyFor(info.remaining, p)} · Unbilled{' '}
                    {moneyFor(info.unbilled, p)}
                  </p>
                  <progress
                    max={p.total}
                    value={Math.max(info.paid, 0)}
                    aria-label="Project payments"
                  />
                  {connected && (
                    <div className="bill-actions">
                      {info.unbilled > 0 && (
                        <button onClick={() => start('invoice', p.id)}>Create invoice</button>
                      )}
                      {p.stage === 'Accepted' && (
                        <button
                          disabled={
                            !!info.deposit &&
                            (info.deposit.status !== 'paid' ||
                              !!info.deposit.refunded ||
                              info.deposit.refundPending)
                          }
                          onClick={() => void run({ op: 'start', id: p.id })}
                        >
                          Start project
                        </button>
                      )}
                      {p.stage !== 'Completed' && (
                        <button
                          disabled={!info.settled}
                          onClick={() => void run({ op: 'complete', id: p.id })}
                        >
                          Complete project
                        </button>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </>
        )}
      </fieldset>
    </>
  )
}
function Connection({ data, run }: { data: Board; run: Run }) {
  const [key, setKey] = useState('')
  const [confirmed, confirmLive] = useState(false)
  return (
    <article className="card bill-panel">
      <div className="bill-head">
        <h2>
          <CreditCard /> Stripe settings
        </h2>
        <b>{data.connected ? 'Connected · …' + data.account : 'Not connected'}</b>
      </div>
      {data.connected ? (
        <p>
          Connection checked {date(data.checked)} · Webhook registered ·{' '}
          {data.lastEvent
            ? 'Last event ' + date(data.lastEvent)
            : 'Waiting for the first signed event'}
        </p>
      ) : (
        <p>
          Connect your {data.mode} account to create invoices, collect deposits and track payments.
          Desk registers a signed webhook and encrypts your restricted key.
        </p>
      )}
      <details open={!data.connected}>
        <summary>{data.connected ? 'Replace key' : 'Connect Stripe'}</summary>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (await run({ op: 'connect', key, confirmLive: confirmed })) {
              setKey('')
              confirmLive(false)
            }
          }}
        >
          <p>
            In Stripe, select the matching account and create a restricted key. Allow account,
            charge and payment intent reads, plus customer, invoice, invoice item and webhook
            endpoint writes. Grant tax rate and refund permissions only if needed.
          </p>
          <label>
            Restricted {data.mode} key
            <input
              required
              autoComplete="off"
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={data.mode === 'sandbox' ? 'rk_test_…' : 'rk_live_…'}
            />
          </label>
          {data.mode === 'live' && (
            <label className="bill-check">
              <input
                type="checkbox"
                checked={confirmed}
                required
                onChange={(e) => confirmLive(e.target.checked)}
              />
              I am connecting a live account for real payments.
            </label>
          )}
          <div className="bill-actions">
            <button className="primary" disabled={!key.trim()}>
              Test and connect
            </button>
            <a href="https://dashboard.stripe.com/apikeys" target="_blank" rel="noreferrer">
              Stripe API keys <ArrowUpRight size={14} />
            </a>
          </div>
        </form>
      </details>
      {data.connected && (
        <div className="bill-actions">
          <button onClick={() => void run({ op: 'test' })}>Test connection</button>
          <button
            onClick={() => {
              if (
                window.confirm(
                  'Remove the Stripe webhook and key? Payment updates will pause. Existing links may still accept payments.',
                )
              )
                void run({ op: 'disconnect' })
            }}
          >
            Disconnect
          </button>
        </div>
      )}
    </article>
  )
}
function CustomerForm({ run, deal }: { run: Run; deal: Opportunity | undefined }) {
  const [id] = useState(uid)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const v = new FormData(e.currentTarget)
        const existing = String(v.get('existing') || '').trim()
        void run({
          op: 'client',
          id,
          input: {
            name: String(v.get('name')),
            email: String(v.get('email')),
            ...(existing ? { existing } : {}),
          },
        })
      }}
    >
      <div className="bill-fields">
        <label>
          Customer name
          <input name="name" maxLength={160} required defaultValue={deal?.name} />
        </label>
        <label>
          Billing email
          <input
            name="email"
            type="email"
            required
            defaultValue={deal?.address.includes('@') ? deal.address : ''}
          />
        </label>
        <label>
          Existing Stripe ID (optional)
          <input name="existing" placeholder="cus_…" />
        </label>
      </div>
      <p>
        Leave the ID blank to create a new Stripe customer. To link an existing customer, match the
        name and email exactly.
      </p>
      <button className="primary">Save customer</button>
    </form>
  )
}
function ProjectForm({
  run,
  data,
  customer,
  deal,
}: {
  run: Run
  data: Board
  customer: string
  deal: Opportunity | undefined
}) {
  const [cc, chooseCC] = useState<Currency>('GBP')
  const [id] = useState(uid)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const v = new FormData(e.currentTarget)
        void run({
          op: 'project',
          id,
          input: {
            name: String(v.get('name')),
            client: String(v.get('client')),
            total: parsePounds(String(v.get('total'))),
            currency: cc,
            language: v.get('language') as Language,
            accepted: true,
            ...(deal ? { source: deal.id } : {}),
          },
        })
      }}
    >
      {deal?.quote && (
        <details>
          <summary>Latest quotation or estimate</summary>
          <p className="bill-copy">{deal.quote}</p>
        </details>
      )}
      <div className="bill-fields">
        <label>
          Client
          <select name="client" required defaultValue={customer}>
            <option value="">Choose a client</option>
            {data.clients.map((c) => (
              <option value={c.id} key={c.id}>
                {c.name} · {c.email}
              </option>
            ))}
          </select>
        </label>
        <label>
          Project name
          <input
            name="name"
            maxLength={160}
            required
            defaultValue={deal?.product || deal?.subject}
          />
        </label>
        <label>
          Currency
          <select
            disabled={!!deal}
            value={cc}
            onChange={(e) => chooseCC(e.target.value as Currency)}
          >
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Customer language
          <select name="language">
            {languages.map((l) => (
              <option key={l} value={l}>
                {languageNames[l]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Agreed total ({cc === 'GBP' ? '£' : cc})
          <input
            name="total"
            type="number"
            min="0.30"
            max="999999.99"
            step="0.01"
            required
            defaultValue={deal?.quoteTotal ?? deal?.deal.value ?? ''}
          />
        </label>
      </div>
      <label className="bill-check">
        <input type="checkbox" required />I have confirmed the agreed price and customer.
      </label>
      <button className="primary">Save project</button>
    </form>
  )
}
function InvoiceForm({ data, id, run }: { data: Board; id: string; run: Run }) {
  const [selected, pick] = useState(id)
  const project = data.projects.find((p) => p.id === selected)
  return (
    <>
      <label>
        Project
        <select value={selected} onChange={(e) => pick(e.target.value)}>
          <option value="">Choose an accepted project</option>
          {data.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {data.clients.find((c) => c.id === p.client)?.name}
            </option>
          ))}
        </select>
      </label>
      {project && <Lines key={selected} {...{ project, data, run }} />}
    </>
  )
}
function Lines({ project, data, run }: { project: Project; data: Board; run: Run }) {
  const [id] = useState(uid)
  const info = progress(project, data.bills)
  const [type, change] = useState<Bill['type']>(
    info.unbilled === project.total ? 'Invoice' : 'Final',
  )
  const [days, due] = useState(14)
  const [lines, setLines] = useState([
    { name: project.name, unit: (info.unbilled / 100).toFixed(2), quantity: '1', vat: 'none' },
  ])
  const items = lines.map((l) => ({
    name: l.name,
    unit: parsePounds(l.unit),
    quantity: Number(l.quantity),
    vat: l.vat as 'none' | '5' | '20',
  }))
  const amount = items.reduce((sum, l) => sum + l.unit * l.quantity, 0)
  const input = {
    currency: code(project),
    project: project.id,
    type,
    amount,
    days,
    description: project.name,
    lines: items,
  }
  const c = data.clients.find((c) => c.id === project.client)
  if (!info.unbilled) return <p>Fully invoiced. Check the invoice list for unpaid balances.</p>
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (
          window.confirm(
            'Create the ' +
              data.mode +
              ' invoice for ' +
              c?.email +
              ' · ' +
              moneyFor(amount, project) +
              '? No email will be sent.',
          )
        )
          void run({ op: 'invoice', id, input })
      }}
    >
      <p>
        {c?.email} · Agreed {moneyFor(project.total, project)} · Unbilled{' '}
        {moneyFor(info.unbilled, project)}
      </p>
      <div className="bill-fields">
        <label>
          Invoice type
          <select
            value={type}
            onChange={(e) => {
              const next = e.target.value as Bill['type']
              change(next)
              const price = next === 'Deposit' ? Math.floor(project.total / 2) : info.unbilled
              if (lines.length === 1)
                setLines([{ ...lines[0]!, quantity: '1', unit: (price / 100).toFixed(2) }])
            }}
          >
            {(['Invoice', 'Deposit', 'Milestone', 'Final'] as const).map((k) => (
              <option key={k} disabled={k === 'Deposit' && info.unbilled !== project.total}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label>
          Due in days
          <input
            type="number"
            required
            min="1"
            max="90"
            value={days || ''}
            onChange={(e) => due(Number(e.target.value))}
          />
        </label>
      </div>
      {lines.map((line, i) => {
        const patch = (field: string, value: string) =>
          setLines(lines.map((l, j) => (i === j ? { ...l, [field]: value } : l)))
        return (
          <div key={i} className="bill-item">
            <label>
              Service
              <input
                required
                maxLength={160}
                value={line.name}
                onChange={(e) => patch('name', e.target.value)}
              />
            </label>
            <label>
              Quantity
              <input
                type="number"
                min="1"
                max="9999"
                required
                value={line.quantity}
                onChange={(e) => patch('quantity', e.target.value)}
              />
            </label>
            <label>
              Unit price ({code(project) === 'GBP' ? '£' : code(project)})
              <input
                type="number"
                min="0.30"
                max="999999.99"
                step="0.01"
                required
                value={line.unit}
                onChange={(e) => patch('unit', e.target.value)}
              />
            </label>
            <label>
              VAT included
              <select
                disabled={code(project) !== 'GBP'}
                value={line.vat}
                onChange={(e) => patch('vat', e.target.value)}
              >
                <option value="none">No VAT</option>
                <option value="5">5%</option>
                <option value="20">20%</option>
              </select>
            </label>
            {lines.length > 1 && (
              <button
                type="button"
                aria-label={'Remove item ' + (i + 1)}
                onClick={() => setLines(lines.filter((_, j) => i !== j))}
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        )
      })}
      <div className="bill-head">
        <button
          type="button"
          disabled={lines.length === 10}
          onClick={() => setLines([...lines, { name: '', unit: '', quantity: '1', vat: 'none' }])}
        >
          Add item
        </button>
        <strong>{moneyFor(amount, project)}</strong>
      </div>
      {!validBill(project, data.bills, input) && (
        <p>
          Check the project balance. A deposit must be less than the total and a final invoice must
          cover the unbilled amount.
        </p>
      )}
      <button
        className="primary"
        disabled={!validBill(project, data.bills, input) || data.bills.some((b) => b.id === id)}
      >
        Create invoice and payment link
      </button>
    </form>
  )
}
