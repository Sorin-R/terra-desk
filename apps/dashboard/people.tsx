import { SupportDesk } from './support.tsx'
import { JobBoard } from './jobs.tsx'
import { SharedPanel } from './shared.tsx'
import { DailyPage } from './today.tsx'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  UsersRound,
  ShieldCheck,
  Bot,
  History,
  RefreshCw,
  Plus,
  LogOut,
  Building2,
  Link2,
} from 'lucide-react'
import {
  root,
  rights,
  roles,
  similar,
  timeline,
  tools,
  type PeopleView,
  type Staff,
  type Tool,
  type Role,
} from '../../packages/contracts/people.ts'
import { activeBusiness, businessFetch, switchBusiness } from './business.ts'
import './people.css'

const format = (at: string) =>
  new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const rate = (cost: number) => '$' + (cost / 1e6).toFixed(4)
const roleLabels = {
  manager: 'Manager',
  sales: 'Sales',
  service: 'Service',
  finance: 'Finance',
  owner: 'Owner',
}
const toolLabels = {
  classify: 'Classify inbox messages',
  sample: 'Run a Skills test',
  draft: 'Draft sales replies and quotes',
  telegram: 'Interpret private Telegram requests with AI',
  transcribe: 'Transcribe Telegram voice with OpenAI',
}
type Result = { id?: string; invite?: string }
type Submit = (body: object, done?: (r: Result) => void) => void
type View = { data: PeopleView; submit: Submit }
const sections = [
  ['People', UsersRound],
  ['Team', ShieldCheck],
  ['AI controls', Bot],
  ['History', History],
] as const
export function StaffWorkspace({ staff }: { staff: Staff }) {
  const scope = staff.businesses.find((b) => b.id === activeBusiness) ?? staff.businesses[0]!
  const [error, fail] = useState(false)
  const [support, showSupport] = useState(false)
  const [jobs, showJobs] = useState(false)
  const [inbox, showInbox] = useState(false)
  const [today, showDay] = useState(false)
  return (
    <main className="shell team-shell">
      <div className="workspace">
        <div className="people-toolbar">
          <div>
            <small>
              {staff.name} · {roleLabels[scope.role]}
            </small>
            <h1>
              {support
                ? 'Support tickets'
                : jobs
                  ? 'Assigned jobs'
                  : inbox
                    ? 'Team inbox'
                    : today
                      ? 'Today'
                      : 'People'}
            </h1>
          </div>
          {['service', 'manager'].includes(scope.role) && (
            <button
              onClick={() => {
                showJobs(false)
                showDay(false)
                showInbox(false)
                showSupport(!support)
              }}
            >
              {support ? 'Back to People' : 'Support tickets'}
            </button>
          )}
          {['service', 'manager'].includes(scope.role) && (
            <button
              onClick={() => {
                showSupport(false)
                showJobs(!jobs)
                showDay(false)
                showInbox(false)
              }}
            >
              {jobs ? 'Back to People' : 'Jobs'}
            </button>
          )}
          {scope.role !== 'finance' && !inbox && (
            <button
              onClick={() => {
                showJobs(false)
                showSupport(false)
                showInbox(true)
              }}
            >
              Team inbox
            </button>
          )}
          <button
            onClick={() => {
              showInbox(false)
              showJobs(false)
              showSupport(false)
              showDay(!today)
            }}
          >
            {today ? 'Back to People' : 'Today'}
          </button>
          <select
            aria-label="Business"
            value={scope.id}
            onChange={(e) => switchBusiness(e.target.value)}
          >
            {staff.businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button
            onClick={async () => {
              try {
                const r = await businessFetch('/v1/logout', {
                  method: 'POST',
                  headers: { 'x-desk': '1' },
                })
                if (!r.ok) throw Error()
                location.reload()
              } catch {
                fail(true)
              }
            }}
          >
            <LogOut /> Sign out
          </button>
        </div>
        {error && <p role="alert">Could not sign out. Please try again.</p>}
        {support ? (
          <SupportDesk business={scope.id} />
        ) : jobs ? (
          <JobBoard business={scope.id} />
        ) : inbox && scope.role !== 'finance' ? (
          <SharedPanel
            key={staff.member + scope.id}
            business={scope.id}
            memberId={staff.member}
            back={() => showInbox(false)}
          />
        ) : today ? (
          <DailyPage business={scope.id} member={staff.member} />
        ) : (
          <People key={staff.member + ':' + scope.id} member={staff.member} business={scope.id} />
        )}
      </div>
    </main>
  )
}

export function People({
  member = 'owner',
  business = activeBusiness,
}: {
  member?: string
  business?: string
}) {
  const [page, tab] = useState('People')
  const request = async (body?: object) => {
    const response = await fetch(root, {
      cache: 'no-store',
      headers: {
        'x-desk-business': business,
        'x-desk': '1',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    })
    if (response.status === 401) {
      location.reload()
      throw Error('Please sign in again.')
    }
    const json = await response.json()
    if (!response.ok) throw Error(json.error || 'Refresh and try again.')
    return json
  }
  const q = useQuery<PeopleView>({
    queryKey: ['desk', 'people', business, member],
    queryFn: () => request(),
    refetchInterval: member === 'owner' ? false : 15000,
    retry: false,
  })
  const write = useMutation<Result, Error, object>({
    mutationFn: request,
    onSuccess: async () => {
      await q.refetch()
    },
  })
  const submit: Submit = (body, done) =>
    write.mutate(body, { onSuccess: (result) => done?.(result) })
  const data = q.data
  if (q.isError || !data)
    return (
      <div className="card people-panel">
        {q.isError ? (
          <button onClick={() => void q.refetch()}>Unable to load records. Retry</button>
        ) : (
          'Loading records…'
        )}
      </div>
    )
  const admin = data.role === 'owner'
  return (
    <section aria-label="Customer records" className="people-panel">
      <div className="people-toolbar">
        {sections
          .filter(([name]) => admin || name === 'People')
          .map(([name, Icon]) => (
            <button
              key={name}
              aria-pressed={page === name}
              onClick={() => {
                write.reset()
                tab(name)
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        <button className="people-refresh" onClick={() => void q.refetch()}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      <details className="card">
        <summary>How to use People</summary>
        <p>
          For example, select Robin at Bay Signs and open the company name to see everyone’s linked
          activity. Two contacts can share an email address and stay separate.
        </p>
        {rights(data.role).edit && (
          <p>
            Choose Add to create a contact. Open Link records to attach a conversation. Quotes
            follow their conversation automatically.
          </p>
        )}
        {rights(data.role).invoices && (
          <p>
            Link a billing client to include their invoices and payments. Check the client and
            sandbox or live label first.
          </p>
        )}
        {rights(data.role).merge && (
          <p>
            Only merge after confirming both names refer to the same person. Undo restores both
            timelines.
          </p>
        )}
        {admin && (
          <p>
            Use Team to invite colleagues and AI controls to restrict tools and spending for this
            business. History records your decisions.
          </p>
        )}
      </details>
      {write.isError && <p role="alert">{write.error.message}</p>}
      <fieldset disabled={write.isPending}>
        {page === 'People' ? (
          <Records data={data} submit={submit} />
        ) : admin && page === 'Team' ? (
          <Team data={data} submit={submit} />
        ) : admin && page === 'AI controls' ? (
          <Policy data={data} submit={submit} />
        ) : (
          admin && (
            <section className="card">
              <h2>Activity history</h2>
              <p>Latest 100 decisions and access changes in this business.</p>
              {!data.history.length && <p>No changes yet.</p>}
              {data.history.map((h, i) => (
                <div className="people-line" key={i}>
                  <strong>{h.event}</strong> · {h.subject}
                  <small>
                    {format(h.recorded)} ·{' '}
                    {data.team.find((t) => t.id === h.actor)?.name ?? h.actor}
                  </small>
                </div>
              ))}
            </section>
          )
        )}
      </fieldset>
    </section>
  )
}
function Records({ data, submit }: View) {
  const can = rights(data.role)
  const [search, filter] = useState(''),
    [id, choose] = useState(''),
    [add, adding] = useState(false),
    [company, group] = useState(false)
  const visible = data.people.filter(
    (p) =>
      !p.joined &&
      [p.name, p.company, p.email].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  )
  const current = visible.find((p) => p.id === id) ?? visible[0]
  const org = company && current?.company
  const members = current
    ? org
      ? data.people.filter((p) => !p.joined && p.company === org)
      : [current]
    : []
  const events = members
    .flatMap((p) => timeline(data, p.id).map((event) => ({ ...event, person: p.name })))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const suggestions = current ? data.people.filter((p) => similar(current, p)) : []
  return (
    <div className="people-columns">
      <section className="card">
        <div className="people-toolbar">
          <h3>Customers · {visible.length}</h3>
          {can.edit && (
            <button className="people-refresh" onClick={() => adding(!add)}>
              {add ? (
                'Cancel'
              ) : (
                <>
                  <Plus /> Add
                </>
              )}
            </button>
          )}
        </div>
        {add && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const profile = Object.fromEntries(new FormData(e.currentTarget))
              submit({ op: 'create', profile }, (r) => {
                choose(r.id!)
                filter('')
                group(false)
                adding(false)
              })
            }}
          >
            <label>
              Contact name
              <input required name="name" maxLength={120} />
            </label>
            <label>
              Company
              <input name="company" maxLength={120} />
            </label>
            <label>
              Email address
              <input name="email" type="email" maxLength={254} />
            </label>
            <button className="primary">Save contact</button>
          </form>
        )}
        <input
          type="search"
          placeholder="Search people or companies"
          aria-label="Search people or companies"
          value={search}
          onChange={(e) => {
            filter(e.target.value)
            group(false)
          }}
        />
        {visible.map((p) => (
          <button
            key={p.id}
            className="people-item"
            aria-pressed={p.id === current?.id}
            onClick={() => {
              choose(p.id)
              group(false)
            }}
          >
            <strong>{p.name}</strong>
            <small>{p.company || p.email || 'Individual'}</small>
          </button>
        ))}
        {!visible.length && <p>{search ? 'No matches.' : 'No contacts yet.'}</p>}
      </section>
      <section className="card">
        {!current ? (
          <>
            <h2>Customer timeline</h2>
            <p>
              {can.edit
                ? 'Add a contact, then link a conversation or billing client.'
                : 'Select an available customer to view their activity.'}
            </p>
          </>
        ) : (
          <>
            <div className="people-toolbar">
              <div>
                <h2>{org || current.name}</h2>
                <small>
                  {org ? members.length + ' contacts' : current.email || 'No email recorded'}
                </small>
              </div>
              {current.company && (
                <button className="people-refresh" onClick={() => group(!company)}>
                  <Building2 />
                  {org ? 'Back to contact' : current.company}
                </button>
              )}
            </div>
            {org && <p>Showing contacts with this company name. Their records stay separate.</p>}
            {!org &&
              can.merge &&
              suggestions.map((p) => (
                <div className="people-line" key={p.id}>
                  <strong>Possible duplicate · {p.name}</strong>
                  <small>
                    {p.email} · {p.company}
                  </small>
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          'Combine ' +
                            p.name +
                            ' with ' +
                            current.name +
                            '? A shared address alone does not prove identity. You can undo this.',
                        )
                      )
                        submit({ op: 'merge', person: p.id, target: current.id, confirmed: true })
                    }}
                  >
                    Confirm merge
                  </button>
                </div>
              ))}
            {!org &&
              data.people
                .filter((p) => p.joined === current.id)
                .map((p) => (
                  <div className="people-line" key={p.id}>
                    Merged · {p.name}{' '}
                    {can.merge && (
                      <button
                        onClick={() => submit({ op: 'undo', person: p.id, target: current.id })}
                      >
                        Undo merge
                      </button>
                    )}
                  </div>
                ))}
            {!org && <LinkRecords key={current.id} data={data} submit={submit} id={current.id} />}
            <h3>Timeline · {events.length}</h3>
            {events.map((e, i) => (
              <div className="people-line" key={i}>
                <small>
                  {format(e.at)} · {e.person}
                </small>
                <strong>{e.title}</strong>
                <p>{e.info}</p>
              </div>
            ))}
            {!events.length && <p>No linked activity in your role.</p>}
          </>
        )}
      </section>
    </div>
  )
}
function LinkRecords({ data, submit, id }: View & { id: string }) {
  const can = rights(data.role)
  if (!can.edit && !can.invoices) return null
  const refs = new Map(
    data.events
      .filter((e) => (e.source === 'client' ? can.invoices : can.edit))
      .map((e) => [e.source + e.reference, e]),
  )
  const available = [...refs].filter(
    ([, e]) => !data.links.some((l) => l.source === e.source && l.reference === e.reference),
  )
  return (
    <details>
      <summary>
        <Link2 /> Link records
      </summary>
      <p>
        Choose a recent conversation or a billing client. Linking a client includes their invoices
        and payments.
      </p>
      {available.length > 0 ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const record = refs.get(String(new FormData(e.currentTarget).get('record')))
            if (record)
              submit({ op: 'link', person: id, source: record.source, reference: record.reference })
          }}
        >
          <select aria-label="Record to link" name="record" required defaultValue="">
            <option disabled value="">
              Choose a record
            </option>
            {available.map(([key, e]) => (
              <option key={key} value={key}>
                {e.title} · {e.info.slice(0, 62)} · {e.reference.slice(0, 8)}
              </option>
            ))}
          </select>
          <button>Link to contact</button>
        </form>
      ) : (
        <small>No available records to link.</small>
      )}
      {data.links
        .filter((l) => l.person === id && refs.has(l.source + l.reference))
        .map((l) => (
          <button key={l.source + l.reference} onClick={() => submit({ op: 'unlink', ...l })}>
            Unlink {l.source} · {l.reference.slice(0, 8)}
          </button>
        ))}
    </details>
  )
}
function Team({ data, submit }: View) {
  const [invite, show] = useState('')
  return (
    <div className="people-columns">
      <section className="card">
        <h2>Invite a colleague</h2>
        {!data.teamEnabled ? (
          <p>Invitations are available on live-mode HTTPS installations with owner sign-in.</p>
        ) : (
          <>
            <p>
              Send the code privately. It expires in 24 hours. An existing staff email gains access
              immediately without a new invitation.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const form = e.currentTarget
                const fields = Object.fromEntries(new FormData(form))
                if (
                  confirm(
                    'Grant ' + fields.role + ' access to ' + fields.email + ' for this business?',
                  )
                )
                  submit({ op: 'invite', ...fields }, (r) => {
                    form.reset()
                    show(r.invite ?? 'Existing account granted access.')
                  })
              }}
            >
              <label>
                Name
                <input required maxLength={120} name="name" />
              </label>
              <label>
                Staff email
                <input type="email" required name="email" />
              </label>
              <label>
                Role
                <select name="role" defaultValue="service">
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {roleLabels[r]}
                    </option>
                  ))}
                </select>
              </label>
              <button className="primary">Grant access</button>
            </form>
            {invite && (
              <div role="status">
                <p>{invite}</p>
                <button onClick={() => show('')}>Dismiss</button>
              </div>
            )}
          </>
        )}
      </section>
      <section className="card">
        <h2>Business access</h2>
        <p>
          Service can read contacts and linked conversations. Sales can also manage contacts and
          view quotes. Managers can merge contacts. Finance can link billing clients and view
          payment activity. Only the owner manages the installation and makes payments.
        </p>
        <p>Changing a role or revoking access signs this colleague out of all businesses.</p>
        {!data.team.length && <p>No staff assigned.</p>}
        {data.team.map((t) => {
          const change = (role: Role | null) => {
            if (
              confirm(
                (role ? 'Change access for ' : 'Revoke access for ') +
                  t.email +
                  ' and end active sessions?',
              )
            )
              submit({ op: 'access', id: t.id, role }, () => show(''))
          }
          return (
            <div className="people-line" key={t.id}>
              <strong>{t.name}</strong> · {t.state}
              <small>{t.email}</small>
              <div className="people-toolbar">
                <select
                  aria-label={'Role for ' + t.name}
                  value={t.role}
                  onChange={(e) => change(e.target.value as Role)}
                >
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {roleLabels[r]}
                    </option>
                  ))}
                </select>
                <button onClick={() => change(null)}>Revoke</button>
              </div>
            </div>
          )
        })}
      </section>
    </div>
  )
}
function Policy({ data, submit }: View) {
  const policy = data.policy
  return (
    <div className="people-columns">
      <section className="card">
        <h2>Agent permissions</h2>
        <p>
          {policy
            ? 'Limits apply to this business only.'
            : 'Existing Skills permissions apply until you save a policy.'}{' '}
          The existing Skills settings and connection requirements still apply.
        </p>
        <form
          key={JSON.stringify(policy)}
          onSubmit={(e) => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            if (confirm('Apply these tools and monthly budget to this business?'))
              submit({
                op: 'policy',
                agent: form.get('agent'),
                cap: Math.round(Number(form.get('cap')) * 100),
                tools: form.getAll('tools'),
                confirmed: true,
              })
          }}
        >
          <label>
            Agent name
            <input required name="agent" maxLength={120} defaultValue={policy?.agent ?? 'Desk'} />
          </label>
          <label>
            Monthly limit in USD
            <input
              name="cap"
              type="number"
              step="0.01"
              min="0"
              max="10000"
              required
              defaultValue={policy ? policy.cap / 100 : 0}
            />
          </label>
          {tools.map((tool: Tool) => (
            <label key={tool} className="people-check">
              <input
                type="checkbox"
                name="tools"
                value={tool}
                defaultChecked={
                  policy?.tools.includes(tool) ?? !['telegram', 'transcribe'].includes(tool)
                }
              />
              {toolLabels[tool]}
            </label>
          ))}
          <small>
            Desk reserves $0.10 per request. A zero limit pauses paid tools. Unknown or failed calls
            retain the reservation. Based on Desk’s estimated rates, independent of provider
            billing.
          </small>
          <button className="primary">Approve policy</button>
        </form>
      </section>
      <section className="card">
        <h2>Usage this month</h2>
        <p>
          {rate(data.spent)} used or reserved ·{' '}
          {policy ? rate(policy.cap * 10000) + ' limit' : 'No Desk cap'} · UTC
        </p>
        <h3>Recent requests</h3>
        {!data.usage.length && <p>No requests recorded.</p>}
        {data.usage.map((u, i) => (
          <div className="people-line" key={i}>
            <strong>
              {u.agent} · {toolLabels[u.tool]}
            </strong>
            <small>
              {format(u.recorded)} · {u.state} · {rate(+u.micro_usd)}
            </small>
            <small>Source · {u.source}</small>
          </div>
        ))}
      </section>
    </div>
  )
}
