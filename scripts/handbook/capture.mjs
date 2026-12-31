// Capture only the local Vite build. All requests are intercepted, including external URLs.
import { chromium } from '@playwright/test'
import { writeFile, mkdir } from 'node:fs/promises'
import { fixture } from './fixtures.mjs'
import { join } from 'node:path'
const root = 'apps/dashboard/dist',
  out = 'apps/dashboard/public/help/img'
await mkdir(out, { recursive: true })
const browser = await chromium.launch(process.platform === 'win32' ? { channel: 'chrome' } : {})
const page = await browser.newPage({
  viewport: { width: 1360, height: 900 },
  locale: 'en-GB',
  timezoneId: 'Europe/London',
  serviceWorkers: 'block',
})
let signedOut = false,
  origin = 'http://127.0.0.1:4310'
page.on('pageerror', (e) => console.error('APP', e.message))
await page.route('**/*', async (r) => {
  const u = new URL(r.request().url())
  if (u.origin !== origin) return r.abort()
  if (u.pathname.startsWith('/v1/')) {
    if (signedOut)
      return r.fulfill({
        status: 401,
        json: { error: 'Sign in required' },
        headers: { 'x-desk-trial': '1' },
      })
    return fixture(r)
  }
  if (u.pathname === '/health') return r.fulfill({ json: { ok: true } })
  if (!/^\/(assets\/[\w.-]+)?$/.test(u.pathname)) return r.abort()
  const file = join(root, u.pathname === '/' ? 'index.html' : u.pathname)
  return r.fulfill({ path: file })
})
const wait = (ms) => page.waitForTimeout(ms),
  loc = (t) =>
    t.startsWith('@')
      ? page.locator(t.slice(1)).first()
      : page.getByText(t, { exact: true }).filter({ visible: true }).first()
page.setDefaultTimeout(2400)
async function go(hash) {
  await page.goto('about:blank')
  await page.goto(origin + '/#' + hash)
  await page.locator(signedOut ? '.welcome' : '.workspace').waitFor()
  await wait(630)
}
async function click(t) {
  await loc(t).click()
  await wait(210)
}
async function scan(id) {
  console.log(id, (await page.locator('body').innerText()).replace(/\n+/g, ' | ').slice(0, 1700))
}
async function shot(id, t) {
  const el = loc(t)
  await el.waitFor()
  await el.evaluate((e) =>
    e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
  )
  await wait(200)
  await page.mouse.move(0, 0)
  const box = await el.boundingBox(),
    size = page.viewportSize()
  if (!box || box.y < 0 || box.y + box.height > size.height) throw Error('Hidden target ' + id)
  await el.evaluate((target, { x, y, width, height }) => {
    if (target.closest('dialog')) {
      const style = document.createElement('style')
      style.id = 'guide-marker'
      style.textContent =
        '[data-frame]{outline: 4px solid #ff8a25 !important;outline-offset: 2px!important;box-shadow:0 0 0 7px #fff8!important}'
      target.setAttribute('data-frame', '')
      document.head.append(style)
      return
    }
    const mark = document.createElement('div')
    mark.id = 'guide-marker'
    Object.assign(mark.style, {
      position: 'fixed',
      left: x - 5 + 'px',
      top: y - 5 + 'px',
      width: width + 10 + 'px',
      height: height + 10 + 'px',
      borderRadius: '12px',
      border: '3px solid #ff8a25',
      boxSizing: 'border-box',
      boxShadow: '0 0 0 2px #fff9,0 0 0 6px #ff8a2538',
      pointerEvents: 'none',
      zIndex: 2147483647,
    })
    ;(document.querySelector('dialog[open]') || document.body).append(mark)
  }, box)
  const png = await page.screenshot({ animations: 'disabled' })
  const data = await page.evaluate(
    async (url) => {
      document.querySelector('#guide-marker').remove()
      document.querySelector('[data-frame]')?.removeAttribute('data-frame')
      const img = new Image()
      img.src = url
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      c.getContext('2d').drawImage(img, 0, 0)
      return c.toDataURL('image/webp', 0.88).split(',')[1]
    },
    'data:image/png;base64,' + png.toString('base64'),
  )
  await writeFile(join(out, id + '.webp'), Buffer.from(data, 'base64'))
  console.log('OK', id)
}
const targets = {
  trial: ['', 'tunnel=@input[placeholder="Paste your code"]'],
  owner: ['', 'owner=@input[type=email]', 'password=Forgot password?'],
  code: ['', '!@[aria-label="Account"]', 'code=Password recovery'],
  home: [
    '',
    'overview=@.tabs button:first-child',
    'inbox=@[aria-label="Open unified inbox"]',
    'settings=@[aria-label="Settings"]',
    'appearance=@[aria-label="Appearance"]',
    'account=@[aria-label="Account"]',
    '!@[aria-label="Account"]',
    'help=Help centre ↗',
  ],
  look: [
    '',
    '!@[aria-label="Appearance"]',
    'mode=Light',
    'wall=@.look-walls',
    'photo=Upload my photo',
    'colour=Glass colour',
    'glass=@#glass-transparency',
  ],
  settings: [
    'settings',
    'setup=@.settings-shortcut[aria-label="Guided setup"]',
    'health=@.settings-shortcut[aria-label="System Health"]',
    'updates=Check for updates',
    'business=Add business',
    'account-add=Add account',
    'display=@[aria-label="Higher contrast"]',
    'messenger=Messenger',
    '!Instagram',
    'instagram=Instagram',
    '!WhatsApp',
    'whatsapp=WhatsApp',
    '!Hostinger Mail',
    'mail=Hostinger Mail',
    '!OpenAI',
    'openai=OpenAI',
  ],
  guide: [
    'setup',
    'profile=Save profile',
    'logo=@input[type=file]',
    'save-setup=Save progress',
    '!2. Channels',
    'channels=Refresh channels',
    '!3. Website form',
    'form=Open Forms',
    '!4. Sales',
    'reminder=Save reminder',
    '!5. Recovery',
    'recovery=5. Recovery',
    '!6. Test enquiry',
    'check=Check server health',
  ],
  health: [
    'health',
    'refresh=Refresh',
    'storage=Disk space',
    'backup=Encrypted backup',
    'copy=Off-server copy',
    'evidence=Awaiting evidence',
  ],
  inbox: [
    'hostinger',
    'qualified=@button[data-source=qualified]',
    'all=@button[data-source=all]',
    'email=@button[data-source=email]',
    'quote=@button[data-source=quote]',
    'chat=@button[data-source=chat]',
    'unread=@button[data-view=unread]',
    'priority=@button[data-view=priority]',
    'drafts=@button[data-view=drafts]',
    'awaiting=@button[data-view=awaiting]',
    'archived=@button[data-view=archived]',
    'category=@label:has-text("AI category") select',
    'message=@.message-trigger .uw-subject',
    'compose=New email',
    'report=View report',
    '!@button[data-source=email]',
    '!@button[data-source=upwork]',
    'upwork=@button[data-source=upwork]',
    '!Interview invitation · Website for a pottery studio',
    'assessment=Interview invitation · Website for a pottery studio',
  ],
  skills: [
    'skills',
    'skills=New skill',
    'library=Library',
    'import=Import file',
    '!Catalogue',
    'catalogue=Catalogue',
    '!Channels',
    'ai=Channels',
    '!Test lab',
    'lab=Test lab',
  ],
  sales: [
    'sales',
    'pipeline=Pipeline',
    'deal=Alex Morgan',
    'assistant=Sales assistant',
    'invoice-deal=Create invoice',
    'stage=@select[aria-label*="tage"]',
    '!Customers',
    'customers=Customers',
    '!Follow-ups',
    'follow=Follow-ups',
    '!Performance',
    'performance=Performance',
    '!Preferences',
    'preferences=Preferences',
  ],
  reports: [
    'reports',
    'period=@[aria-label="Reporting period"]',
    'accounts=Performance by account',
    'quality=Enquiry quality',
  ],
  billing: [
    'invoices',
    'invoices=@.tabs button:has-text("Invoices")',
    'sandbox=Sandbox',
    'net=Net payments',
    'overdue=Overdue',
    'refunds=Refunds',
    '!Stripe settings',
    'test=Test connection',
    '!Stripe settings',
    '!New client',
    'new-client=Save customer',
    'existing=@input[name=existing]',
    '!New project',
    'project=Save project',
    '!New invoice',
  ],
  paid: [
    'invoices',
    '!Website build · Design review',
    'link=Copy payment link',
    'sync=Sync',
    'void=Void invoice',
    '!Clients',
    'history=Payment history',
    '!Projects',
    'start=Start project',
    'complete=Complete project',
    '!Create invoice',
    'type=@label:has-text("Invoice type") select',
    'due=Due in days',
    'item=Add item',
    'create=Create invoice and payment link',
  ],
  phone: ['hostinger', 'mobile=@[aria-label="Appearance"]'],
}
let failed = 0
for (const [name, [hash, ...actions]] of Object.entries(targets)) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue
  try {
    await page.setViewportSize({
      width: name === 'phone' ? 390 : 1360,
      height: name === 'phone' ? 844 : 900,
    })
    signedOut = ['owner', 'trial'].includes(name)
    origin = ['owner', 'code'].includes(name)
      ? 'https://desk.example.test'
      : 'http://127.0.0.1:4310'
    await go(hash)
    for (const a of actions) {
      try {
        if (a === '?') {
          await scan(name)
          continue
        }
        if (a.startsWith('!')) {
          await click(a.slice(1))
          continue
        }
        let n = a.indexOf('=')
        await shot(a.slice(0, n), a.slice(n + 1))
      } catch (e) {
        console.log('MISS', name, a, e.message.slice(0, 128))
        failed++
      }
    }
  } catch (e) {
    console.log('FAIL', name, e.message.slice(0, 130))
    failed++
  }
}
await browser.close()
if (failed) process.exitCode = 1
