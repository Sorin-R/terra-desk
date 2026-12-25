import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { simpleParser } from 'mailparser'
import { expect, it, vi } from 'vitest'
import { metaToken } from '../packages/workflows/meta.ts'
import { sanitise } from '../packages/workflows/qualification.ts'
import { normalise } from '../terra-forms/engine.ts'
import { preset } from '../terra-forms/model.ts'

it('converts HTML-only mail to readable text with the locked parser dependencies', async () => {
  const mail = await simpleParser(
    'Content-Type: text/html; charset=utf-8\r\n\r\n<p>Website <b>enquiry</b> &amp; estimate</p>',
  )
  expect(mail.text?.trim()).toBe('Website enquiry & estimate')
})

it('rejects invisible control characters in provider credentials and cleans lead text', () => {
  const example = 'example-token-12345'
  expect(metaToken.safeParse(example).success).toBe(true)
  for (const character of ['\0', '\n', '\t', '\x7f', '\u0090', '\u200b'])
    expect(metaToken.safeParse(example + character).success).toBe(false)
  expect(sanitise('Hello\u0090\u0000there')).toBe('Hello there')
})

it('only accepts canonical attachment encodings even when file signatures match', () => {
  const design = preset('Contact')
  design.fields[0]!.type = 'file'
  const submit = (data: string) =>
    normalise(design, {
      submissionId: randomUUID(),
      answers: {
        name: 'data:application/pdf;base64,' + data,
        email: 'alex@example.test',
        details: 'Site',
      },
    })
  const pdf = Buffer.from('%PDF-1.7').toString('base64')
  expect(submit(pdf)).toMatchObject({ attachment: pdf })
  expect(typeof submit(pdf + '=')).toBe('string')
  expect(typeof submit(pdf.slice(0, -1))).toBe('string')
})

it.each(['send', 'existing'])(
  'allows safe retries after aborted reads and timeouts in %s.js',
  async (script) => {
    let submit!: (event: { preventDefault(): void }) => Promise<void>
    const status = { textContent: '', setAttribute: vi.fn() }
    const button = { disabled: false }
    const file = new File(['sample'], 'file.pdf')
    class Form {
      dataset = { version: '1', success: 'Sent' }
      after() {}
      hasAttribute() {
        return false
      }
      setAttribute() {}
      querySelector(name: string) {
        return name === 'output' ? status : button
      }
      querySelectorAll(name: string) {
        return name === '[name]' ? [{ name: 'doc', type: 'file' }] : []
      }
      addEventListener(_type: string, listener: typeof submit) {
        submit = listener
      }
      reset() {}
      replaceChildren() {}
    }
    const form = new Form()
    const ids: string[] = []
    let interrupted = true
    const timeout = vi.fn((callback: () => void) => {
      if (ids.length === 0) callback()
      return 1
    })
    const clear = vi.fn()
    const fetch = vi.fn(async (_url: string, options: RequestInit) => {
      ids.push(JSON.parse(String(options.body)).submissionId)
      options.signal?.throwIfAborted()
      return { ok: true, json: async () => ({}) }
    })
    runInNewContext(
      readFileSync(new URL('../terra-forms/public/' + script + '.js', import.meta.url), 'utf8'),
      {
        document: {
          currentScript: {
            dataset: { ...form.dataset, fields: JSON.stringify([['doc', 'doc', 'file']]) },
          },
          createElement: () => status,
          querySelector: () => form,
        },
        location: { pathname: '/fixture' },
        crypto: { randomUUID },
        HTMLFormElement: Form,
        AbortController,
        setTimeout: timeout,
        clearTimeout: clear,
        fetch,
        File,
        FormData: class {
          get() {
            return file
          }
          getAll() {
            return [file]
          }
        },
        FileReader: class {
          onabort!: () => void
          onload!: () => void
          readAsDataURL() {
            if (interrupted) this.onabort()
            else this.onload()
          }
        },
      },
    )
    const event = { preventDefault: vi.fn() }
    await submit(event)
    expect(status.textContent).toBe('Cannot open file.')
    expect(fetch).not.toHaveBeenCalled()
    interrupted = false
    await submit(event)
    expect(status.textContent).toContain('timed out')
    expect(timeout).toHaveBeenCalledWith(expect.any(Function), 30000)
    expect(clear).toHaveBeenCalledWith(1)
    expect(button.disabled).toBe(false)
    await submit(event)
    expect(status.textContent).toBe('Sent')
    expect(ids[0]).toBeTruthy()
    expect(ids).toEqual([ids[0], ids[0]])
  },
)
