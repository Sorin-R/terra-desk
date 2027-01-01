import { afterEach, expect, it, vi } from 'vitest'
import { checkRelease, installed, isNewer, stable } from '../apps/dashboard/release.ts'

const tag = 'v0.12.0'
const release = {
  tag_name: tag,
  draft: false,
  prerelease: false,
  html_url: 'https://github.com/Sorin-R/terra-desk/releases/tag/' + tag,
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('compares only stable Desk tags, component by component', () => {
  expect(stable(installed)).toBe(true)
  expect(isNewer('v0.6.0','v0.5.0')).toBe(true)
  expect(isNewer('v0.6.0','v0.6.0')).toBe(false)
  expect(isNewer(installed)).toBe(false)
  expect(isNewer(tag, 'v0.2.9')).toBe(true)
  expect(isNewer('v1.0.0', tag)).toBe(true)
  expect(isNewer('v1.0.11', 'v1.0.10')).toBe(true)
  expect(isNewer('v2.1.99', 'v2.2.0')).toBe(false)
  expect(isNewer(tag, tag)).toBe(false)
  for (const invalid of [
    '0.5.0',
    'v0.02.0',
    'v0.4.0-rc.1',
    'v3.1.2+extra',
    'v3.1',
    'v4.1.2/',
    'v1234567890.0.1',
  ]) {
    expect(isNewer(invalid, tag)).toBe(false)
    expect(isNewer(tag, invalid)).toBe(false)
  }
})

it('checks only the public release endpoint without a referrer or credentials', async () => {
  const request = vi.fn(async () => Response.json(release))
  vi.stubGlobal('fetch', request)
  const { signal } = new AbortController()
  expect(await checkRelease(signal)).toBe(tag)
  expect(request).toHaveBeenCalledWith(
    'https://api.github.com/repos/Sorin-R/terra-desk/releases/latest',
    {
      signal,
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    },
  )
})

it('rejects unrelated links, incomplete records, unstable releases and HTTP errors', async () => {
  const signal = new AbortController().signal
  for (const data of [
    {},
    null,
    { ...release, draft: true },
    { ...release, prerelease: true },
    { ...release, tag_name: 'v3.0.1' },
    { ...release, html_url: 'https://example.test/' },
  ]) {
    vi.stubGlobal('fetch', async () => Response.json(data))
    await expect(checkRelease(signal)).rejects.toThrow('Unrecognised release')
  }
  vi.stubGlobal('fetch', async () => Response.json(release, { status: 403 }))
  await expect(checkRelease(signal)).rejects.toThrow('Release unavailable')
})
