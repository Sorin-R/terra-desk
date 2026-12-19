import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { design, kinds, preset, problem, validCSS, type Kind } from '../terra-forms/model.ts'
import { parseColour } from '../terra-forms/colour.ts'
import { normalise, render } from '../terra-forms/engine.ts'
import { portable, receiverDesign } from '../terra-forms/project.ts'
describe('Terra Forms', () => {
  it('defaults older forms to copying the mailbox and honours an explicit opt-out', () => {
    const { delivery, ...legacy } = preset('Contact')
    expect(delivery).toBe('both')
    expect(design.parse(legacy).delivery).toBe('both')
    expect(design.parse({ ...legacy, delivery: 'desk' }).delivery).toBe('desk')
    expect(design.parse({ ...legacy, delivery: 'email' }).delivery).toBe('email')
    expect(design.safeParse({ ...legacy, delivery: 'none' }).success).toBe(false)
  })
  it('normalises colours for the picker and renders their CSS values safely', () => {
    const d = preset('Contact')
    for (const [value, hex] of Object.entries({
      '#abc8': '#aabbcc',
      FFAA33: '#ffaa33',
      rebeccapurple: '#663399',
      transparent: '#000000',
      'rgba(255, 0, 0, 0.4)': '#ff0000',
      'rgb(100% 0% 0% / 80%)': '#ff0000',
      'hsl(0.5turn 100% 50%)': '#00ffff',
      'hwb(240 0% 0%)': '#0000ff',
      'hsv(180,100%,100%)': '#00ffff',
      'hsb(60,100,100)': '#ffff00',
      'cmyk(0%, 100%, 100%, 0%)': '#ff0000',
    })) {
      expect(parseColour(value)?.hex).toBe(hex)
      const doc = render(design.parse({ ...d, ink: value }), 1)
      expect(doc).toContain('1px solid ' + hex + '40')
    }
    for (const value of [
      'oklab(60% 0.1 0.2)',
      'lab(70% 10 20)',
      'lch(60% 20 40)',
      'oklch(70% 0.15 240)',
      'color(display-p3 1 0 .4)',
    ]) {
      expect(render(design.parse({ ...d, accent: value }), 1)).toContain('background:' + value)
    }
    expect(
      validCSS('button { color: rgb(12 34 56 / 75%); background-color: hsl(200 100% 40%) }'),
    ).toBe(true)
    for (const value of [
      '',
      'url(https://example.com)',
      '#gggggg',
      'no-such-colour',
      'red;display:none',
      'red</style><script>alert(1)</script>',
      'rgb(0, 0, 0);color:red',
      'var(--x)',
      'cmyk(100, -1, 0, 0)',
    ]) {
      expect(design.safeParse({ ...d, background: value }).success).toBe(false)
    }
  })
  it('only renders escaped content and a limited CSS subset', () => {
    const d = preset('Contact')
    d.title = '<img src=x onerror="test">'
    d.fields[0]!.hint = '</label><script>test</script>'
    const html = render(d, 1, true)
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script')
    expect(validCSS('button { background-color: #aaff66; padding: 10px 15px }')).toBe(true)
    for (const value of [
      '@import "https://x"',
      'form{display:none}',
      'input{color:url(//x)}',
      '</style><script>x</script>',
      'button{position:fixed}',
    ])
      expect(validCSS(value)).toBe(false)
  })
  it('validates keys and field choices', () => {
    const d = preset('Contact')
    d.fields[0]!.key = 'email'
    expect(problem(d)).toBeTruthy()
    d.fields[0]!.key = '__proto__'
    expect(design.safeParse(d).success).toBe(false)
    d.fields[0]!.key = 'first_name'
    d.fields[0]!.type = 'checks'
    d.fields[0]!.options = ['Red', 'Blue']
    const submit = (selection: string[]) =>
      normalise(d, {
        submissionId: randomUUID(),
        answers: { first_name: selection, email: 'a@example.test', details: 'New project' },
      })
    expect(typeof submit(['Red', 'Blue'])).toBe('object')
    expect(typeof submit(['Red', 'Red'])).toBe('string')
    expect(typeof submit(['Green'])).toBe('string')
    expect(typeof submit([])).toBe('string')
  })
  it('can render each type and enforces the upload format', () => {
    const d = preset('Contact')
    for (const kind of Object.keys(kinds) as Kind[]) {
      d.fields[0]!.type = kind
      expect(render(d, 1)).toContain('Send enquiry')
    }
    d.fields[0]!.type = 'file'
    expect(
      typeof normalise(d, {
        submissionId: randomUUID(),
        answers: {
          name: 'data:image/png;base64,PGh0bWw+',
          email: 'test@example.test',
          details: 'Site',
        },
      }),
    ).toBe('string')
  })
  it('registers server-only destinations and leaves mail to the standalone form', () => {
    const p = portable('source', preset('Contact'))
    expect(receiverDesign(p)).toMatchObject({ access: 'agent', delivery: 'desk', origin: '' })
    expect(receiverDesign({ ...p, form: { ...p.form, delivery: 'email' } })).toBeNull()
    expect(receiverDesign({ ...p, format: 'other' })).toBeNull()
    const form = {
      ...p.form,
      quote: { forward: true },
      fields: p.form.fields.map((f) => ({ ...f, when: { rules: [] } })),
    }
    const r = receiverDesign({ ...p, form })
    expect(r?.fields.every((f) => !f.required)).toBe(true)
    expect(r?.fields.at(-1)?.key).toBe('estimated_total')
  })
})
