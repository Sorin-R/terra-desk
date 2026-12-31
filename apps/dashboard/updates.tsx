import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { checkRelease, installed, isNewer, releaseLink, stable } from './release.ts'
import { businessFetch, live } from './business.ts'

export const week = 7 * 86400000
const key = 'desk.dailyReleaseCheck'
const url = '/v1/agent/updates'
type State = {
  tag: string | null
  commit: string | null
  checked: number
  phase: string
  request: string
  notes: string
  version: string
}
function load(k: string) {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
function put(k: string, v: string) {
  try {
    localStorage.setItem(k, v)
    return true
  } catch {
    return false
  }
}
function preference() {
  try {
    const p = JSON.parse(load(key) || 'null')
    if (p?.enabled === true)
      return {
        enabled: true,
        checked: typeof p.checked === 'number' ? p.checked : 0,
        tag: stable(p.tag) ? p.tag : undefined,
      }
  } catch {
    /* Manual checks remain available. */
  }
  return { enabled: false, checked: 0, tag: undefined }
}
export function useUpdates() {
  const [automatic, setAuto] = useState(() => preference().enabled)
  const [storageError, warn] = useState(false)
  const [localTag, show] = useState<string>()
  const [pending, setPending] = useState('')
  const [checking, busy] = useState(false)
  const [error, fail] = useState(false)
  const [later, snooze] = useState(() => load('desk.updateLater') || '')
  const [manual, review] = useState(false)
  const lock = useRef(false)
  const host = useQuery({
    queryKey: ['desk', 'update-manager'],
    enabled: live,
    retry: false,
    queryFn: async ({ signal }): Promise<State | null> => {
      const r = await businessFetch(url, { signal, cache: 'no-store' })
      if (!r.ok) throw Error('Check unavailable')
      const result = await r.json()
      return result?.state ?? null
    },
    refetchInterval: (q) =>
      pending || ['checking', 'installing'].includes(q.state.data?.phase || '') ? 4000 : 60000,
  })
  const server = host.data
  useEffect(() => {
    if (!pending) return
    if (server?.request === pending) {
      setPending('')
      return
    }
    const timer = setTimeout(() => {
      fail(true)
      setPending('')
    }, 100000)
    return () => clearTimeout(timer)
  }, [pending, server?.request])
  const tag = server ? server.tag : localTag
  const available = tag && (!server || server.version === installed) && isNewer(tag) ? tag : undefined
  const running =
    !!pending || checking || server?.phase === 'checking' || server?.phase === 'installing'
  const updateReady = Boolean(
    server?.commit &&
    server.version === installed &&
    available &&
    !host.isError &&
    server.phase === 'idle' &&
    Date.now() - server.checked <= week + 86400000,
  )
  async function act(install = false) {
    if (lock.current || running) return
    if (
      install &&
      (!updateReady ||
        !server ||
        !window.confirm(
          'Install Terra Desk ' +
            available +
            '? Save your work first. Desk will verify a backup and restart briefly. Incompatible releases require operator review.',
        ))
    )
      return
    lock.current = true
    busy(true)
    fail(false)
    try {
      if (server) {
        const r = await businessFetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-desk': '1' },
          body: JSON.stringify(
            install ? { op: 'install', tag: available, commit: server.commit } : { op: 'check' },
          ),
          signal: AbortSignal.timeout(12000),
        })
        if (!r.ok) throw Error('Request failed')
        setPending((await r.json()).id)
        review(false)
      } else if (!install) {
        const latest = await checkRelease(AbortSignal.timeout(12000))
        show(latest)
        if (preference().enabled)
          warn(!put(key, JSON.stringify({ enabled: true, checked: Date.now(), tag: latest })))
      }
    } catch {
      fail(true)
    } finally {
      busy(false)
      lock.current = false
    }
  }
  useEffect(() => {
    if (server || !automatic || (live && !host.isSuccess)) return
    function tick() {
      const p = preference()
      if (!p.enabled) return
      if (Date.now() - p.checked >= week || p.checked > Date.now()) {
        if (put(key, JSON.stringify({ enabled: true, checked: Date.now() }))) void act()
        else warn(true)
      } else if (p.tag) show(p.tag)
    }
    tick()
    const timer = setInterval(tick, 60000)
    return () => clearInterval(timer)
  }, [automatic, !!server, host.isSuccess])
  const [v, until] = later.split('/')
  const hidden = v === available && Number(until) > Date.now()
  const message =
    error || host.isError
      ? 'Could not check GitHub or confirm the request. Check again before retrying.'
      : running
        ? server?.phase === 'installing'
          ? 'Installing after approval. Desk may restart.'
          : 'Checking request…'
        : server?.phase === 'error'
          ? 'GitHub check failed. Try again later.'
          : server?.phase === 'blocked'
            ? 'Installation stopped. Ask your operator to review compatibility or backup status.'
            : server?.phase === 'failed'
              ? 'Installation failed. Ask the operator to check recovery.'
              : server?.phase === 'restored'
                ? 'Previous version restored. Ask your operator to review the update.'
                : server?.phase === 'installed' && server.version !== installed
                  ? 'Update installed. Reload Desk.'
                  : available
                    ? 'New stable release ' + available
                    : tag
                      ? 'No newer stable release found.'
                      : ''
  function remind() {
    const value = available + '/' + (Date.now() + week)
    put('desk.updateLater', value)
    snooze(value)
    review(false)
  }
  return {
    server,
    available,
    message,
    running,
    automatic,
    storageError,
    updateReady,
    remind,
    prompt:
      available &&
      (manual ||
        (!hidden &&
          !running &&
          !['blocked', 'failed', 'restored', 'error'].includes(server?.phase || ''))),
    open: () => review(true),
    install: () => void act(true),
    check: () => void act(),
    enable: (enabled: boolean) => {
      warn(!put(key, JSON.stringify({ enabled })))
      setAuto(enabled)
    },
  }
}
type Updates = ReturnType<typeof useUpdates>
export function ReleaseLink({ tag }: { tag: string }) {
  return (
    <a className="ag-link" href={releaseLink(tag)} target="_blank" rel="noopener noreferrer">
      Release notes for {tag} <ArrowUpRight />
    </a>
  )
}
export function UpdatePrompt({ updates: u }: { updates: Updates }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (u.prompt && !dialog.current?.open) dialog.current?.showModal()
    if (!u.prompt) dialog.current?.close()
  }, [u.prompt])
  return (
    <dialog
      className="card desk-upgrade"
      ref={dialog}
      aria-labelledby="upgrade-title"
      onCancel={(e) => {
        e.preventDefault()
        u.remind()
      }}
    >
      {u.available && (
        <>
          <h2 id="upgrade-title">Terra Desk {u.available} is available</h2>
          <p>Installed version {installed}</p>
          {u.server?.notes && <pre>{u.server.notes}</pre>}
          <ReleaseLink tag={u.available} />
          {u.updateReady ? (
            <>
              <p>
                Save your work. Installation checks compatibility and a fresh backup before
                restarting Desk.
              </p>
              <button className="primary" disabled={u.running} onClick={u.install}>
                Install update
              </button>
            </>
          ) : (
            <p>
              Installation needs an up-to-date check and a configured server updater. Review the
              release with your operator.
            </p>
          )}
          <button className="ag-link" onClick={u.remind}>
            Remind me later
          </button>
        </>
      )}
    </dialog>
  )
}
export function UpdateSettings({ updates: u }: { updates: Updates }) {
  return (
    <section className="card releases" aria-label="Software updates">
      <div>
        <h3>Software updates · Terra Desk {installed}</h3>
        {u.server ? (
          <p>
            Server checks GitHub weekly, even with Desk closed. Last check{' '}
            {u.server.checked ? new Date(u.server.checked).toLocaleString('en-GB') : 'pending'}.
          </p>
        ) : (
          <>
            <p>Checks contact GitHub from this browser. No messages are sent.</p>
            <label>
              <input
                type="checkbox"
                checked={u.automatic}
                onChange={(e) => u.enable(e.target.checked)}
              />
              Check weekly while Desk is open in this browser
            </label>
            {u.storageError && <p role="alert">Check browser storage permissions.</p>}
          </>
        )}
        <p>Installation requires your approval.</p>
      </div>
      <div>
        <button className="ag-link" disabled={u.running} onClick={u.check}>
          <RefreshCw />
          Check for updates
        </button>
        <div aria-live="polite">{u.message}</div>
        {u.available && <ReleaseLink tag={u.available} />}
        {u.available && (
          <button className="ag-link" disabled={u.running} onClick={u.open}>
            Review {u.available}
          </button>
        )}
      </div>
    </section>
  )
}
