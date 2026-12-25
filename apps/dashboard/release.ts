import { version } from '../../package.json'

export const installed = 'v' + version
const endpoint = 'https://api.github.com/repos/Sorin-R/terra-desk/releases/latest'
const releases = 'https://github.com/Sorin-R/terra-desk/releases/tag/'
const stableTag = /^v(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/

export function stable(value: unknown): value is string {
  return typeof value === 'string' && stableTag.test(value)
}

export function isNewer(latest: string, current = installed) {
  if (!stable(latest) || !stable(current)) return false
  const compared = current.slice(1).split('.').map(Number)
  for (const [index, part] of latest.slice(1).split('.').entries()) {
    const difference = Number(part) - compared[index]!
    if (difference) return difference > 0
  }
  return false
}

export function releaseLink(tag: string) {
  if (!stable(tag)) throw Error('Invalid version')
  return releases + tag
}

export async function checkRelease(signal: AbortSignal) {
  const response = await fetch(endpoint, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  })
  if (!response.ok) throw Error('Release unavailable')
  const entry: unknown = await response.json()
  if (
    !entry ||
    typeof entry !== 'object' ||
    !('tag_name' in entry) ||
    !stable(entry.tag_name) ||
    !('draft' in entry) ||
    entry.draft !== false ||
    !('prerelease' in entry) ||
    entry.prerelease !== false ||
    !('html_url' in entry) ||
    entry.html_url !== releaseLink(entry.tag_name)
  )
    throw Error('Unrecognised release')
  return entry.tag_name
}
