import { useState } from 'react'
import { businessFetch } from './business.ts'
import { UsersRound } from 'lucide-react'

export function TeamLogin({ close }: { close: () => void }) {
  const [joining, join] = useState(false),
    [secret, setSecret] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  return (
    <main className="welcome">
      <div className="access">
        <aside>
          <UsersRound size={60} />
          <div>
            <h1>Terra Desk</h1>
            <p>Use your own account to open your assigned businesses.</p>
          </div>
        </aside>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            const input = Object.fromEntries(new FormData(e.currentTarget))
            wait(true)
            fail('')
            try {
              const response = await businessFetch('/v1/login/team', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-desk': '1' },
                body: JSON.stringify(input),
              })
              const result = await response.json()
              if (!response.ok) throw Error(result.error)
              if (result.secret) setSecret(result.secret)
              else {
                sessionStorage.removeItem('desk.activeBusiness')
                location.replace('/')
                location.reload()
              }
            } catch (err) {
              fail(err instanceof Error ? err.message : 'Please try again.')
            } finally {
              wait(false)
            }
          }}
        >
          <h2>{joining ? 'Join a team' : 'Staff sign in'}</h2>
          <label>
            Email address
            <input name="email" type="email" autoComplete="username" readOnly={!!secret} required />
          </label>
          {joining && (
            <label>
              Invitation code
              <input
                name="invite"
                type="password"
                autoComplete="off"
                readOnly={!!secret}
                required
              />
            </label>
          )}
          {secret && (
            <p>
              Save this setup key in your authenticator app. Keep it private.
              <br />
              <code style={{ overflowWrap: 'anywhere' }}>{secret}</code>
            </p>
          )}
          {(!joining || secret) && (
            <>
              <label>
                {joining ? 'Set a password (15+ characters)' : 'Password'}
                <input
                  name="password"
                  type="password"
                  required
                  minLength={15}
                  maxLength={256}
                  autoComplete={joining ? 'new-password' : 'current-password'}
                />
              </label>
              <label>
                Authenticator code
                <input
                  name="otp"
                  inputMode="numeric"
                  required
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                />
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {joining ? (secret ? 'Activate account' : 'Set up authenticator') : 'Open workspace'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={(e) => {
              e.currentTarget.form?.reset()
              join(!joining)
              setSecret('')
              fail('')
            }}
          >
            {joining ? 'Back to staff sign in' : 'Use an invitation'}
          </button>
          <button type="button" onClick={close}>
            Back to owner sign in
          </button>
        </form>
      </div>
    </main>
  )
}
