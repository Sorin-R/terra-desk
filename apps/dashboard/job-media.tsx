import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2 } from 'lucide-react'
import { summary, type Job } from '../../packages/contracts/jobs.ts'
import type { Run } from './use-visits.ts'
function bytes(b: ArrayBuffer) {
  let s = ''
  const a = new Uint8Array(b)
  for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192))
  return btoa(s)
}
export async function prepareFile(f: File) {
  if (f.size > 10000000) throw Error('Choose a smaller photo.')
  const name =
    f.name
      .replace(/\.[^.]*$/, '')
      .replace(/[^\p{L}\p{N} _-]/gu, '_')
      .slice(0, 85) || 'file'
  if (f.type === 'text/plain' && f.size <= 65536)
    return { type: f.type, name: name + '.txt', bytes: bytes(await f.arrayBuffer()) }
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type))
    throw Error('Choose a JPG, PNG, WebP or small text file.')
  const img = await createImageBitmap(f)
  try {
    const scale = Math.min(1, 560 / Math.max(img.width, img.height)),
      c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.width * scale))
    c.height = Math.max(1, Math.round(img.height * scale))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return { type: 'image/png', name: name + '.png', bytes: c.toDataURL('image/png').split(',')[1] }
  } finally {
    img.close()
  }
}
async function wav(blob: Blob) {
  const src = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer())
  const samples = src.getChannelData(0).subarray(0, 960000)
  const b = new ArrayBuffer(44 + samples.length * 2),
    d = new DataView(b)
  for (const [s, i] of [
    ['RIFF', 0],
    ['WAVEfmt ', 8],
    ['data', 36],
  ] as const)
    new Uint8Array(b, i, s.length).set(new TextEncoder().encode(s))
  for (const [i, v] of [
    [4, b.byteLength - 8],
    [16, 16],
    [24, 16000],
    [28, 32000],
    [40, b.byteLength - 44],
  ] as const)
    d.setUint32(i, v, true)
  for (const [i, v] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ] as const)
    d.setUint16(i, v, true)
  samples.forEach((s, i) =>
    d.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true),
  )
  return bytes(b)
}
export function JobMedia({
  job,
  run,
  append,
}: {
  job: Job
  run: Run
  append: (s: string) => void
}) {
  const [lang, pick] = useState<'' | 'en' | 'fr' | 'ro'>(''),
    [raw, original] = useState('')
  const [audio, enable] = useState(false),
    [status, tell] = useState(''),
    [recording, record] = useState(false),
    [working, wait] = useState(false)
  const stop = useRef<null | (() => void)>(null),
    generation = useRef(0)
  function clear() {
    generation.current++
    stop.current?.()
    stop.current = null
    window.speechSynthesis?.cancel()
  }
  useEffect(() => () => clear(), [])
  const answer = summary(job)
  function speak() {
    const engine = window.speechSynthesis
    const voice = engine?.getVoices().find((v) => v.localService && v.lang.startsWith('en'))
    if (!voice) {
      tell('No local English voice available. Read the text above.')
      return
    }
    engine.cancel()
    const line = new SpeechSynthesisUtterance(answer)
    line.voice = voice
    line.onerror = () => tell('Speech unavailable. Read the text above.')
    engine.speak(line)
  }
  async function start() {
    const id = ++generation.current
    wait(true)
    tell('')
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const release = () => stream?.getTracks().forEach((t) => t.stop())
      if (id !== generation.current) {
        release()
        return
      }
      const recorder = new MediaRecorder(stream),
        chunks: Blob[] = []
      const finish = () => {
        if (recorder.state !== 'inactive') recorder.stop()
        release()
      }
      const timer = setTimeout(finish, 59000)
      stop.current = () => {
        clearTimeout(timer)
        finish()
      }
      recorder.ondataavailable = (e) => chunks.push(e.data)
      recorder.onstop = async () => {
        clearTimeout(timer)
        release()
        if (id !== generation.current) return
        record(false)
        stop.current = null
        tell('Preparing transcript…')
        try {
          const encoded = await wav(new Blob(chunks, { type: recorder.mimeType }))
          if (id !== generation.current) return
          const result = await run(
            {
              op: 'dictate',
              id: job.id,
              version: job.version,
              language: lang || undefined,
              type: 'wav',
              bytes: encoded,
            },
            '',
            false,
          )
          if (id === generation.current && result?.text) {
            original(result.text)
            append(result.text)
          }
        } catch {
          if (id === generation.current)
            tell('Unable to read this recording. Type your notes instead.')
        } finally {
          if (id === generation.current) {
            wait(false)
            tell((s) => (s === 'Preparing transcript…' ? '' : s))
          }
        }
      }
      recorder.start()
      record(true)
    } catch {
      stop.current?.()
      stream?.getTracks().forEach((t) => t.stop())
      if (id === generation.current) {
        wait(false)
        tell('Microphone unavailable. You can still type.')
      }
    }
  }
  return (
    <>
      <p>{answer}</p>
      <label className="qt-check">
        <input
          type="checkbox"
          checked={audio}
          onChange={(e) => {
            clear()
            record(false)
            wait(false)
            tell('')
            enable(e.target.checked)
          }}
        />
        Enable audio for this job
      </label>
      {audio && (
        <>
          <label>
            Dictation language
            <select
              value={lang}
              disabled={recording || working}
              onChange={(e) => pick(e.target.value as typeof lang)}
            >
              <option value="">Detect automatically</option>
              <option value="en">English</option>
              <option value="fr">Français</option>
              <option value="ro">Română</option>
            </select>
          </label>
          {raw && (
            <details>
              <summary>Latest original transcript · this session</summary>
              <p>{raw}</p>
            </details>
          )}
          <small>
            Read aloud uses a local voice for counts only. Dictation sends up to one minute to the
            configured transcription provider on stop. Desk does not save the recording. Check
            permission before recording.
          </small>
          <div className="qt-buttons">
            <button type="button" disabled={working} onClick={speak}>
              <Volume2 />
              Read summary
            </button>
            {!job.closed &&
              (recording ? (
                <>
                  <button type="button" onClick={() => stop.current?.()}>
                    <Square />
                    Stop and transcribe
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clear()
                      record(false)
                      wait(false)
                    }}
                  >
                    Discard recording
                  </button>
                </>
              ) : (
                <button type="button" disabled={working} onClick={() => void start()}>
                  <Mic />
                  Dictate notes
                </button>
              ))}
          </div>
          {status && <small role="status">{status}</small>}
        </>
      )}
    </>
  )
}
