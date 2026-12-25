export const storageKey = 'desk.appearance.v1'
export const wallpapers = ['Neural', 'Aurora', 'Sunset', 'Lagoon', 'Plain'] as const
export const swatches = {
  Original: '#1c2940',
  Ocean: '#2478cb',
  Jade: '#118475',
  Violet: '#8456ca',
  Berry: '#bd467a',
  Amber: '#cf7825',
  Slate: '#68768c',
}
export type Look = {
  mode: 'light' | 'dark'
  background: (typeof wallpapers)[number] | 'Photo'
  tint: string
  transparency?: number
  photo?: string
}
export const original: Look = { mode: 'dark', background: 'Neural', tint: swatches.Original }

function isOriginalPalette(look: Look) {
  return look.mode === 'dark' && look.tint === original.tint && look.background === 'Neural'
}

// The original Neural gradient is roughly half transparent. Other themes use flat glass.
export function glassTransparency(look: Look) {
  return look.transparency ?? (isOriginalPalette(look) ? 50 : look.mode === 'light' ? 13 : 18)
}

export function displayPreference(key: 'motion' | 'contrast') {
  try {
    const value = localStorage.getItem(key)
    return key === 'motion' ? value !== 'off' : value === 'on'
  } catch {
    return key === 'motion'
  }
}

export function readLook(): Look {
  try {
    const { mode, background, tint, photo, transparency } = JSON.parse(
      localStorage.getItem(storageKey) || '{}',
    )
    if (
      (mode !== 'dark' && mode !== 'light') ||
      typeof tint !== 'string' ||
      !/^#[a-f0-9]{6}$/i.test(tint)
    )
      return original
    const look: Look = { mode, background, tint }
    if (Number.isInteger(transparency) && transparency >= 0 && transparency <= 100)
      look.transparency = transparency
    if (wallpapers.includes(background)) return look
    if (
      background === 'Photo' &&
      typeof photo === 'string' &&
      photo.length <= 1500000 &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo)
    )
      return { ...look, photo }
  } catch {
    /* A private browser may block storage. */
  }
  return original
}

export function apply(look: Look, authenticated = true) {
  const root = document.documentElement
  const transparency = glassTransparency(look)
  root.toggleAttribute('data-original-look', isOriginalPalette(look))
  root.toggleAttribute('data-adjusted-glass', isOriginalPalette(look) && transparency !== 50)
  root.style.setProperty('--desk-glass-opacity', 100 - transparency + '%')
  root.dataset.mode = look.mode
  if (look.tint === original.tint) root.style.removeProperty('--desk-tint')
  else root.style.setProperty('--desk-tint', look.tint)
  // Glass and bundled backgrounds can render immediately. Never expose a photo before sign-in.
  if (look.background === 'Photo' && !authenticated) {
    delete root.dataset.wallpaper
    root.style.removeProperty('--desk-photo')
    return
  }
  root.dataset.wallpaper = look.background
  if (look.background === 'Photo' && look.photo)
    root.style.setProperty('--desk-photo', 'url("' + look.photo + '")')
  else root.style.removeProperty('--desk-photo')
}

export function clearLook() {
  const root = document.documentElement
  delete root.dataset.originalLook
  delete root.dataset.adjustedGlass
  delete root.dataset.mode
  delete root.dataset.wallpaper
  root.style.removeProperty('--desk-glass-opacity')
  root.style.removeProperty('--desk-photo')
  root.style.removeProperty('--desk-tint')
}
