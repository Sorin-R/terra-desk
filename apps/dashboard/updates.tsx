import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { checkRelease, installed, isNewer, releaseLink, stable } from './release.ts'

const key = 'desk.dailyReleaseCheck'
const day = 24 * 60 * 60 * 1000

// A stored preference grants permission for this browser only. Expired or
// malformed results are never displayed as current.
function preference() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) || 'null')
    if (saved && typeof saved === 'object' && 'enabled' in saved && saved.enabled === true) {
      if (
        'tag' in saved &&
        stable(saved.tag) &&
        'checked' in saved &&
        typeof saved.checked === 'number'
      ) {
        const age = Date.now() - saved.checked
        if (age >= 0 && age < day) return { enabled: true, tag: saved.tag }
      }
      return { enabled: true }
    }
  } catch {
    // Manual checks also work without browser storage.
  }
  return { enabled: false }
}

export function useUpdates() {
  const [automatic, setAutomatic] = useState(() => preference().enabled)
  const [tag, setTag] = useState<string>()
  const [status, setStatus] = useState<'idle' | 'checking' | 'error'>('idle')
  const [storageError, setStorageError] = useState(false)
  const active = useRef<AbortController | null>(null)

  async function check() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const timer = setTimeout(() => controller.abort(), 10000)
    setStatus('checking')
    try {
      const latest = await checkRelease(controller.signal)
      if (active.current !== controller) return
      setTag(latest)
      setStatus('idle')
      if (preference().enabled) {
        try {
          localStorage.setItem(
            key,
            JSON.stringify({ enabled: true, checked: Date.now(), tag: latest }),
          )
        } catch {
          setStorageError(true)
        }
      }
    } catch {
      if (active.current === controller) setStatus('error')
    } finally {
      if (active.current === controller) active.current = null
      clearTimeout(timer)
    }
  }

  function enable(next: boolean) {
    try {
      if (next) localStorage.setItem(key, JSON.stringify({ enabled: true }))
      else localStorage.removeItem(key)
      setAutomatic(next)
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) setAutomatic(preference().enabled)
    }
    window.addEventListener('storage', sync)
    setStatus('idle')
    if (automatic) {
      const cached = preference()
      if (cached.tag) setTag(cached.tag)
      else if (cached.enabled) void check()
    }
    return () => {
      window.removeEventListener('storage', sync)
      active.current?.abort()
      active.current = null
    }
  }, [automatic])

  return {
    automatic,
    enable,
    check,
    checking: status === 'checking',
    error: status === 'error',
    storageError,
    tag,
    available: tag && isNewer(tag) ? tag : undefined,
  }
}

export function ReleaseLink({ tag }: { tag: string }) {
  return (
    <a className="ag-link" href={releaseLink(tag)} target="_blank" rel="noopener noreferrer">
      Terra Desk {tag} available <ArrowUpRight />
    </a>
  )
}

export function UpdateSettings({ updates }: { updates: ReturnType<typeof useUpdates> }) {
  return (
    <section className="card releases" aria-label="Software updates">
      <div>
        <h3>Terra Desk {installed}</h3>
        <p>
          Checks contact GitHub directly. GitHub sees your IP address and site origin. No inbox data
          or installed version is sent. Updates are never installed automatically.
        </p>
        <label>
          <input
            type="checkbox"
            checked={updates.automatic}
            onChange={(e) => updates.enable(e.target.checked)}
          />
          Check daily when I open Desk in this browser
        </label>
        {updates.storageError && (
          <p role="alert">Unable to save this preference. Check browser storage permissions.</p>
        )}
      </div>
      <div>
        <button className="ag-link" disabled={updates.checking} onClick={updates.check}>
          <RefreshCw /> {updates.checking ? 'Checking…' : 'Check GitHub for updates'}
        </button>
        <div aria-live="polite">
          {updates.error ? (
            'Could not check GitHub. Try again later.'
          ) : updates.available ? (
            <ReleaseLink tag={updates.available} />
          ) : (
            updates.tag && 'No newer stable release found.'
          )}
        </div>
      </div>
    </section>
  )
}
