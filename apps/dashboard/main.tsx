import './style.css'
import './appearance.css'
import './light.css'
import { apply, clearLook, readLook } from './theme.ts'
import { loadDirectory, warmWallpaper } from './startup.ts'

const loader = document.getElementById('desk-loader')!
const message = document.getElementById('desk-message')!
const bar = document.getElementById('desk-progress')!
try {
  loader.classList.toggle('still', localStorage.getItem('motion') === 'off')
  loader.classList.toggle('contrast', localStorage.getItem('contrast') === 'on')
} catch {
  // Follow the system motion preference if storage is disabled.
}

let completed = 0
function advance() {
  if (bar.getAttribute('aria-valuenow') === '3' || loader.classList.contains('failed')) return
  completed++
  bar.setAttribute('aria-valuenow', String(completed))
  bar.style.setProperty('--progress', String(completed / 3))
  if (completed === 2) message.textContent = 'Loading inbox…'
}

// Start the session check and local decode together, before the heavy dashboard renders.
const saved = readLook()
apply(saved, false)
const directory = loadDirectory().catch(() => null)
const wallpaper = warmWallpaper(saved)
let handedOff = false
void Promise.all([directory, wallpaper]).then(([data, look]) => {
  if (!handedOff && data?.businesses) apply(look, true)
  advance()
})
void import('./desk.tsx')
  .then(({ mount }) => {
    advance()
    handedOff = true
    mount()
  })
  .catch(() => {
    handedOff = true
    clearLook()
    loader.classList.add('failed')
    message.textContent = 'Unable to load Terra Desk.'
    document.getElementById('desk-retry')!.hidden = false
  })
