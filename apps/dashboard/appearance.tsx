import React, { useLayoutEffect, useRef, useState } from 'react'
import { Check, ImagePlus, Moon, Palette, RotateCcw, Sun, X } from 'lucide-react'
import './appearance.css'
import './light.css'

const storageKey = 'desk.appearance.v1'
const wallpapers = ['Neural', 'Aurora', 'Sunset', 'Lagoon', 'Plain'] as const
const swatches = {
  Original: '#1c2940',
  Ocean: '#2478cb',
  Jade: '#118475',
  Violet: '#8456ca',
  Berry: '#bd467a',
  Amber: '#cf7825',
  Slate: '#68768c',
}
type Look = {
  mode: 'light' | 'dark'
  background: (typeof wallpapers)[number] | 'Photo'
  tint: string
  transparency?: number
  photo?: string
}
const original: Look = { mode: 'dark', background: 'Neural', tint: swatches.Original }

function isOriginalPalette(look: Look) {
  return look.mode === 'dark' && look.tint === original.tint && look.background === 'Neural'
}

// The original Neural gradient is roughly half transparent. Other themes use flat glass.
function glassTransparency(look: Look) {
  return look.transparency ?? (isOriginalPalette(look) ? 50 : look.mode === 'light' ? 13 : 18)
}

function readLook(): Look {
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

// Decode and re-encode locally. Only the resized pixels are stored in this browser.
async function preparePhoto(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error()
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error()
    ctx.fillStyle = '#142340'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.85, 0.65, 0.42]) {
      const image = canvas.toDataURL('image/jpeg', quality)
      if (image.startsWith('data:image/jpeg;') && image.length <= 1500000) return image
    }
    throw Error()
  } finally {
    bitmap.close()
  }
}

export function useAppearance(authenticated: boolean) {
  const [saved, setSaved] = useState(readLook)
  const [editing, setEditing] = useState(false)
  const [ready, setReady] = useState(saved.background !== 'Photo')
  useLayoutEffect(() => {
    try {
      const loader = document.getElementById('desk-loader')
      loader?.classList.toggle('still', localStorage.getItem('motion') === 'off')
      loader?.classList.toggle('contrast', localStorage.getItem('contrast') === 'on')
    } catch {
      // The system motion preference still applies when browser storage is blocked.
    }
  }, [])
  useLayoutEffect(() => {
    // Restore the sign-in screen when the workspace unmounts.
    return () => {
      const root = document.documentElement
      delete root.dataset.originalLook
      delete root.dataset.adjustedGlass
      root.style.removeProperty('--desk-glass-opacity')
      delete root.dataset.mode
      delete root.dataset.wallpaper
      root.style.removeProperty('--desk-photo')
      root.style.removeProperty('--desk-tint')
    }
  }, [])
  useLayoutEffect(() => {
    apply(saved, authenticated)
  }, [authenticated, saved, editing])
  useLayoutEffect(() => {
    if (!authenticated || ready || !saved.photo) return
    // Keep the loader visible while the browser decodes the local image.
    let cancelled = false
    const image = new Image()
    image.src = saved.photo
    image.decode().then(
      () => {
        if (!cancelled) setReady(true)
      },
      () => {
        if (cancelled) return
        setSaved({ mode: saved.mode, tint: saved.tint, background: 'Plain' })
        setReady(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [authenticated, ready, saved])
  return {
    ready,
    open: () => setEditing(true),
    dialog: editing && <Editor initial={saved} close={() => setEditing(false)} commit={setSaved} />,
  }
}

function apply(look: Look, authenticated = true) {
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

function Editor({
  initial,
  close,
  commit,
}: {
  initial: Look
  close: () => void
  commit: (value: Look) => void
}) {
  const [look, update] = useState(initial)
  const transparency = glassTransparency(look)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useLayoutEffect(() => apply(look), [look])
  function save() {
    const value = { ...look }
    if (value.background !== 'Photo') delete value.photo
    try {
      localStorage.setItem(storageKey, JSON.stringify(value))
    } catch {
      setError('Could not save in this browser. Allow site storage or try a smaller photo.')
      return
    }
    commit(value)
    close()
  }
  async function choose(file: File) {
    setBusy(true)
    setError('')
    try {
      const photo = await preparePhoto(file)
      update((current) => ({ ...current, background: 'Photo', photo }))
    } catch {
      setError('Choose a readable JPG, PNG or WebP image up to 10 MB.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog className="appearance" ref={dialog} aria-labelledby="appearance-name" onCancel={close}>
      <div className="look-head">
        <Palette />
        <h2 id="appearance-name">Appearance</h2>
        <button aria-label="Close appearance" onClick={close}>
          <X />
        </button>
      </div>
      <div className="look-content">
        <div className="look-preview" aria-hidden="true">
          <div>
            <div />
            <div />
            <div />
            <div />
          </div>
        </div>
        <div className="look-mode" role="group" aria-label="Colour mode">
          {(['dark', 'light'] as const).map((mode) => (
            <button
              key={mode}
              aria-pressed={look.mode === mode}
              onClick={() => update({ ...look, mode })}
            >
              {mode === 'dark' ? <Moon /> : <Sun />}
              {mode === 'dark' ? 'Dark' : 'Light'}
            </button>
          ))}
        </div>
        <fieldset disabled={busy}>
          <legend>Background image</legend>
          <div className="look-walls">
            {wallpapers.map((name) => (
              <button
                key={name}
                aria-pressed={look.background === name}
                onClick={() => {
                  setError('')
                  update({ ...look, background: name })
                }}
              >
                <span data-wallpaper={name}>{look.background === name && <Check />}</span>
                {name}
              </button>
            ))}
          </div>
          <input
            hidden
            ref={upload}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Choose background image"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void choose(file)
            }}
          />
          <div className="look-upload">
            {look.photo && (
              <button
                aria-label="Use my photo"
                aria-pressed={look.background === 'Photo'}
                onClick={() => update({ ...look, background: 'Photo' })}
              >
                <img src={look.photo} alt="" />
                {look.background === 'Photo' && <Check />}
              </button>
            )}
            <button onClick={() => upload.current?.click()}>
              <ImagePlus />
              {busy ? 'Preparing…' : look.photo ? 'Replace photo' : 'Upload my photo'}
            </button>
          </div>
          <small>JPG, PNG or WebP · Up to 10 MB</small>
        </fieldset>
        <fieldset>
          <legend>Glass colour</legend>
          <div className="look-tints">
            {Object.entries(swatches).map(([name, tint]) => (
              <button
                key={name}
                title={name}
                aria-label={name + ' glass'}
                style={{ backgroundColor: tint }}
                aria-pressed={look.tint === tint}
                onClick={() => update({ ...look, tint })}
              >
                {look.tint === tint && <Check />}
              </button>
            ))}
            <label title="Custom colour">
              <input
                type="color"
                aria-label="Custom glass colour"
                value={look.tint}
                onChange={(e) => update({ ...look, tint: e.target.value })}
              />
              {!Object.values(swatches).includes(look.tint) && <Check />}
            </label>
          </div>
        </fieldset>
        <div className="look-transparency">
          <label htmlFor="glass-transparency">Glass transparency</label>
          <span aria-hidden="true">{transparency}%</span>
          <input
            id="glass-transparency"
            type="range"
            min="0"
            max="100"
            value={transparency}
            aria-valuetext={transparency + '%'}
            onChange={(e) => update({ ...look, transparency: e.target.valueAsNumber })}
          />
          <small>Higher contrast keeps the dashboard opaque.</small>
        </div>
        <small>Saved only in this browser. Your photo stays on this device.</small>
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="look-actions">
        <button
          onClick={() => {
            setError('')
            update(original)
          }}
          disabled={busy}
        >
          <RotateCcw />
          Reset
        </button>
        <button onClick={close}>Cancel</button>
        <button className="look-save" onClick={save} disabled={busy}>
          Save
        </button>
      </div>
    </dialog>
  )
}
