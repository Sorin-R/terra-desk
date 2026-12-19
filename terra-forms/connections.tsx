import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowUpRight, Layers, Link2, Download, Copy } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import type { Directory, Saved } from './model.ts'
import { portable } from './project.ts'
import './style.css'

const root = '/v1/agent/forms'
const business = sessionStorage.getItem('desk.activeBusiness') || 'main'
const labels = {
  desk: 'Desk only',
  both: 'Desk and email',
  email: 'Email only',
}
const target = (id: string) => location.origin + '/f/' + id
type Access = { id: string; token?: string }
async function request<T>(data?: unknown, suffix = ''): Promise<T> {
  const r = await fetch(root + suffix, {
    method: data ? 'POST' : 'GET',
    cache: 'no-store',
    headers: {
      'X-Desk-Business': business,
      'X-Desk': '1',
      'Content-Type': 'application/json',
    },
    body: data ? JSON.stringify(data) : null,
  })
  const body = await r.json()
  if (!r.ok)
    throw Error(
      r.status === 401
        ? 'Sign in to Terra Desk to manage connections.'
        : body.error || 'Could not load connections.',
    )
  return body
}
function download(s: Saved, draft = false) {
  const form = draft ? s.draft : s.published!
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(portable(s.id, form), null, 2)], {
      type: 'application/json',
    }),
  )
  link.download = (draft ? 'draft-' : '') + s.id + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function App() {
  const [data, setData] = useState<Directory>()
  const [key, setKey] = useState<Access>()
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [account, setAccount] = useState('')
  async function run(task?: () => Promise<Access | void>) {
    setBusy(true)
    setInfo('')
    try {
      const result = await task?.()
      if (result?.token) setKey(result)
      const state = await request<Directory>()
      setData(state)
      setAccount(state.account ?? state.accounts[0]?.id ?? '')
    } catch (e) {
      setInfo(e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void run()
  }, [])
  function action(f: Saved, op: 'key' | 'revoke') {
    if (
      !confirm(
        (op === 'revoke' ? 'Revoke access for ' : 'Create a new key for ') +
          f.draft.title +
          '? The current key will stop working immediately.',
      )
    )
      return
    void run(() => request<Access>({ id: f.id, version: f.version, action: op }))
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setInfo('Copied.')
    } catch {
      setInfo('Clipboard unavailable. Select the value and copy it manually.')
    }
  }
  const locked = !!key || busy || !data?.available
  return (
    <>
      <header>
        <a className="brand" href="/">
          <span className="logo">
            <Layers />
          </span>
          Terra Desk
        </a>
        <a href="/">Back to inbox</a>
      </header>
      <main>
        <div className="intro">
          <div>
            <p className="eyebrow">{data?.businesses.find((b) => b.id === business)?.name}</p>
            <h1>Form connections</h1>
          </div>
          <a
            className="primary"
            href="https://forms.terraconnect.co.uk/"
            target="_blank"
            rel="noreferrer"
          >
            Open Terra Forms <ArrowUpRight />
          </a>
        </div>
        <p>
          Design forms in Terra Forms. Connect a project here to receive enquiries in this business.
        </p>
        <p role="status" aria-live="polite">
          {info || (busy ? 'Checking connections…' : '')}
        </p>
        {key?.token && (
          <section className="secret">
            <h2>Save this key now</h2>
            <p>
              Enter both values in the installation wizard on your server. This key is shown once.
              Keep it out of website code.
            </p>
            <code>{target(key.id)}</code>
            <button onClick={() => copy(target(key.id))}>Copy URL</button>
            <input
              aria-label="Private key"
              type="password"
              readOnly
              value={key.token}
              onFocus={(e) => e.target.select()}
            />
            <div className="row">
              <button onClick={() => copy(key.token!)}>Copy key</button>
              <button onClick={() => setKey(undefined)}>Done</button>
            </div>
          </section>
        )}
        {data && (
          <>
            <section>
              <h2>
                <Link2 /> {data.account ? 'Connected mailbox' : 'Connect a mailbox'}
              </h2>
              {!data.available ? (
                <p>Connections are paused on this installation.</p>
              ) : data.account ? (
                <>
                  <p>
                    {data.accounts.find((a) => a.id === data.account)?.address ||
                      'Check mailbox availability in Settings.'}
                  </p>
                  <p>
                    Choose Desk delivery in Terra Forms, then download the project JSON. Each new
                    connection has its own private URL and key. Email copies for new installations
                    are sent by the form server.
                  </p>
                  <label className="upload">
                    Connect a new project
                    <input
                      type="file"
                      accept=".json,application/json"
                      disabled={locked}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ''
                        if (!file) return
                        void run(async () => {
                          if (file.size > 512000)
                            throw Error('Choose a project smaller than 512 KB.')
                          let p
                          try {
                            p = JSON.parse(await file.text())
                          } catch {
                            throw Error('Choose a valid Terra Forms JSON project.')
                          }
                          return request<Access>(p, '/receivers')
                        })
                      }}
                    />
                  </label>
                </>
              ) : data.accounts.length ? (
                <div className="row">
                  <select
                    aria-label="Mailbox"
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                  >
                    {data.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.address}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={locked || !account}
                    onClick={() => run(() => request({ account }, '/connection'))}
                  >
                    Connect Terra Desk
                  </button>
                </div>
              ) : (
                <p>Set up an active email account in Desk first.</p>
              )}
            </section>
            <div className="intro">
              <h2>Receivers · {data.forms.length}</h2>
              <button disabled={busy} onClick={() => run()}>
                Refresh
              </button>
            </div>
            {data.forms.map((f) => {
              const d = f.published
              const active = d && f.connected && data.available && (f.hasKey || d.access === 'web')
              return (
                <section key={f.id}>
                  <div className="row">
                    <h2>{(d || f.draft).title}</h2>
                    <span className="badge">{active ? 'Connected' : 'Inactive'}</span>
                  </div>
                  {d && (
                    <>
                      <p>
                        {d.access === 'web'
                          ? 'Website'
                          : d.access === 'chat'
                            ? 'Website chat'
                            : 'Private API'}{' '}
                        · {labels[d.delivery]} · {d.fields.length} fields
                      </p>
                      <code>{target(f.id)}</code>
                      <p>
                        {f.total} received · {f.desk} in Desk · {f.accepted} emails accepted ·{' '}
                        {f.pending} pending · {f.attention} need attention
                      </p>
                    </>
                  )}
                  <div className="row">
                    {d && (
                      <>
                        <button onClick={() => copy(target(f.id))}>
                          <Copy /> Copy URL
                        </button>
                        <button onClick={() => download(f)}>
                          <Download /> Receiver JSON
                        </button>
                      </>
                    )}
                    {(!d || JSON.stringify(f.draft) !== JSON.stringify(d)) && (
                      <button onClick={() => download(f, true)}>Download draft</button>
                    )}
                    {d && d.access !== 'web' && (
                      <details>
                        <summary>Manage key</summary>
                        <button disabled={locked} onClick={() => action(f, 'key')}>
                          {f.hasKey ? 'Replace key' : 'Generate key'}
                        </button>
                        {f.hasKey && (
                          <button disabled={locked} onClick={() => action(f, 'revoke')}>
                            Revoke key
                          </button>
                        )}
                      </details>
                    )}
                  </div>
                </section>
              )
            })}
            <p>
              Import receiver JSON into Terra Forms to reuse the fields and appearance. Keep your
              original project for advanced settings. Importing a file in the generator leaves the
              live connection unchanged.
            </p>
          </>
        )}
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
