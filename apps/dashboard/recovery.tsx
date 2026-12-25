import React, { useLayoutEffect, useRef, useState } from 'react'
import './recovery.css'

export function RecoveryDialog({ reset, close }: { reset: boolean; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    const form = e.currentTarget
    const data = new FormData(form)
    const field = (key: string) => String(data.get(key) || '')
    if (reset && field('password') !== field('confirm')) {
      setError('The passwords do not match.')
      return
    }
    setPending(true)
    setError('')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30000)
    try {
      // Recovery belongs to the installation owner, regardless of the active business.
      const response = await fetch(reset ? '/v1/password-reset' : '/v1/session/recovery-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Desk': '1' },
        signal: controller.signal,
        body: JSON.stringify({
          email: field('email').trim(),
          password: field('password'),
          otp: field('otp'),
          ...(reset ? { code: field('code').trim() } : {}),
        }),
      })
      const reply: unknown = await response.json()
      if (!reply || typeof reply !== 'object') throw Error()
      if (!response.ok) {
        if (!('error' in reply) || typeof reply.error !== 'string') throw Error()
        setError(reply.error)
        return
      }
      if (reset && 'ok' in reply && reply.ok === true) setResult('reset')
      else if (
        !reset &&
        'code' in reply &&
        typeof reply.code === 'string' &&
        /^[A-Za-z0-9_-]{43}$/.test(reply.code)
      )
        setResult(reply.code)
      else throw Error()
      form.reset()
    } catch {
      setError(
        reset
          ? 'Could not confirm the reset. Try signing in with the new password.'
          : 'Could not confirm the new code. Generate another with a fresh authenticator code.',
      )
    } finally {
      clearTimeout(timer)
      const otp = form.elements.namedItem('otp')
      if (otp instanceof HTMLInputElement) otp.value = ''
      setPending(false)
    }
  }

  return (
    <dialog
      className="owner-recovery"
      aria-labelledby="recovery-title"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) close()
      }}
    >
      <h2 id="recovery-title">{reset ? 'Reset password' : 'Password recovery'}</h2>
      {result ? (
        <div role="status">
          {reset ? (
            <p>
              Password changed. All sessions are signed out. Sign in with your new password and the
              next authenticator code, then save a new recovery code in Account.
            </p>
          ) : (
            <>
              <p>
                Save this single-use code securely, away from your authenticator. You won’t see it
                again.
              </p>
              <code>{result}</code>
            </>
          )}
          <button className="primary" onClick={close}>
            {reset ? 'Back to sign in' : 'Done'}
          </button>
        </div>
      ) : (
        <form method="post" onSubmit={submit}>
          <p>
            {reset
              ? 'Use the recovery code you saved in Account. If you have no code or lost your authenticator, contact the server administrator.'
              : 'Generate a single-use code for a forgotten password. This replaces any earlier recovery code. Wait for a new authenticator code if you just signed in.'}
          </p>
          <label>
            Owner email
            <input name="email" autoComplete="username" type="email" maxLength={254} required />
          </label>
          {reset && (
            <label>
              Recovery code
              <input name="code" type="password" autoComplete="off" required maxLength={64} />
            </label>
          )}
          <label>
            {reset ? 'New password (15–256 characters)' : 'Current password'}
            <input
              name="password"
              type="password"
              autoComplete={reset ? 'new-password' : 'current-password'}
              minLength={15}
              maxLength={256}
              required
            />
          </label>
          {reset && (
            <label>
              Confirm new password
              <input
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={15}
                maxLength={256}
                required
              />
            </label>
          )}
          <label>
            Authenticator code
            <input
              name="otp"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="recovery-actions">
            <button type="button" disabled={pending} onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={pending}>
              {pending ? 'Checking…' : reset ? 'Change password' : 'Generate code'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}
