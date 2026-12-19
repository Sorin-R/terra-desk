import { z } from 'zod'
import { parseColour } from './colour.ts'
export const kinds = {
  text: 'Short text',
  textarea: 'Long text',
  email: 'Email',
  tel: 'Phone number',
  url: 'Website',
  number: 'Number',
  select: 'Dropdown',
  radio: 'Single choice',
  checkbox: 'Checkbox',
  checks: 'Checkbox group',
  multiple: 'Multiple select',
  date: 'Date',
  time: 'Time',
  'datetime-local': 'Date & time',
  month: 'Month',
  week: 'Week',
  range: 'Slider',
  rating: 'Rating',
  color: 'Colour',
  file: 'File upload',
  hidden: 'Hidden value',
  heading: 'Section title',
  note: 'Paragraph',
}
export type Kind = keyof typeof kinds
export const choices = (type: Kind) => ['select', 'radio', 'checks', 'multiple'].includes(type)
export const layout = (type: Kind) => type === 'heading' || type === 'note'
export const list = (type: Kind) => type === 'multiple' || type === 'checks'
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n\0]*$/)
const field = z.strictObject({
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,39}$/)
    .refine(
      (v) =>
        ![
          'constructor',
          'prototype',
          'website_check',
          'dataset',
          'querySelector',
          'querySelectorAll',
          'replaceChildren',
          'addEventListener',
        ].includes(v),
    ),
  label: line(180).min(1),
  type: z.enum(Object.keys(kinds) as [Kind, ...Kind[]]),
  hint: line(240),
  required: z.boolean(),
  half: z.boolean(),
  options: z.array(line(100).min(1)).max(50),
})
export type Field = z.infer<typeof field>
const colour = z
  .string()
  .trim()
  .refine((v) => !!parseColour(v), 'Enter a valid colour.')
export const design = z.strictObject({
  title: line(100).min(1),
  description: z.string().trim().max(500),
  submit: line(50).min(1),
  success: line(240).min(1),
  origin: z
    .string()
    .max(250)
    .refine((v) => {
      try {
        return !v || (new URL(v).origin === v && /^https?:\/\//.test(v))
      } catch {
        return false
      }
    }),
  access: z.enum(['web', 'agent', 'chat']),
  delivery: z.enum(['both', 'desk', 'email']).default('both'),
  fields: z.array(field).min(1).max(60),
  background: colour,
  ink: colour,
  accent: colour,
  buttonInk: colour,
  surface: colour,
  radius: z.number().int().min(0).max(40),
  font: z.enum(['system-ui', 'Georgia', 'Arial', 'monospace']),
  gap: z.number().int().min(6).max(40),
  css: z.string().max(4000),
})
export type Design = z.infer<typeof design>
export type Saved = {
  id: string
  version: number
  draft: Design
  published: Design | null
  connected: boolean
  hasKey: boolean
  total: number
  desk: number
  accepted: number
  pending: number
  attention: number
}
export type Directory = {
  available: boolean
  businesses: { name: string; id: string }[]
  accounts: { id: string; address: string }[]
  account: string | null
  forms: Saved[]
}
export const properties =
  'color|background-color|border-color|border-width|border-radius|padding|margin|gap|font-size|font-weight|line-height|letter-spacing|text-align|text-transform|border-style|font-family'
export function validCSS(css: string) {
  const block =
    /^(form|h1|label|input|select|textarea|button|fieldset|legend|p|\.field|\.control)\s*\{([^{}]+)\}/
  let rest = css.trim()
  while (rest) {
    const match = rest.match(block)
    if (!match) return false
    for (const item of match[2]!.split(';')) {
      if (!item.trim()) continue
      const value = /^(?:background-color|color|border-color)\s*:\s*(.+)$/.exec(item.trim())?.[1]
      if (value && parseColour(value)?.css === value) continue
      if (
        !new RegExp(
          '^(' + properties + ')\\s*:\\s*(#[a-fA-F0-9]{3,8}|[a-zA-Z0-9% .-]{1,60})$',
        ).test(item.trim())
      )
        return false
    }
    rest = rest.slice(match[0].length).trim()
  }
  return true
}
export function problem(d: Design) {
  if (!validCSS(d.css)) return 'Check the CSS selectors and properties in Style.'
  if (!d.fields.some((f) => !layout(f.type) && f.type !== 'hidden')) return 'Add a visible input.'
  const keys = new Set<string>()
  for (const f of d.fields) {
    if (keys.has(f.key)) return 'Use a unique API key for each field. Duplicate field ' + f.key
    keys.add(f.key)
    if (choices(f.type) && (!f.options.length || new Set(f.options).size !== f.options.length))
      return 'Add unique choices for ' + f.label
    if (f.key === 'email' && f.type !== 'email') return 'The email key must use an Email field.'
  }
  if (d.fields.filter((f) => f.type === 'file').length > 1)
    return 'One upload field per form is supported.'
}
export function preset(type: string): Design {
  const f = (
    key: string,
    label: string,
    type: Kind = 'text',
    required = false,
    half = true,
    options: string[] = [],
  ): Field => ({ key, label, type, required, half, options, hint: '' })
  const basics = [f('name', 'Full name', 'text', true), f('email', 'Email address', 'email', true)]
  const quote = [
    f('phone', 'Phone number', 'tel'),
    f('company', 'Company'),
    f('service', 'Service', 'select', true, false, [
      'Website development',
      'AI integration',
      'Consultation',
      'Other',
    ]),
    f('budget', 'Budget'),
    f('timeline', 'Timeline'),
  ]
  const chat = type === 'Website chat'
  return {
    title:
      type === 'Contact'
        ? 'Get in touch'
        : type === 'Blank'
          ? 'New form'
          : chat
            ? 'Website chat enquiry'
            : 'Request a quote',
    origin: '',
    description: '',
    submit: 'Send enquiry',
    success: 'Thank you. We’ve received your enquiry.',
    access: chat ? 'chat' : 'web',
    delivery: 'both',
    fields:
      type === 'Blank'
        ? []
        : [
            ...basics,
            ...(type === 'Contact' ? [] : quote),
            ...(chat ? [f('conversation', 'Conversation link', 'url', false, false)] : []),
            f('details', 'How can we help?', 'textarea', true, false),
          ],
    background: '#ffffff',
    ink: '#192942',
    accent: '#155cc8',
    buttonInk: '#ffffff',
    surface: '#f4f7fb',
    radius: 12,
    font: 'system-ui',
    gap: 18,
    css: '',
  }
}
