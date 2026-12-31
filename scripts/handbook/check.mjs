import { chromium } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { readFile, readdir, access } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fixture } from './fixtures.mjs'
const local = 'apps/dashboard/dist',
  source = resolve('apps/dashboard/public/help')
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'chrome' } : {})
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 940 },
  serviceWorkers: 'block',
})
ctx.setDefaultTimeout(8000)
const origin = 'http://127.0.0.1:4310'
const errors = []
ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
await ctx.route('**/*', async (r) => {
  const u = new URL(r.request().url())
  if (u.protocol === 'file:') return r.continue()
  if (u.origin !== origin) {
    errors.push('Unexpected remote request ' + u.hostname)
    return r.abort()
  }
  if (u.pathname.startsWith('/v1/')) return fixture(r)
  const file = join(local, u.pathname === '/' ? 'index.html' : u.pathname)
  return r.fulfill({
    path: file,
    headers: {
      'Content-Security-Policy':
        "default-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' data: blob:",
    },
  })
})
async function check(url, shot) {
  const page = await ctx.newPage()
  await page.goto(url)
  await page.locator('#find').waitFor()
  const results = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((x) => x.id)
    return [
      document.querySelectorAll('article').length,
      document.querySelectorAll('.shot').length,
      ids.length - new Set(ids).size,
      [...document.querySelectorAll('a[href^="#"]')]
        .filter((x) => !document.getElementById(x.hash.slice(1)))
        .map((x) => x.hash),
    ]
  })
  console.log(results)
  assert.deepEqual(results, [109, 93, 0, []])
  if (shot && process.env.GUIDE_PREVIEW) await page.screenshot({ path: 'guide-desktop.png' })
  await page.getByRole('searchbox').fill('deposit')
  assert.ok((await page.locator('article:visible').count()) >= 2)
  await page.locator('#deposit').waitFor()
  await page.locator('#clear').click()
  await page.locator('#link .shot').click()
  await page.locator('dialog img').evaluate((img) => img.decode())
  await page.locator('#zoom').click()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('dialog').isVisible(), false)
  await page.locator('#find').fill('zznotafield')
  await page.locator('#empty').waitFor()
  await page.locator('#clear').click()
  for (const width of [1200, 960, 801, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    if (shot && width === 390 && process.env.GUIDE_PREVIEW)
      await page.screenshot({ path: 'guide-phone.png' })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(overflow <= 1, 'Overflow ' + width + ' by ' + overflow)
  }
  await page.locator('#chapters').selectOption('chapter-1')
  assert.ok(page.url().endsWith('#chapter-1'))
  const missing = await page.evaluate(async () => {
    const broken = []
    for (const img of document.querySelectorAll('.shot img')) {
      img.loading = 'eager'
      try {
        await img.decode()
        if (img.naturalWidth !== img.width && img.naturalWidth !== +img.getAttribute('width'))
          throw Error()
      } catch {
        broken.push(img.getAttribute('src'))
      }
    }
    return broken
  })
  assert.deepEqual(missing, [])
  console.log('All images readable and navigation works', new URL(url).protocol)
  await page.close()
}
try {
  for (const name of await readdir('docs/handbook')) {
    const md = await readFile('docs/handbook/' + name, 'utf8')
    for (const [, href] of md.matchAll(/\]\(([^)]+)\)/g)) {
      if (href.startsWith('https:')) continue
      const [f, id] = href.split('#'),
        file = join('docs/handbook', f || name)
      await access(file)
      if (id) assert.ok((await readFile(file, 'utf8')).includes('<a name="' + id + '">'), href)
    }
  }
  console.log('GitHub internal links OK')
  await check(pathToFileURL(join(process.argv[2] || source, 'index.html')).href, true)
  const dashboard = await ctx.newPage()
  await dashboard.goto(origin + '/#settings')
  const newPage = ctx.waitForEvent('page')
  await dashboard.getByText('Help centre ↗', { exact: true }).click()
  const tab = await newPage
  await tab.locator('h1').waitFor()
  assert.equal(tab.url(), origin + '/help/index.html')
  await tab.close()
  await dashboard.getByRole('button', { name: 'Account', exact: true }).click()
  await dashboard.locator('.popover a[href="/help/index.html"]').waitFor()
  await check(origin + '/help/index.html', false)
  assert.deepEqual(errors, [])
  console.log('Help centre passed')
} finally {
  await browser.close()
}
