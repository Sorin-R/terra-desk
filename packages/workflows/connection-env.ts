import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { parseEnv } from 'node:util'
import { join } from 'node:path'
import { metaConfig, type MetaConfig } from './meta.ts'

export type Values = Record<string, string>
export function readSettings(directory: string): Values {
  try {
    return parseEnv(readFileSync(join(directory, '.env'), 'utf8')) as Values
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw e
  }
}
// Treat values as data. Never source a settings file in a shell or use it for Compose interpolation.
export function serialize(values: Values) {
  const lines = Object.entries(values)
    .map(([key, value]) => {
      const quote = ["'", '"', String.fromCharCode(96)].find((q) => !value.includes(q))
      if (!quote || !/^[A-Z][A-Z0-9_]*$/.test(key) || !value || /[\p{Cc}\u2028\u2029]/u.test(value))
        throw Error('Unsupported setting')
      return key + '=' + quote + value + quote + '\n'
    })
    .join('')
  const parsed = parseEnv(lines)
  if (
    Object.keys(parsed).length !== Object.keys(values).length ||
    Object.entries(values).some(([k, v]) => parsed[k] !== v)
  )
    throw Error('Unsupported setting')
  return lines
}
export function writeSettings(directory: string, values: Values) {
  const body = serialize(values)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const tmp = join(directory, '.env.' + randomUUID())
  try {
    writeFileSync(tmp, body, { mode: 0o600, flag: 'wx', flush: true })
    renameSync(tmp, join(directory, '.env'))
  } finally {
    try {
      unlinkSync(tmp)
    } catch {}
  }
}
export function toMeta(v: Values, verifyToken: string): MetaConfig {
  return metaConfig.parse({
    appSecret: v.META_APP_SECRET,
    verifyToken,
    messenger: v.META_PAGE_ID
      ? { account: v.META_PAGE_ID, accessToken: v.META_PAGE_TOKEN }
      : undefined,
    instagram: v.INSTAGRAM_ID
      ? {
          account: v.INSTAGRAM_ID,
          ...(v.INSTAGRAM_MODE === 'linked'
            ? { linked: true }
            : {
                accessToken: v.INSTAGRAM_TOKEN,
                ...(v.INSTAGRAM_MODE === 'unified' ? { unified: true } : {}),
              }),
        }
      : undefined,
  })
}
export function fromMeta(c: MetaConfig): Values {
  const v: Values = { META_APP_SECRET: c.appSecret }
  if (c.messenger) {
    v.META_PAGE_ID = c.messenger.account
    v.META_PAGE_TOKEN = c.messenger.accessToken
  }
  if (c.instagram) {
    v.INSTAGRAM_ID = c.instagram.account
    v.INSTAGRAM_MODE =
      'linked' in c.instagram ? 'linked' : c.instagram.unified ? 'unified' : 'direct'
    if ('accessToken' in c.instagram) v.INSTAGRAM_TOKEN = c.instagram.accessToken
  }
  return v
}
