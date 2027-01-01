import { Receptionist } from './phone.tsx'
import { CommerceDesk } from './commerce.tsx'
import { Automation } from './automation.tsx'
import { SupportDesk } from './support.tsx'
import { Visits } from './visits.tsx'
import PerformanceReport from './performance.tsx'
import SocialSettings from './social.tsx'
import { DailyPage } from './today.tsx'
import { People, StaffWorkspace } from './people.tsx'
import { TeamLogin } from './team-login.tsx'
import type { Staff } from '../../packages/contracts/people.ts'
import { SettingsShortcuts } from './settings-shortcuts.tsx'
import { trial, live, preparing, connectionsPaused } from './business.ts'
import { businessFetch, primaryBusiness, activeBusiness, switchBusiness } from './business.ts'
import { useDirectory } from './directory.ts'
import { useUpdates, UpdateSettings, UpdatePrompt, ReleaseLink } from './updates.tsx'
import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider, useQuery, useMutation } from '@tanstack/react-query'
import {
  ArrowRight,
  Inbox,
  Mail,
  FileText,
  House,
  UsersRound,
  Columns3,
  BriefcaseBusiness,
  Bell,
  Palette,
  ChartNoAxesColumn,
  Settings,
  Power,
  LayoutGrid,
  ArrowUpRight,
  Layers,
  ShieldCheck,
  Plus,
  Search,
  Check,
  ChevronRight,
  Copy,
  CalendarDays,
  TriangleAlert,
  X,
  Layers3,
} from 'lucide-react'
import type { Directory } from '../../packages/contracts/accounts.ts'
import type { Case, Today } from '../../packages/contracts/index.ts'
import '@fontsource-variable/inter/index.css'
import {
  Avatar,
  Badge,
  Source,
  Overview,
  Priorities,
  Trend,
  Ring,
  Health,
  Recent,
} from './widgets.tsx'
import { date, urgency, contacts, outstanding } from './activity.ts'
import './style.css'

import { DeskLogo } from './desk-logo.tsx'
import { useAppearance } from './appearance.tsx'
import { client } from './startup.ts'
import { RecoveryDialog } from './recovery.tsx'
import { displayPreference } from './theme.ts'

// Keep login and the sample dashboard independent of the inbox and sales tools.
const Billing = React.lazy(() => import('./billing.tsx'))
const SystemHealth = React.lazy(() => import('./health.tsx'))
const GuidedSetup = React.lazy(() => import('./setup.tsx'))
const Accounts = React.lazy(async () => ({ default: (await import('./accounts.tsx')).Accounts }))
const SalesPage = React.lazy(async () => ({ default: (await import('./sales.tsx')).SalesPage }))
const SalesReport = React.lazy(async () => ({ default: (await import('./sales.tsx')).SalesReport }))
const SalesNotice = React.lazy(async () => ({ default: (await import('./sales.tsx')).SalesNotice }))
const SkillsPage = React.lazy(async () => ({ default: (await import('./agent.tsx')).SkillsPage }))
const AgentReport = React.lazy(async () => ({ default: (await import('./agent.tsx')).AgentReport }))
const Connections = React.lazy(async () => ({
  default: (await import('./connections.tsx')).Connections,
}))
const ReviewPane = React.lazy(async () => ({ default: (await import('./review.tsx')).ReviewPane }))
const Ledger = React.lazy(async () => ({ default: (await import('./review.tsx')).Ledger }))
const Pilot = React.lazy(async () => ({ default: (await import('./pilot.tsx')).Pilot }))
const InboxReport = React.lazy(async () => ({
  default: (await import('./inbox-metrics.tsx')).InboxReport,
}))
const Hostinger = React.lazy(async () => ({ default: (await import('./shadow.tsx')).Hostinger }))
const HostingerOverview = React.lazy(async () => ({
  default: (await import('./shadow.tsx')).HostingerOverview,
}))

// Keep navigation usable if a view's chunk is unavailable after a deployment.
class View extends React.Component<React.PropsWithChildren> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return (
      <div className="view">
        {this.state.failed ? (
          <div className="blank" role="alert">
            This view could not be loaded.
            <button className="ag-link" onClick={() => location.reload()}>
              Reload Desk
            </button>
          </div>
        ) : (
          <React.Suspense fallback={<div role="status">Loading view…</div>}>
            {this.props.children}
          </React.Suspense>
        )}
      </div>
    )
  }
}

async function post(path: string, data: unknown) {
  const response = await businessFetch('/v1/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Desk': '1' },
    body: JSON.stringify(data),
  })
  const result: unknown = await response.json().catch(() => null)
  if (!result || typeof result !== 'object')
    throw Error('Unexpected server response. Please retry.')
  if (!response.ok) {
    throw Error(
      'error' in result && typeof result.error === 'string'
        ? result.error
        : 'Request failed. Please retry.',
    )
  }
  return result
}
function Brand() {
  return (
    <div className="brand">
      <span>
        <Layers3 size={23} strokeWidth={2.4} />
      </span>
      Terra Desk
    </div>
  )
}
function Login() {
  const browser = location.protocol === 'https:'
  const [team, setTeam] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const loginCommand = trial ? 'bash scripts/vps.sh login' : 'npm.cmd run login'
  const [code, setCode] = useState(''),
    [remember, setRemember] = useState(!browser),
    [otp, setOtp] = useState(''),
    [second, setSecond] = useState(false),
    [copied, copy] = useState(false),
    [copyError, setCopyError] = useState(false)
  const login = useMutation({
    mutationFn: () =>
      post(
        'login',
        browser
          ? { email: email.trim(), password, otp, remember }
          : { code: code.trim(), otp, remember },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ['today'] }),
    onError: (e) => {
      if (browser) setOtp('')
      else if (e.message.includes('authenticator')) setSecond(true)
    },
  })
  if (team) return <TeamLogin close={() => setTeam(false)} />
  return (
    <main className="welcome">
      <div className="access">
        <aside>
          <Brand />
          <div className="art">
            <div>
              <Mail size={80} strokeWidth={1.4} />
            </div>
            <span>
              <Check size={36} strokeWidth={3} />
            </span>
          </div>
          <div>
            <h1>Enquiry desk</h1>
            <p>Review incoming project requests and keep track of response deadlines.</p>
          </div>
        </aside>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            login.mutate()
          }}
        >
          <div className="eyebrow">
            <ShieldCheck size={16} />{' '}
            {browser
              ? 'Terra Desk · Owner access'
              : trial
                ? 'Terra Desk · VPS trial'
                : 'Local workspace'}
          </div>
          <h2>Sign in</h2>
          {browser ? (
            <>
              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  required
                  maxLength={254}
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  maxLength={256}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            </>
          ) : (
            <>
              <p>
                Run this command{' '}
                {trial ? 'on the VPS in the terra-desk folder' : 'in the project terminal'} to get a
                single-use code. It expires in five minutes.
              </p>
              <button
                className="command"
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(loginCommand)
                    copy(true)
                    setCopyError(false)
                  } catch {
                    copy(false)
                    setCopyError(true)
                  }
                }}
              >
                {loginCommand} {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
              {copyError && <p role="alert">Clipboard unavailable. Copy the command manually.</p>}
              <label>
                Access code
                <input
                  type="password"
                  autoComplete="one-time-code"
                  required
                  placeholder="Paste your code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            </>
          )}
          {(browser || second) && (
            <label>
              Authenticator code
              <input
                required
                inputMode="numeric"
                name="otp"
                autoComplete="one-time-code"
                placeholder="6 digits from your app"
                pattern="[0-9]{6}"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
              />
            </label>
          )}
          <label className="remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            Keep me signed in for 30 days
          </label>
          {login.error && <p role="alert">{login.error.message}</p>}
          <button className="primary" disabled={login.isPending}>
            Open desk <ArrowRight size={18} />
          </button>
          <small>
            {remember ? 'Use only on a private device.' : 'You’ll be signed out after one hour.'}
          </small>
          {browser && live && (
            <button type="button" onClick={() => setTeam(true)}>
              Staff sign in or join
            </button>
          )}
          {browser && !preparing && (
            <button
              className="forgot-password"
              type="button"
              disabled={login.isPending}
              onClick={() => {
                setPassword('')
                setOtp('')
                login.reset()
                setRecovering(true)
              }}
            >
              Forgot password?
            </button>
          )}
        </form>
      </div>
      {recovering && <RecoveryDialog reset close={() => setRecovering(false)} />}
    </main>
  )
}
function Detail({ item }: { item: Case }) {
  const info = item.info
  return (
    <article className="card" aria-label="Enquiry details">
      <div className="row">
        <div className="source">
          <Source item={item} />
        </div>
        <Badge item={item} />
      </div>
      <h2>{info.subject}</h2>
      <div className="line">
        <Avatar item={item} />
        <div>
          <strong>{info.name}</strong>
          <div className="muted">{info.email}</div>
        </div>
      </div>
      {info.flags.map((f) => (
        <p className="alert" key={f}>
          {f}
        </p>
      ))}
      <div className="body">{info.details}</div>
      <dl>
        {Object.entries({
          Company: info.company,
          Phone: info.phone,
          Budget: info.budget,
          Timeline: info.timeline,
          Received: date(item.received),
          'Reply by': date(item.due),
        })
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      <ReviewPane key={item.id} item={item} />
      <div className="foot">
        <span>{live ? 'Owner' : 'Local owner'}</span>
        <span>Case {item.id.slice(0, 8).toUpperCase()}</span>
      </div>
    </article>
  )
}
const links = [
  { name: 'Overview', Icon: House },
  { name: 'Search', Icon: Search },
  { name: 'Enquiries', Icon: Inbox },
  { name: 'Services', Icon: Layers },
  { name: 'Contacts', Icon: UsersRound },
  { name: 'Sales', Icon: BriefcaseBusiness },
  { name: 'Pipeline', Icon: Columns3 },
  { name: 'Reports', Icon: ChartNoAxesColumn },
]
const tabs = primaryBusiness
  ? ['Overview', 'Today', 'Enquiries', 'Contacts', 'Sales', 'Jobs', 'Invoices', 'Reports', 'Skills']
  : ['Overview', 'Today', 'Sales', 'Jobs', 'Invoices', 'Reports', 'Skills']
const extra = primaryBusiness
  ? [
      'Support',
      'Automation',
      'Commerce',
      'Receptionist',
      'Pilot',
      'Pipeline',
      'Services',
      'CRM',
      'Usage',
      'Settings',
    ]
  : ['Support', 'Automation', 'Commerce', 'Receptionist', 'Settings']
const stages = ['On track', 'Due soon', 'Overdue']
const pageLinks = new Map([
  ['Settings', '#settings'],
  ['Today', '#today'],
  ['People', '#people'],
  ['Guided setup', '#setup'],
  ['System Health', '#health'],
  ['Hostinger', '#hostinger'],
  ['Reports', '#reports'],
  ['Skills', '#skills'],
  ['Sales', '#sales'],
  ['Jobs', '#jobs'],
  ['Support', '#support'],
  ['Automation', '#automation'],
  ['Commerce', '#commerce'],
  ['Receptionist', '#receptionist'],
  ['Invoices', '#invoices'],
])
function linkedPage(shadow: boolean | undefined) {
  for (const [name, hash] of pageLinks) {
    if (hash === location.hash && (name !== 'Hostinger' || shadow)) return name
  }
}
function Workspace({ data }: { data: Today | undefined }) {
  // Either protected response confirms the session. The directory often arrives first.
  const directory = useDirectory()
  const appearance = useAppearance(Boolean(data || directory.data?.businesses))
  if (!data || !appearance.ready) return null
  return (
    <Dashboard
      data={data}
      setup={directory.data?.setup}
      businesses={directory.data?.businesses ?? []}
      appearance={appearance}
    />
  )
}

function Dashboard({
  data,
  setup,
  businesses,
  appearance,
}: {
  data: Today
  setup: Directory['setup']
  businesses: Directory['businesses']
  appearance: ReturnType<typeof useAppearance>
}) {
  React.useLayoutEffect(() => {
    const bar = document.getElementById('desk-progress')
    bar?.setAttribute('aria-valuenow', '3')
    bar?.style.setProperty('--progress', '1')
  }, [])
  const currentName =
    businesses.find((b) => b.id === activeBusiness)?.name ??
    (primaryBusiness ? 'Example Studio' : 'Business')
  const [invoiceSource, setInvoiceSource] = useState('')
  const [page, setPage] = useState(() => linkedPage(data.shadow) ?? 'Overview')
  const [filter, setFilter] = useState('All'),
    [search, setSearch] = useState(''),
    [selected, select] = useState('')
  const updates = useUpdates()
  const [socialRules, setSocialRules] = useState(false)
  const [panel, setPanel] = useState('')
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  function editAppearance() {
    setPanel('')
    appearance.open()
  }
  const [message, setMessage] = useState('')
  const [motion, setMotion] = useState(() => displayPreference('motion'))
  const [contrast, setContrast] = useState(() => displayPreference('contrast'))
  const tools = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const cases = data.cases
  const availableBusinesses = businesses.map((b) => b.id).join(',')
  useEffect(() => {
    function followLink() {
      const socialTarget = location.hash.match(/^#social\/(main|[0-9a-f-]{36})$/)?.[1]
      if (socialTarget && data.shadow) {
        if (socialTarget !== activeBusiness) {
          if (availableBusinesses.split(',').includes(socialTarget)) switchBusiness(socialTarget)
          return
        }
        setPanel('')
        setPage('Hostinger')
        window.dispatchEvent(new Event('desk-social'))
        return
      }
      const target = location.hash.match(/^#today\/(main|[0-9a-f-]{36})$/)?.[1]
      if (target) {
        if (target !== activeBusiness) {
          if (availableBusinesses.split(',').includes(target)) switchBusiness(target)
          return
        }
        history.replaceState(null, '', '#today')
      }
      if (location.hash === '#forms') {
        location.replace('/forms/')
        return
      }
      const next = linkedPage(data.shadow)
      if (next) {
        setPanel('')
        setPage(next)
      } else if (!location.hash) {
        setPage((current) => (pageLinks.has(current) ? 'Overview' : current))
      }
    }
    followLink()
    window.addEventListener('hashchange', followLink)
    return () => window.removeEventListener('hashchange', followLink)
  }, [data.shadow, availableBusinesses])
  function go(target: string, source = 'All', item?: Case) {
    if (pageLinks.has(target) || linkedPage(data.shadow)) {
      history.replaceState(
        null,
        '',
        location.pathname + location.search + (pageLinks.get(target) ?? ''),
      )
    }
    setPanel('')
    setPage(target === 'Search' ? 'Enquiries' : target)
    setFilter(source)
    setSearch('')
    select(item?.id ?? '')
    window.scrollTo({ top: 0 })
    if (target === 'Search') requestAnimationFrame(() => input.current?.focus())
  }
  function open(item: Case) {
    go('Enquiries', 'All', item)
  }
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!tools.current?.contains(e.target as Node)) setPanel('')
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanel('')
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 5000)
    return () => clearTimeout(timer)
  }, [message])
  const add = useMutation({
    mutationFn: (source: string) => post('fixtures', { source }),
    onSuccess: () => {
      setPanel('')
      setMessage('Sample submitted. The inbox will update automatically.')
      setFilter('All')
      setSearch('')
      client.invalidateQueries({ queryKey: ['today'] })
    },
    onError: (e) => {
      setPanel('')
      setMessage(e.message)
    },
  })
  const rememberSession = useMutation({
    mutationFn: () => post('session/remember', {}),
    onSuccess: () => client.invalidateQueries({ queryKey: ['today'] }),
  })
  const logout = useMutation({
    mutationFn: () => post('logout', {}),
    onSuccess: () => {
      try {
        for (const key of Object.keys(sessionStorage)) {
          if (key.startsWith('desk.setup.v1.')) sessionStorage.removeItem(key)
        }
      } catch {
        // Storage can be unavailable in private browsing. Always finish signing out.
      }
      client.clear()
      location.reload()
    },
    onError: (e) => setMessage(e.message),
  })
  const matches = cases.filter(
    (c) =>
      (filter === 'All' ||
        (filter === 'Pending review' && outstanding(c)) ||
        filter === urgency(c) ||
        filter === (c.source === 'imap' ? 'Email' : 'Quote form')) &&
      [c.info.name, c.info.email, c.info.subject, c.info.company]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const item = matches.find((c) => c.id === selected) ?? matches[0]
  const people = contacts(matches)
  const groups = new Map<string, Case[]>()
  for (const c of matches) {
    const name = c.source === 'imap' ? 'Email enquiries' : c.info.subject
    const group = groups.get(name) ?? []
    group.push(c)
    groups.set(name, group)
  }
  const alerts = cases.filter(
    (c) =>
      outstanding(c) &&
      (urgency(c) !== 'On track' ||
        c.info.flags.length ||
        ['failed', 'held'].includes(c.review ?? '') ||
        ['blocked', 'unknown'].includes(c.delivery ?? '')),
  )
  const problem = (!preparing && (!data.mail || !data.worker)) || data.dead > 0
  const filters = (
    <div className="filters">
      <label className="search">
        <Search />
        <input
          ref={input}
          type="search"
          aria-label="Search enquiries"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={page === 'Contacts' ? 'Search contacts' : 'Search enquiries'}
        />
      </label>
      <nav aria-label="Filter by source" className="segments">
        {['All', 'Quote form', 'Email'].map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
      </nav>
      {(filter === 'Pending review' || stages.includes(filter)) && (
        <button className="tag" onClick={() => setFilter('All')}>
          {filter}
          <X />
        </button>
      )}
    </div>
  )
  const empty = (
    <div className="blank">
      <Inbox />
      <strong>{cases.length ? 'No matching enquiries' : 'No enquiries yet'}</strong>
      <p>
        {cases.length
          ? 'Try a different search or filter.'
          : live
            ? 'Open the Unified Inbox to see customer messages.'
            : preparing
              ? 'New enquiries are paused during VPS preparation.'
              : 'Use the plus button to add a sample.'}
      </p>
    </div>
  )
  return (
    <main className={'shell ' + (motion ? '' : 'still ') + (contrast ? 'contrast' : '')}>
      <aside className="rail" aria-label="Workspace">
        {links
          .filter(
            (link) => primaryBusiness || tabs.includes(link.name) || link.name === 'Enquiries',
          )
          .map(({ Icon, name }) => (
            <button
              key={name}
              data-tip={name}
              aria-label={name}
              aria-current={page === name ? 'page' : undefined}
              onClick={() => go(!primaryBusiness && name === 'Enquiries' ? 'Hostinger' : name)}
            >
              <Icon />
            </button>
          ))}
        <div className="space" />
        <button
          aria-label="Settings"
          data-tip="Settings"
          aria-current={page === 'Settings' ? 'page' : undefined}
          onClick={() => go('Settings')}
        >
          <Settings />
        </button>
        <button aria-label="Sign out" data-tip="Sign out" onClick={() => logout.mutate()}>
          <Power />
        </button>
      </aside>
      <div className="workspace">
        <UpdatePrompt updates={updates} />
        <header>
          <div className="tabs">
            {tabs.map((t) => (
              <button key={t} aria-current={t === page ? 'page' : undefined} onClick={() => go(t)}>
                {t}
              </button>
            ))}
            <button title="Open Terra Forms" onClick={() => location.assign('/forms/')}>
              Forms ↗
            </button>
          </div>
          <div className="controls top" ref={tools}>
            {data.shadow ? (
              <button
                className="stamp shadow-link"
                aria-label="Open unified inbox"
                onClick={() => go('Hostinger')}
              >
                <span />
                {page === 'Hostinger' ? 'Unified Inbox' : 'Open unified inbox'}
              </button>
            ) : (
              <div className="stamp">
                <span />
                Local · Samples only
              </div>
            )}
            <button
              className="round"
              title="Appearance"
              aria-label="Appearance"
              aria-haspopup="dialog"
              onClick={editAppearance}
            >
              <Palette />
            </button>
            {[
              { title: 'Add sample', Icon: Plus },
              { title: 'All views', Icon: LayoutGrid },
              { title: 'Notifications', Icon: Bell },
              { title: 'Account', Icon: UsersRound },
            ]
              .filter(
                (item) => (primaryBusiness && !preparing && !live) || item.title !== 'Add sample',
              )
              .map(({ title, Icon }) => (
                <button
                  key={title}
                  className={'round ' + (title === 'Account' ? 'profile' : '')}
                  title={title}
                  aria-label={title}
                  aria-expanded={panel === title}
                  onClick={() => setPanel(panel === title ? '' : title)}
                >
                  {title === 'Account' ? (
                    setup?.logo ? (
                      <DeskLogo pixels={setup.logo} size={28} />
                    ) : primaryBusiness ? (
                      'TC'
                    ) : (
                      currentName.slice(0, 2).toUpperCase()
                    )
                  ) : (
                    <Icon />
                  )}
                  {title === 'Notifications' &&
                    (alerts.length > 0 || problem || updates.available) && <i />}
                </button>
              ))}
            {panel && (
              <div className="popover">
                {panel === 'Add sample' && (
                  <>
                    <h3>Add sample</h3>
                    <button disabled={add.isPending} onClick={() => add.mutate('form')}>
                      <FileText />
                      Quote form
                    </button>
                    <button disabled={add.isPending} onClick={() => add.mutate('imap')}>
                      <Mail />
                      IMAP email
                    </button>
                  </>
                )}
                {panel === 'All views' && (
                  <>
                    <button onClick={() => location.assign('/forms/')}>
                      Terra Forms <ArrowUpRight />
                    </button>
                    {[...(data.shadow ? ['Hostinger'] : []), ...tabs, ...extra].map((name) => (
                      <button key={name} onClick={() => go(name)}>
                        {name}
                        <ArrowUpRight />
                      </button>
                    ))}
                  </>
                )}
                {panel === 'Notifications' && (
                  <>
                    <h3>Notifications</h3>
                    {problem && <button onClick={() => go('Settings')}>Check intake status</button>}
                    {updates.available && <ReleaseLink tag={updates.available} />}
                    {!problem && !alerts.length && !updates.available && (
                      <p>No alerts right now.</p>
                    )}
                    {alerts.map((c) => (
                      <button key={c.id} onClick={() => open(c)}>
                        {c.info.name} · {c.info.flags[0] ?? urgency(c)}
                      </button>
                    ))}
                  </>
                )}
                {panel === 'Account' && (
                  <>
                    <h3>{currentName}</h3>
                    <a
                      className="ag-link"
                      href="/help/index.html"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Help centre ↗
                    </a>
                    <p>
                      {data.owner} ·{' '}
                      {page === 'Hostinger'
                        ? 'Unified Inbox'
                        : page === 'Skills'
                          ? 'Agent skills'
                          : page === 'Sales'
                            ? 'Sales'
                            : primaryBusiness && !live
                              ? 'Samples only'
                              : page}
                    </p>
                    {data.rememberedUntil ? (
                      <p role="status">
                        Signed in until{' '}
                        {new Date(data.rememberedUntil).toLocaleString('en-GB', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </p>
                    ) : (
                      <>
                        <button
                          disabled={rememberSession.isPending}
                          onClick={() => rememberSession.mutate()}
                        >
                          <ShieldCheck />
                          Keep me signed in for 30 days
                        </button>
                        {rememberSession.error && (
                          <p role="alert">{rememberSession.error.message}</p>
                        )}
                      </>
                    )}
                    <button onClick={() => go('Settings')}>
                      <Settings />
                      Settings
                    </button>
                    {location.protocol === 'https:' && !preparing && (
                      <button
                        onClick={() => {
                          setPanel('')
                          setRecoveryOpen(true)
                        }}
                      >
                        <ShieldCheck />
                        Password recovery
                      </button>
                    )}
                    <button onClick={() => logout.mutate()}>
                      <Power />
                      Sign out
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </header>
        {message && <div role="status">{message}</div>}
        {problem && (
          <div role="alert">
            <TriangleAlert /> {!preparing && !data.mail ? 'Mailbox offline. ' : ''}
            {!preparing && !data.worker ? 'Worker offline. ' : ''}
            {data.dead > 0 ? data.dead + ' failed jobs.' : ''}
          </div>
        )}
        <View key={page}>
          {preparing && (
            <div className="trial-banner" role="status">
              <ShieldCheck size={16} />
              Terra Desk · VPS preparation · Read-only. Inbox connections, AI and sending are
              paused.
            </div>
          )}
          {trial && (
            <div className="trial-banner">
              <ShieldCheck size={16} />
              Terra Desk · VPS trial · Sample data only · Live connections, paid AI and external
              sending are off.
            </div>
          )}
          {businesses.length > 1 && (
            <div className="workspace-picker">
              <Layers size={16} />
              <label htmlFor="workspace">Business</label>
              <select
                id="workspace"
                aria-label="Active business"
                value={activeBusiness}
                onChange={(e) => switchBusiness(e.target.value)}
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <a href="#settings">
                Manage accounts <ArrowUpRight size={13} />
              </a>
            </div>
          )}
          {page === 'Overview' ? (
            <>
              <h1 className="sr">Today</h1>
              {!preparing && !setup?.finished && (trial || businesses.length > 0) && (
                <button className="ag-link" onClick={() => go('Guided setup')}>
                  {setup ? 'Resume guided setup' : 'Start guided setup'} →
                </button>
              )}
              {data.shadow && (
                <>
                  <SalesNotice />
                  <HostingerOverview onOpen={() => go('Hostinger')} />
                  {primaryBusiness && !live && <h3 className="sample-divider">Sample enquiries</h3>}
                </>
              )}
              {primaryBusiness && !live && <Overview data={data} go={go} />}
            </>
          ) : page === 'Hostinger' ? (
            <Hostinger report={() => go('Reports')} samples={() => go('Enquiries')} />
          ) : page === 'Invoices' ? null : (
            <div className="page-title">
              <h1>{page}</h1>
              {['Enquiries', 'Usage', 'CRM', 'Pilot'].includes(page) ? (
                <div className="review-actions">
                  {data.shadow && page === 'Enquiries' && (
                    <button onClick={() => go('Hostinger')}>Hostinger</button>
                  )}
                  {['Enquiries', 'Pilot', 'CRM', 'Usage']
                    .filter((n) => n !== page)
                    .map((n) => (
                      <button key={n} onClick={() => go(n)}>
                        {n}
                      </button>
                    ))}
                </div>
              ) : (
                <span>{date(new Date().toISOString(), 'heading')}</span>
              )}
            </div>
          )}

          {page === 'Sales' && (
            <SalesPage
              onInvoice={(id) => {
                setInvoiceSource(id)
                go('Invoices')
              }}
            />
          )}
          {page === 'Invoices' && (
            <Billing source={invoiceSource} clear={() => setInvoiceSource('')} />
          )}
          {data.shadow && ['CRM', 'Pipeline', 'Contacts'].includes(page) && (
            <div className="sales-banner">
              <a href="#sales">Open live sales & customers ↗</a>
              {!live && <small>Sample workspace below</small>}
            </div>
          )}
          {page === 'Skills' && <SkillsPage />}
          {page === 'Pilot' && <Pilot cases={cases} open={open} />}
          {(page === 'CRM' || page === 'Usage') && <Ledger page={page} cases={cases} open={open} />}
          {page === 'Enquiries' && (
            <>
              {filters}
              <div className="split">
                <div className="card list">
                  {matches.map((c) => (
                    <button
                      className="case"
                      key={c.id}
                      aria-pressed={c.id === item?.id}
                      onClick={() => select(c.id)}
                    >
                      <div className="between">
                        <strong>{c.info.name}</strong>
                        <time>{date(c.received, 'short')}</time>
                      </div>
                      <span>{c.info.subject}</span>
                      <div className="between">
                        <Source item={c} />
                        <small>
                          {c.pilot ? 'Pilot · ' : ''}
                          {c.manual
                            ? 'Replied'
                            : c.delivery === 'accepted'
                              ? 'In Mailpit'
                              : (c.delivery ?? (c.review === 'ready' ? 'Draft ready' : c.review))}
                          {c.crm ? ' · CRM' : ''}
                        </small>
                        <ChevronRight />
                      </div>
                    </button>
                  ))}
                  {!item && empty}
                </div>
                {item ? (
                  <Detail key={item.id} item={item} />
                ) : (
                  <div className="card blank">Select an enquiry to view the details.</div>
                )}
              </div>
            </>
          )}
          {page === 'Reports' && <PerformanceReport />}
          {page === 'Reports' && data.shadow && (
            <>
              <InboxReport open={() => go('Hostinger')} />
              <Accounts report />
              <SalesReport />
              <AgentReport />
              {primaryBusiness && !live && <h3 className="sample-divider">Sample enquiries</h3>}
            </>
          )}
          {primaryBusiness && ['Pipeline', 'Contacts', 'Services', 'Reports'].includes(page) && (
            <Priorities cases={cases} go={go} />
          )}
          {['Pipeline', 'Contacts', 'Services'].includes(page) && filters}
          {page === 'Contacts' && (
            <section className="card table">
              <div className="record labels">
                <span>Contact</span>
                <span>Company</span>
                <span>Enquiries</span>
                <span>Next deadline</span>
                <span>Status</span>
              </div>
              {people.map((group) => {
                const c = group[0]!
                return (
                  <button
                    className="record"
                    key={c.id}
                    onClick={() => {
                      go('Enquiries')
                      setSearch(c.info.email)
                      select(c.id)
                    }}
                  >
                    <div className="person">
                      <Avatar item={c} />
                      <div>
                        <strong>{c.info.name}</strong>
                        <small>{c.info.email}</small>
                      </div>
                    </div>
                    <span>{c.info.company || '—'}</span>
                    <span>{group.length}</span>
                    <span>{date(c.due, 'short')}</span>
                    <Badge item={c} />
                  </button>
                )
              })}
              {!matches.length && empty}
            </section>
          )}
          {page === 'Pipeline' && (
            <div className="columns">
              {stages.map((stage) => {
                const items = matches.filter((c) => urgency(c) === stage)
                return (
                  <section className="card lane" key={stage}>
                    <h3>
                      {stage} · {items.length}
                    </h3>
                    {items.map((c) => (
                      <button className="ticket" key={c.id} onClick={() => open(c)}>
                        <strong>{c.info.subject}</strong>
                        <div className="person">
                          <Avatar item={c} />
                          {c.info.name}
                        </div>
                        <small>Due {date(c.due)}</small>
                      </button>
                    ))}
                    {!items.length && <p>No enquiries</p>}
                  </section>
                )
              })}
            </div>
          )}
          {page === 'Services' && (
            <div className="tiles">
              {[...groups.entries()].map(([name, items], i) => (
                <button
                  className="card service"
                  key={name}
                  onClick={() => {
                    go('Enquiries', items[0]!.source === 'imap' ? 'Email' : 'Quote form')
                    if (items[0]!.source === 'form') setSearch(name)
                  }}
                >
                  <div className={'tint' + (i % 6)}>
                    {items[0]!.source === 'imap' ? <Mail /> : <Layers />}
                  </div>
                  <strong>{name}</strong>
                  <small>{items.filter(outstanding).length} pending review</small>
                  <ArrowUpRight />
                </button>
              ))}
              {!matches.length && empty}
            </div>
          )}
          {primaryBusiness && page === 'Reports' && (
            <div className="reports">
              <Trend cases={cases} />
              <Ring cases={cases} />
              <Recent cases={cases} go={go} />
              <Health data={data} />
            </div>
          )}
          {page === 'System Health' && <SystemHealth business={currentName} updates={updates} />}
          {page === 'Guided setup' && (
            <GuidedSetup
              business={currentName}
              recover={() => setRecoveryOpen(true)}
              inbox={Boolean(data.shadow)}
            />
          )}
          {page === 'Receptionist' && (
            <Receptionist key={activeBusiness} business={activeBusiness} />
          )}
          {page === 'Commerce' && <CommerceDesk key={activeBusiness} business={activeBusiness} />}
          {page === 'Automation' && <Automation key={activeBusiness} business={activeBusiness} />}
          {page === 'Support' && <SupportDesk business={activeBusiness} />}
          {page === 'Jobs' && <Visits />}
          {page === 'Today' && <DailyPage business={activeBusiness} />}
          {page === 'People' && <People />}
          {page === 'Contacts' && (
            <div className="people-toolbar">
              <button onClick={() => go('People')}>
                <UsersRound /> Customer timelines <ArrowRight />
              </button>
            </div>
          )}
          {page === 'Settings' && (
            <>
              <SettingsShortcuts go={go} editAppearance={editAppearance} />
              <div className="people-toolbar card" style={{ padding: 'var(--pad)' }}>
                <div>
                  <h3>Telephone receptionist</h3>
                  <small>Practise calls, review callbacks and manage the test line</small>
                </div>
                <button onClick={() => go('Receptionist')}>Open receptionist</button>
              </div>
              <div className="people-toolbar card" style={{ padding: 'var(--pad)' }}>
                <div>
                  <h3>Commerce</h3>
                  <small>Bookkeeping, Shopify, returns and integrations</small>
                </div>
                <button onClick={() => go('Commerce')}>Open commerce</button>
              </div>
              <div className="people-toolbar card" style={{ padding: 'var(--pad)' }}>
                <div>
                  <h3>Automation</h3>
                  <small>Workflow rules, repeat jobs, industry templates and feedback</small>
                </div>
                <button onClick={() => go('Automation')}>Open automation</button>
              </div>
              <div className="people-toolbar card" style={{ padding: 'var(--pad)' }}>
                <div>
                  <h3>Customer support</h3>
                  <small>Tickets, client portals, knowledge and customer Telegram</small>
                </div>
                <button onClick={() => go('Support')}>Open support</button>
              </div>
              {socialRules ? (
                <SocialSettings setup back={() => setSocialRules(false)} />
              ) : (
                <div className="people-toolbar card" style={{ padding: 'var(--pad)' }}>
                  <div>
                    <h3>Social Inbox</h3>
                    <small>Connected posts, comment qualification and keyword triggers</small>
                  </div>
                  <button onClick={() => setSocialRules(true)}>Social media rules</button>
                </div>
              )}
              <div className="people-toolbar card" style={{ padding: 'var(--pad)' }}>
                <div>
                  <h3>
                    <UsersRound /> People and access
                  </h3>
                  <small>Customer timelines, staff permissions, AI limits and history</small>
                </div>
                <button className="people-refresh" onClick={() => go('People')}>
                  Open people <ArrowRight />
                </button>
              </div>
              <UpdateSettings updates={updates} />
              {connectionsPaused ? <Accounts /> : <Connections post={post} />}
              <div className="columns">
                <section className="card settings">
                  <h3>Display</h3>
                  {['Motion', 'Higher contrast'].map((label, index) => (
                    <div className="between" key={label}>
                      {label}
                      <button
                        className="toggle"
                        role="switch"
                        aria-label={label}
                        aria-checked={index ? contrast : motion}
                        onClick={() => {
                          const key = index ? 'contrast' : 'motion'
                          const enabled = index ? !contrast : !motion
                          if (index) setContrast(enabled)
                          else setMotion(enabled)
                          try {
                            localStorage.setItem(key, enabled ? 'on' : 'off')
                          } catch {
                            setMessage(
                              'Site storage is unavailable. This change lasts until you reload.',
                            )
                          }
                        }}
                      >
                        <span />
                      </button>
                    </div>
                  ))}
                </section>
                {primaryBusiness && <Health data={data} />}
                <section className="card settings">
                  {primaryBusiness ? (
                    <>
                      <Brand />
                      <p>Hostinger sends require your approval. Sample replies go to Mailpit.</p>
                    </>
                  ) : (
                    <>
                      <h3>{currentName}</h3>
                      <p>
                        Only accounts connected to this business can receive messages or send
                        approved replies here.
                      </p>
                    </>
                  )}
                  <p>Response hours are 09:00–17:00, Monday to Friday, London time.</p>
                </section>
              </div>
            </>
          )}
        </View>
        <footer>
          <span>
            <Layers3 />
            {currentName}
          </span>
          <span>
            <CalendarDays />
            {date(new Date().toISOString(), 'heading')}
          </span>
          <span>Europe/London</span>
        </footer>
      </div>
      {appearance.dialog}
      {recoveryOpen && <RecoveryDialog reset={false} close={() => setRecoveryOpen(false)} />}
    </main>
  )
}
function App() {
  const { data, isError, refetch } = useQuery<Today | { staff: Staff } | null>({
    queryKey: ['today'],
    queryFn: async () => {
      const r = await businessFetch('/v1/cases')
      if (r.status === 401 || r.status === 403) {
        // Drop stale workspace responses before a new sign-in can reuse them.
        client.removeQueries({ queryKey: ['desk'] })
        client.removeQueries({ queryKey: ['inbox-filter'] })
        return null
      }
      if (!r.ok) throw Error()
      return r.json()
    },
    retry: 1,
    refetchInterval: (query) => (query.state.data === null ? false : 4000),
  })
  if (isError && !data)
    return (
      <div className="blank">
        Desk unavailable
        {!primaryBusiness && (
          <button onClick={() => switchBusiness('main')}>Return to primary business</button>
        )}
        <button onClick={() => refetch()}>Retry</button>
      </div>
    )
  if (data && 'staff' in data) return <StaffWorkspace staff={data.staff} />
  return data === null ? (
    <Login />
  ) : (
    <>
      {isError && (
        <div role="alert" className="refresh-warning">
          Refresh interrupted. Showing the last available information.{' '}
          <button onClick={() => refetch()}>Retry refresh</button>
        </div>
      )}
      <Workspace data={data} />
    </>
  )
}
export function mount() {
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}
