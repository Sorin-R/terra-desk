import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { z } from 'zod'
import { metaConfig, metaToken } from '../packages/workflows/meta.ts'
import { lookupPage } from './meta-prompts.ts'

export type MessengerSettings = {
  appSecret: string
  messenger: { account: string; accessToken: string }
}
const input = z.strictObject({
  action: z.enum(['check', 'save']),
  secret: z.string().trim(),
  token: z.string().trim(),
})

// Keep a checked Page bound to the exact inputs that were reviewed in the window.
export function windowSession(
  verifyToken: string,
  save: (data: MessengerSettings) => void,
  lookup = lookupPage,
) {
  let checked: MessengerSettings | undefined
  return async (request: unknown) => {
    const data = input.safeParse(request).data
    if (!data) return { error: 'The form could not be read. Close it and try again.' }
    const { secret, token, action } = data
    if (action === 'save') {
      const settings = checked
      checked = undefined
      if (!settings || settings.appSecret !== secret || settings.messenger.accessToken !== token)
        return { error: 'The fields changed. Check the Page again.' }
      save(settings)
      return { saved: true }
    }
    checked = undefined
    if (
      !metaToken.safeParse(secret).success ||
      secret === verifyToken ||
      /^\d{1,20}$/.test(secret) ||
      /[\x00-\x1f\x7f\u200b]/.test(secret)
    )
      return { error: 'Check the App Secret. Use App settings > Basic > App secret > Show.' }
    if (
      !metaToken.safeParse(token).success ||
      token === verifyToken ||
      token === secret ||
      /^[a-f0-9]{32}$/i.test(token) ||
      /^\d{1,20}$/.test(token) ||
      /[\x00-\x1f\x7f\u200b]/.test(token)
    )
      return {
        error: 'Check the Page access token. Use the full token from Messenger API Settings.',
      }
    const page = await lookup(token, fetch, secret)
    if (!page)
      return {
        error:
          'Meta could not confirm a Page. Check your connection and paste a fresh Page access token. Your App Secret is still in the form.',
      }
    const settings = { appSecret: secret, messenger: { account: page.id, accessToken: token } }
    if (!metaConfig.safeParse({ ...settings, verifyToken }).success)
      return { error: 'Check the account settings and try again.' }
    checked = settings
    return { page: page.name.replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0, 90), id: page.id }
  }
}

export async function runWindow(verifyToken: string, save: (data: MessengerSettings) => void) {
  const source = readFileSync(new URL('./meta-window.ps1', import.meta.url), 'utf8')
  const shell = join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  )
  // Credentials travel only over anonymous pipes, never in arguments, environment or logs.
  const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-STA', '-Command', source], {
    // Allow WinForms to show its first dialog, even when the launcher console is hidden.
    windowsHide: false,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  let saved = false
  const session = windowSession(verifyToken, (settings) => {
    save(settings)
    saved = true
  })
  const done = new Promise<number | null>((resolve) => {
    child.once('error', () => resolve(null))
    child.once('close', (code) => resolve(code))
  })
  child.stdin.on('error', () => child.kill())
  const reader = createInterface({ input: child.stdout, crlfDelay: Infinity })
  try {
    for await (const line of reader) {
      let result
      try {
        result = await session(JSON.parse(line))
      } catch {
        result = { error: 'Could not save the settings. Check the private folder and try again.' }
      }
      if (child.stdin.writable) child.stdin.write(JSON.stringify(result) + '\n')
    }
  } finally {
    reader.close()
  }
  const exit = await done
  if (exit !== 0 && !saved)
    throw Error('Unable to open the Messenger setup window. Try the terminal helper.')
  return saved
}
