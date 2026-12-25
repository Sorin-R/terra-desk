import { businessFetch, primaryBusiness } from './business.ts'
import { Accounts } from './accounts.tsx'
import { FilterContext, FilterSettings } from './inbox-filter.tsx'
import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  LockKeyhole,
  MessageCircle,
  Camera,
  Mail,
  Sparkles,
  BrainCircuit,
  GitBranch,
  Workflow,
  Phone,
  Send,
  MessagesSquare,
  Briefcase,
  AtSign,
  type LucideIcon,
} from 'lucide-react'
import {
  connections as allConnections,
  type Connection,
  type ConnectionState,
  type Preview,
} from '../../packages/contracts/connections.ts'
import './connections.css'

const connections = allConnections.filter((c) => primaryBusiness || c.group !== 'Inbox')
const icons: Record<string, LucideIcon> = {
  messenger: MessageCircle,
  instagram: Camera,
  hostinger: Mail,
  anthropic: Sparkles,
  openai: BrainCircuit,
  github: GitBranch,
  n8n: Workflow,
  whatsapp: Phone,
  telegram: Send,
  sms: MessagesSquare,
  linkedin: Briefcase,
  x: AtSign,
}
type Post = (path: string, data: unknown) => Promise<unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function isConnectionState(value: unknown): value is ConnectionState {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.revision === 'string' &&
    Array.isArray(value.saved) &&
    value.saved.every((field: unknown) => typeof field === 'string') &&
    typeof value.linked === 'boolean' &&
    typeof value.legacy === 'boolean' &&
    (value.unified === undefined || typeof value.unified === 'boolean')
  )
}
function isPreview(value: unknown): value is Preview {
  return (
    isRecord(value) &&
    typeof value.message === 'string' &&
    typeof value.proof === 'string' &&
    Number.isSafeInteger(value.expires) &&
    (value.pageId === undefined || typeof value.pageId === 'string') &&
    (value.instagramId === undefined || typeof value.instagramId === 'string')
  )
}

function stored(c: Connection, s?: ConnectionState) {
  return (
    s?.legacy ||
    c.fields.every((f) => s?.saved.includes(f.key) || (s?.linked && f.key === 'INSTAGRAM_TOKEN'))
  )
}
export function Connections({ post }: { post: Post }) {
  const [states, setStates] = useState<ConnectionState[]>([])
  const [error, setError] = useState(false)
  const [active, select] = useState(
    primaryBusiness ? connections[0]! : connections.find((c) => c.id === 'openai')!,
  )
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const loading = useRef<AbortController | null>(null)
  async function load() {
    loading.current?.abort()
    const controller = new AbortController()
    loading.current = controller
    try {
      setError(false)
      const res = await businessFetch('/v1/connections', {
        cache: 'no-store',
        signal: controller.signal,
      })
      if (!res.ok) throw Error()
      const result: unknown = await res.json()
      if (!Array.isArray(result) || !result.every(isConnectionState)) throw Error()
      if (!controller.signal.aborted) setStates(result)
    } catch {
      if (!controller.signal.aborted) setError(true)
    }
  }
  useEffect(() => {
    void load()
    return () => loading.current?.abort()
  }, [])
  const state = states.find((s) => s.id === active.id)
  function choose(c: Connection) {
    if (c !== active) {
      setNotice('')
      select(c)
    }
  }
  const label = (c: Connection) =>
    stored(
      c,
      states.find((s) => s.id === c.id),
    )
      ? 'Saved'
      : ''
  return (
    <section className="card connections" aria-label="Connections">
      <div className="connect-title">
        <h2>Connections</h2>
        <small>
          <LockKeyhole /> Local settings · Encrypted additional credentials
        </small>
      </div>
      <Accounts />
      <div className="connect-layout">
        <nav aria-label="Connection list">
          {['Inbox', 'Tools', 'Planned']
            .filter((group) => connections.some((c) => c.group === group))
            .map((group) => (
              <React.Fragment key={group}>
                <small>{group}</small>
                {connections
                  .filter((c) => c.group === group)
                  .map((c) => {
                    const Icon = icons[c.id]!
                    return (
                      <button
                        disabled={busy}
                        key={c.id}
                        aria-label={c.name}
                        aria-pressed={active === c}
                        onClick={() => choose(c)}
                      >
                        <Icon />
                        {c.name}
                        <span>{label(c)}</span>
                        {active === c && <ChevronRight />}
                      </button>
                    )
                  })}
              </React.Fragment>
            ))}
        </nav>
        <select
          aria-label="Choose connection"
          disabled={busy}
          className="connect-select"
          value={active.id}
          onChange={(e) => choose(connections.find((c) => c.id === e.target.value)!)}
        >
          {connections.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
              {label(c) ? ' · Saved' : ''}
              {c.group === 'Planned' ? ' · Planned' : ''}
            </option>
          ))}
        </select>
        {error ? (
          <div role="alert">
            Could not load settings. <button onClick={load}>Retry</button>
          </div>
        ) : state ? (
          <ConnectionEditor
            key={active.id + state.revision}
            {...{ post, state, busy, setBusy, notice, setNotice }}
            c={active}
            reload={load}
          />
        ) : (
          <p>Loading settings…</p>
        )}
      </div>
    </section>
  )
}

function ConnectionEditor({
  post,
  state,
  c,
  busy,
  setBusy,
  notice,
  setNotice,
  reload,
}: {
  post: Post
  state: ConnectionState
  c: Connection
  busy: boolean
  setBusy: (b: boolean) => void
  notice: string
  setNotice: (s: string) => void
  reload: () => Promise<void>
}) {
  const [values, change] = useState<Record<string, string>>({})
  const [preview, review] = useState<Preview>()
  const [error, warn] = useState('')
  const mode =
    values.INSTAGRAM_MODE ??
    (state.linked
      ? 'linked'
      : state.unified || !state.saved.includes('INSTAGRAM_MODE')
        ? 'unified'
        : 'direct')
  const staged = c.group === 'Planned' || ['github', 'n8n'].includes(c.id)
  const Icon = icons[c.id]!
  // An asynchronous clipboard read must never overwrite a newer edit or a cleared field.
  const clipboardVersion = useRef(0)
  useEffect(
    () => () => {
      clipboardVersion.current++
    },
    [],
  )
  function edit(key: string, value: string) {
    clipboardVersion.current++
    setNotice('')
    warn('')
    review(undefined)
    change((old) => {
      const next = { ...old, [key]: value }
      if (key === 'INSTAGRAM_MODE') delete next.INSTAGRAM_TOKEN
      return next
    })
  }
  async function paste(key: string) {
    const version = ++clipboardVersion.current
    try {
      const value = await navigator.clipboard.readText()
      if (version !== clipboardVersion.current) return
      if (!value.trim()) throw Error()
      edit(key, value)
    } catch {
      if (version !== clipboardVersion.current) return
      warn('Click inside the field and press Ctrl + V to paste.')
      document.getElementById(key)?.focus()
    }
  }
  const fields = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''))
  if (c.id === 'instagram') fields.INSTAGRAM_MODE = mode
  async function submit() {
    clipboardVersion.current++
    warn('')
    setNotice('')
    setBusy(true)
    try {
      const path = 'connections/' + c.id + '/'
      const data = { revision: state.revision, fields }
      if (!preview) {
        const result = await post(path + 'check', data)
        if (!isPreview(result)) throw Error('Could not verify the settings. Please check again.')
        review(result)
      } else {
        const { proof, expires, pageId, instagramId } = preview
        const result = await post(path + 'save', { ...data, proof, expires, pageId, instagramId })
        if (!isRecord(result) || result.ok !== true)
          throw Error('Could not confirm the save. Refresh and check your settings.')
        change({})
        review(undefined)
        setNotice(
          c.name +
            ' saved to a private .env file.' +
            (staged
              ? ' This integration remains inactive.'
              : c.id === 'openai'
                ? ' Review analysis in Skills.'
                : c.group === 'Inbox'
                  ? ' Check the Unified Inbox for live status.'
                  : ''),
        )
        await reload()
      }
    } catch (e) {
      review(undefined)
      warn(e instanceof Error ? e.message : 'Unable to check settings.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="connect-editor">
      <div className="connect-name">
        <span>
          <Icon />
        </span>
        <div>
          <small>
            {staged
              ? 'Storage only'
              : c.id === 'openai'
                ? 'Agent skills'
                : c.group === 'Tools'
                  ? 'Optional sample test'
                  : 'Unified Inbox'}
          </small>
          <h2>{c.name}</h2>
        </div>
      </div>
      {(c.id === 'whatsapp' ||
        c.id === 'hostinger' ||
        c.id === 'messenger' ||
        c.id === 'instagram') && (
        <details className="wa-options">
          <summary>Filtering settings</summary>
          <FilterContext.Provider key={c.id} value={c.id === 'hostinger' ? 'email' : c.id}>
            <FilterSettings />
          </FilterContext.Provider>
        </details>
      )}
      <p>
        {c.id === 'instagram' && mode === 'linked'
          ? 'This checks the format only. Your Page token must also have Instagram messaging permission.'
          : c.id === 'instagram' && mode === 'direct'
            ? 'Use the Instagram Login token for your professional account.'
            : c.description}{' '}
        {staged && 'Only the format is checked. Saving does not activate this integration.'}
      </p>
      {state.legacy ? (
        <small>
          Existing private settings are in use. Enter a replacement only to change them.
        </small>
      ) : (
        state.saved.length > 0 && (
          <small>Leave a saved field blank to keep its current value.</small>
        )
      )}
      {c.fields.map(({ key, label, hint, kind }) => {
        if (key === 'INSTAGRAM_TOKEN' && mode === 'linked') return null
        if (c.id === 'instagram' && key === 'META_APP_SECRET' && state.saved.includes(key))
          return (
            <small key={key}>
              Shared Meta app secret saved. Messenger settings stay unchanged.
            </small>
          )
        if (key === 'INSTAGRAM_ID' && mode !== 'linked') {
          label = 'Instagram user ID (optional)'
          hint = 'Leave blank on first setup to find the ID from the Instagram token.'
        }
        if (key === 'INSTAGRAM_TOKEN' && mode === 'unified') {
          label = 'Unified Login access token'
          hint = 'your Meta app → API setup with Unified login → Generate access tokens.'
        } else if (key === 'INSTAGRAM_TOKEN')
          hint = 'your Meta app → Instagram → API setup with Instagram login → Generate token.'
        const value = values[key] ?? ''
        return (
          <div className="connect-field" key={key}>
            <label htmlFor={key}>
              {label}
              {value && kind !== 'mode' ? (
                <small>{value.length} characters received</small>
              ) : (
                state.saved.includes(key) && <small>Saved</small>
              )}
            </label>
            {kind === 'mode' ? (
              <select
                id={key}
                value={mode}
                disabled={busy}
                onChange={(e) => edit(key, e.target.value)}
              >
                <option value="unified">Unified Login · Instagram account token</option>
                <option value="linked">Facebook Login · linked Page token</option>
                <option value="direct">Instagram Login · separate token</option>
              </select>
            ) : (
              <div>
                <input
                  type={kind === 'id' || kind === 'url' || kind === 'phone' ? 'text' : 'password'}
                  id={key}
                  autoComplete="new-password"
                  spellCheck={false}
                  disabled={busy}
                  value={value}
                  placeholder={
                    state.saved.includes(key) ? 'Saved · leave blank to keep' : 'Paste or type here'
                  }
                  onChange={(e) => edit(key, e.target.value)}
                />
                <button disabled={busy} aria-label={'Paste ' + label} onClick={() => paste(key)}>
                  <ClipboardPaste /> Paste
                </button>
              </div>
            )}
            {hint && <small>{hint}</small>}
          </div>
        )
      })}
      {error && <p role="alert">{error}</p>}
      {(preview || notice) && (
        <p role="status">
          <Check />
          {preview?.message ?? notice}
        </p>
      )}
      <div className="connect-actions">
        <button className="primary" disabled={busy || !Object.keys(fields).length} onClick={submit}>
          {busy
            ? 'Please wait…'
            : preview
              ? 'Save to .env'
              : c.id === 'messenger'
                ? 'Check Page'
                : c.id === 'instagram' && mode !== 'linked'
                  ? 'Check Instagram'
                  : c.id === 'hostinger'
                    ? 'Test sign-in'
                    : 'Check format'}
        </button>
        <button
          disabled={busy}
          onClick={() => {
            clipboardVersion.current++
            change({})
            review(undefined)
            warn('')
            setNotice('')
          }}
        >
          Clear edits
        </button>
      </div>
      <small>Saved secrets stay hidden. Switching connections clears unsaved edits.</small>
    </div>
  )
}
