import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  SlidersHorizontal,
  MessagesSquare,
  RefreshCw,
  Globe,
  LockKeyhole,
} from 'lucide-react'
import { businessFetch, activeBusiness } from './business.ts'
import {
  socialPath,
  decide,
  networks,
  routes,
  verified,
  type Network,
  type Rule,
  type Board,
  type Comment,
  type Preview,
  type Delivery,
} from '../../packages/contracts/social.ts'
import './social.css'

const date = (s: string) =>
  new Date(s).toLocaleString('en-GB', {
    timeZone: 'Europe/London',
    dateStyle: 'medium',
    timeStyle: 'short',
  }) + ' UK'
const val = (f: FormData, key: string) => String(f.get(key) ?? '').trim()
function form(e: FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return new FormData(e.currentTarget)
}
async function request(body?: object) {
  const r = await businessFetch(socialPath, {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-desk': '1' },
          body: JSON.stringify(body),
        }
      : {}),
  })
  if (r.status === 401) location.reload()
  const json = await r.json()
  if (!r.ok) throw Error(json.error || 'Refresh and try again.')
  return json
}
type Props = { data: Board; send: (body: object, done?: (value: Preview) => void) => void }
export default function Social({
  back,
  setup = false,
  leads = false,
}: {
  back: () => void
  setup?: boolean
  leads?: boolean
}) {
  const [settings, show] = useState(setup),
    [busy, wait] = useState(false),
    [problem, error] = useState(''),
    [notice, tell] = useState('')
  const client = useQueryClient()
  const query = useQuery<Board>({
    queryKey: ['desk', 'social', activeBusiness],
    queryFn: () => request(),
    retry: false,
    refetchInterval: settings ? false : 30000,
    gcTime: 0,
  })
  const send: Props['send'] = async (body, done) => {
    if (busy) return
    wait(true)
    error('')
    tell('')
    try {
      const result = await request(body)
      if (!result.confirmation) {
        await query.refetch()
        for (const area of ['shadow', 'shared', 'agent', 'today'])
          void client.invalidateQueries({ queryKey: ['desk', area] })
        tell(result.sent ? 'Reply sent.' : 'Changes saved.')
      }
      done?.(result)
    } catch (e) {
      error((e as Error).message)
      void query.refetch()
    } finally {
      wait(false)
    }
  }
  const data = query.data
  return (
    <section className="soc" aria-label="Social workspace">
      <div className="soc-row">
        <button onClick={back}>
          <ArrowLeft />
          Back
        </button>
        <h2>
          {settings ? <SlidersHorizontal /> : <MessagesSquare />}
          {settings ? 'Social media rules' : 'Social Inbox'}
        </h2>
        <button onClick={() => show(!settings)}>
          {settings ? 'Social Inbox' : 'Social media rules'}
        </button>
        <button onClick={() => void query.refetch()}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {(problem || query.error) && <p role="alert">{problem || query.error?.message}</p>}
      {notice && <p role="status">{notice}</p>}
      {busy && <p role="status">Working…</p>}
      {data && !query.error ? (
        <fieldset disabled={busy}>
          {settings ? (
            <Settings key={data.revision} data={data} send={send} />
          ) : (
            <Feed data={data} send={send} leads={leads} />
          )}
        </fieldset>
      ) : (
        query.isPending && <p>Loading conversations…</p>
      )}
    </section>
  )
}
function Feed({ data, send, leads }: Props & { leads: boolean }) {
  const [net, network] = useState(''),
    [acct, account] = useState(''),
    [kind, type] = useState(''),
    [route, queue] = useState(leads ? 'Qualified' : '')
  const [limit, more] = useState(30)
  const accounts = new Map<string, string>()
  for (const d of [...data.direct, ...data.connections])
    if (!net || net === d.network)
      accounts.set(
        d.network + '/' + d.account,
        ('label' in d ? d.label : d.network) + ' · ' + d.account,
      )
  const include = (s: { network: string; account: string }) =>
    (!net || net === s.network) && (!acct || acct === s.network + '/' + s.account)
  const visible = data.comments.filter(
    (m) =>
      include(data.connections.find((s) => s.id === m.source)!) &&
      (!kind || kind === (m.parent ? 'Reply' : 'Comment')),
  )
  const direct = data.direct.filter((d) => include(d) && (!kind || kind === 'Private message'))
  const rows = [
    ...visible.filter((c) => !route || route === c.finding.route),
    ...(route ? [] : direct),
  ].sort((a, b) => b.at.localeCompare(a.at))
  return (
    <>
      <div className="soc-filters">
        <label>
          Network
          <select
            value={net}
            onChange={(e) => {
              network(e.target.value)
              account('')
            }}
          >
            <option value="">All networks</option>
            {[...networks, 'WhatsApp'].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Account
          <select value={acct} onChange={(e) => account(e.target.value)}>
            <option value="">All accounts</option>
            {[...accounts].map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Conversation type
          <select
            value={kind}
            onChange={(e) => {
              type(e.target.value)
              queue('')
            }}
          >
            <option value="">All types</option>
            {['Comment', 'Reply', 'Private message'].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="soc-row">
        {['', ...routes].map((r) => (
          <button key={r} aria-pressed={route === r} onClick={() => queue(r)}>
            {r || 'All'}{' '}
            <b>
              {r
                ? visible.filter((c) => c.finding.route === r).length
                : visible.length + direct.length}
            </b>
          </button>
        ))}
      </div>
      {data.connections.some((s) => s.issue && s.active) && (
        <p role="alert">A post failed to sync. Check Social media rules.</p>
      )}
      {data.alertIssue && (
        <p role="alert">A private lead alert failed. Check the assistant in Today.</p>
      )}
      {!rows.length && (
        <div className="card">
          <h3>No matching conversations</h3>
          <p>
            Use Social media rules to connect a Facebook Page post, Instagram professional post or
            YouTube video. WhatsApp supports private messages only.
          </p>
        </div>
      )}
      {rows.slice(0, limit).map((m) =>
        'finding' in m ? (
          <Card key={m.id + m.revision} m={m} data={data} send={send} />
        ) : (
          <details className="card" key={m.id}>
            <summary>
              <small>
                <LockKeyhole /> Private message · {m.network} · {m.account} · {date(m.at)}
              </small>
              <strong>{m.author}</strong>
              {m.body.slice(0, 160)}
            </summary>
            <p>{m.body}</p>
            <small>Open the original messaging channel in Unified Inbox to reply.</small>
          </details>
        ),
      )}
      {rows.length > limit && (
        <button onClick={() => more(limit + 30)}>Show more conversations</button>
      )}
    </>
  )
}
function Card({ m, data, send }: Props & { m: Comment }) {
  const s = data.connections.find((x) => x.id === m.source)!,
    f = m.finding
  const base = { id: m.id, revision: m.revision }
  const [mode, setMode] = useState<Delivery>(),
    [preview, check] = useState<Preview>(),
    [text, edit] = useState('')
  const matches = data.direct.filter((d) => !d.purchase && verified(s, m, d))
  const thread = data.comments
    .filter((c) => c.source === m.source && (c.parent || c.remote) === (m.parent || m.remote))
    .reverse()
  return (
    <details className="card">
      <summary>
        <div className="soc-row">
          <b data-route={f.route}>{f.route}</b>
          <small>
            <Globe /> Public {m.parent ? 'reply' : 'comment'} · {s.network} · {s.label}
          </small>
          <small>{date(m.at)}</small>
        </div>
        <strong>
          {m.author} {f.service && ' · ' + f.service}
        </strong>
        {m.body || 'No readable text'}
      </summary>
      <div className="soc-detail">
        <div>
          <small>
            Post {s.post} · {s.account}
          </small>
          <p>{m.caption || 'No post description'}</p>
          {s.url && (
            <a href={s.url} target="_blank" rel="noreferrer">
              View original post ↗
            </a>
          )}
        </div>
        <div>
          <small>Thread · {m.remote}</small>
          {m.parentText && <blockquote>{m.parentText}</blockquote>}
          {thread.map((t) => (
            <p key={t.id}>
              <strong>{t.author}</strong> {t.body}
            </p>
          ))}
        </div>
        <div>
          <small>
            {f.origin} · {f.confidence === null ? 'Unscored' : f.confidence + '% confidence'} ·{' '}
            {f.match || 'No keyword match'}
          </small>
          <p>{f.reason}</p>
          <blockquote>{f.evidence}</blockquote>
          {f.suggestion && <p>Suggested reply · {f.suggestion}</p>}
          <button onClick={() => send({ ...base, op: 'retry' })}>Reassess</button>
        </div>
        <form
          onSubmit={(e) => {
            const v = form(e)
            send({ ...base, op: 'review', route: val(v, 'route'), reason: val(v, 'reason') })
          }}
        >
          <label>
            Owner decision
            <select name="route" defaultValue={f.route}>
              {routes.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>
            Reason
            <input name="reason" maxLength={100} required />
          </label>
          <button>Save decision</button>
        </form>
        {m.purchase && (
          <div>
            <h3>Opportunity · {data.deals.find((d) => d.id === m.purchase)?.title}</h3>
            <small>Edit the customer and stage in Sales → Manage opportunities.</small>
            {f.route === 'Qualified' && data.deals.length > 1 && (
              <form
                onSubmit={(e) => {
                  const v = form(e)
                  send({ ...base, op: 'link', purchase: val(v, 'purchase'), sameIntent: true })
                }}
              >
                <label>
                  Use existing opportunity
                  <select name="purchase" required defaultValue="">
                    <option value="">Choose purchase</option>
                    {data.deals
                      .filter((d) => d.id !== m.purchase)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="soc-check">
                  <input type="checkbox" required />I verified the same buyer and purchase
                </label>
                <button>Link opportunity</button>
              </form>
            )}
            {f.route === 'Qualified' && !!matches.length && (
              <form
                onSubmit={(e) => {
                  const v = form(e)
                  send({ ...base, op: 'follow', message: val(v, 'message'), sameIntent: true })
                }}
              >
                <label>
                  Verified private follow-up
                  <select name="message">
                    {matches.map((d) => (
                      <option key={d.id} value={d.id}>
                        {date(d.at)} · {d.body.slice(0, 100)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="soc-check">
                  <input type="checkbox" required />I verified the same purchase
                </label>
                <button>Link private follow-up</button>
              </form>
            )}
          </div>
        )}
        {m.history.map((h) => (
          <p key={h.mode}>
            {h.mode} · {h.state} · {h.text}
          </p>
        ))}
        <div className="soc-row">
          {m.actions.map((x) => (
            <button
              key={x}
              onClick={() => {
                setMode(x)
                check(undefined)
                edit(x === 'Public reply' ? f.suggestion : '')
              }}
            >
              {x}
            </button>
          ))}
        </div>
        {mode && m.actions.includes(mode) && (
          <div>
            <label>
              {mode}
              <textarea
                value={text}
                maxLength={900}
                onChange={(e) => {
                  edit(e.target.value)
                  check(undefined)
                }}
              />
            </label>
            <button
              disabled={!text.trim()}
              onClick={() => send({ ...base, op: 'preview', mode, text }, check)}
            >
              Preview reply
            </button>
            {preview && (
              <div className="soc-preview">
                <strong>
                  {preview.mode} · {preview.account}
                </strong>
                <p>{preview.destination}</p>
                <blockquote>{preview.text}</blockquote>
                <button
                  className="primary"
                  onClick={() =>
                    send(
                      {
                        ...base,
                        op: 'approve',
                        mode,
                        text: preview.text,
                        confirmation: preview.confirmation,
                      },
                      () => check(undefined),
                    )
                  }
                >
                  Approve and send
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </details>
  )
}
function Settings({ data, send }: Props) {
  const [p, set] = useState(data.policy),
    [network, choose] = useState<Network>('Facebook'),
    [sample, test] = useState(''),
    [post, select] = useState('')
  const change = (i: number, patch: Partial<Rule>) =>
    set({ ...p, rules: p.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const active = data.connections.find((s) => s.id === post)
  const result =
    active && sample.trim()
      ? decide(
          { ...active, body: sample, parentText: '' },
          { ...p, rules: p.rules.map((r) => ({ ...r, enabled: true })) },
          undefined,
          true,
        )
      : null
  return (
    <>
      <section className="card">
        <h3>Connected posts and permissions</h3>
        {data.connections.map((s) => (
          <div className="soc-detail" key={s.id}>
            <strong>
              {s.network} · {s.label} · {s.account} / {s.post}
            </strong>
            <small>
              {s.active
                ? s.issue || 'Read · ' + (s.checked ? date(s.checked) : 'Pending')
                : 'Disconnected'}{' '}
              {s.active && !s.issue && s.publicReply && ' · Public replies enabled'}{' '}
              {s.active && !s.issue && s.privateReply && ' · Private replies'}
            </small>
            <p>{s.caption.slice(0, 180)}</p>
            {s.active && (
              <div className="soc-row">
                <button onClick={() => send({ op: 'sync', id: s.id })}>Sync now</button>
                <button
                  onClick={() => {
                    if (confirm('Remove this post token and stop syncing?'))
                      send({ op: 'disconnect', id: s.id })
                  }}
                >
                  Disconnect
                </button>
              </div>
            )}
          </div>
        ))}
        <details>
          <summary>Connect or renew a post</summary>
          <form
            onSubmit={(e) => {
              const v = form(e)
              e.currentTarget.reset()
              send({
                op: 'connect',
                source: {
                  network,
                  label: val(v, 'label'),
                  account: val(v, 'account'),
                  post: val(v, 'post'),
                  publicReply: v.has('public'),
                  privateReply: network !== 'YouTube' && v.has('private'),
                },
                token: val(v, 'token'),
              })
            }}
          >
            <label>
              Platform
              <select value={network} onChange={(e) => choose(e.target.value as Network)}>
                {networks.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              Account label
              <input name="label" required maxLength={100} />
            </label>
            <label>
              {network === 'YouTube'
                ? 'Channel ID'
                : network === 'Instagram'
                  ? 'Professional account ID'
                  : 'Page ID'}
              <input name="account" required />
            </label>
            <label>
              Post or video ID
              <input name="post" required />
            </label>
            <label>
              {network === 'YouTube' ? 'YouTube OAuth access token' : 'Facebook Page access token'}
              <input type="password" name="token" required autoComplete="off" minLength={10} />
            </label>
            <small>
              Read access is required. Enable only permissions your account has been granted. Every
              reply requires a separate approval.
            </small>
            <label className="soc-check">
              <input name="public" type="checkbox" />
              Allow public replies
            </label>
            {network !== 'YouTube' && (
              <label className="soc-check">
                <input name="private" type="checkbox" />
                Allow private replies within seven days
              </label>
            )}
            <button>Connect and sync</button>
          </form>
        </details>
      </section>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault()
          send({ op: 'settings', revision: data.revision, policy: p })
        }}
      >
        <h3>Qualification and alerts</h3>
        <label className="soc-check">
          <input
            type="checkbox"
            checked={p.ai}
            onChange={(e) => set({ ...p, ai: e.target.checked })}
          />
          Assess new comments and replies with business AI skills
        </label>
        <small>
          Shares masked comment, parent and post text with your AI provider. Requires business
          consent, an enabled channel and classification budget. Facebook uses Messenger skills,
          Instagram uses Instagram skills and YouTube uses email skills. Without AI, comments go to
          Review.
        </small>
        <label>
          Minimum confidence (%)
          <input
            type="number"
            min={50}
            max={100}
            required
            value={p.threshold}
            onChange={(e) => set({ ...p, threshold: Number(e.target.value) })}
          />
        </label>
        <label className="soc-check">
          <input
            type="checkbox"
            checked={p.alerts}
            onChange={(e) => set({ ...p, alerts: e.target.checked })}
          />
          Send private lead alerts via Telegram · {data.paired ? 'Paired' : 'Pair in Today first'}
        </label>
        <h3>Keyword triggers</h3>
        <small>
          Leave account and post blank for the business. Post rules take priority. No rule sends a
          reply.
        </small>
        {p.rules.map((r, i) => (
          <div key={i} className="soc-detail">
            <div className="soc-filters">
              <label>
                Network
                <select
                  value={r.network}
                  onChange={(e) => change(i, { network: e.target.value as Network })}
                >
                  {networks.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                Account ID
                <input
                  value={r.account}
                  required={!!r.post}
                  onChange={(e) => change(i, { account: e.target.value.trim() })}
                />
              </label>
              <label>
                Post ID
                <input
                  value={r.post}
                  onChange={(e) => change(i, { post: e.target.value.trim() })}
                />
              </label>
              <label>
                Word or phrase
                <input
                  maxLength={100}
                  required
                  value={r.phrase}
                  onChange={(e) => change(i, { phrase: e.target.value })}
                />
              </label>
              <label>
                Service
                <input
                  maxLength={100}
                  required
                  value={r.service}
                  onChange={(e) => change(i, { service: e.target.value })}
                />
              </label>
              <label>
                Intent
                <select
                  value={r.intent}
                  onChange={(e) => change(i, { intent: e.target.value as Rule['intent'] })}
                >
                  {['Sales', 'Resource', 'Review'].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="soc-row">
              <label className="soc-check">
                <input
                  type="checkbox"
                  checked={r.enabled}
                  onChange={(e) => change(i, { enabled: e.target.checked })}
                />
                Active
              </label>
              <button
                type="button"
                onClick={() => set({ ...p, rules: p.rules.filter((_, j) => i !== j) })}
              >
                Remove rule
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          disabled={p.rules.length >= 60}
          onClick={() =>
            set({
              ...p,
              rules: [
                ...p.rules,
                {
                  network: 'Facebook',
                  account: '',
                  post: '',
                  service: '',
                  phrase: '',
                  intent: 'Review',
                  enabled: false,
                },
              ],
            })
          }
        >
          Add rule
        </button>
        <h3>Test a sample before saving</h3>
        <small>Local simulation includes inactive rules. No AI call, message or sale.</small>
        <label>
          Source post
          <select value={post} onChange={(e) => select(e.target.value)}>
            <option value="">Select post</option>
            {data.connections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label} · {s.post}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sample comment
          <textarea value={sample} onChange={(e) => test(e.target.value)} />
        </label>
        {result && (
          <p role="status">
            {result.route} · {result.match || 'No match'} · {result.reason}
          </p>
        )}
        <button className="primary">Save social rules</button>
      </form>
    </>
  )
}
