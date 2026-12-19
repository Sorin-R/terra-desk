import { z } from 'zod'
import { design, problem, type Design } from './model.ts'

// A connection uses the existing installation's identity. Never import a
// business, mailbox, key, or destination URL from an uploaded project.
export function portable(id: string, form: Design) {
  return {
    format: 'terra-forms-v1',
    formId: id,
    backend: 'php',
    host: '',
    selector: '#contact-form',
    names: {},
    form,
  }
}

const project = z.object({
  format: z.literal('terra-forms-v1'),
  form: z
    .object({
      delivery: z.enum(['both', 'desk']),
      access: z.enum(['chat', 'agent', 'web']),
      quote: z.object({ forward: z.boolean().optional() }).optional(),
      fields: z
        .array(z.object({ when: z.object({}).optional() }).passthrough())
        .min(1)
        .max(60),
    })
    .passthrough(),
})

export function receiverDesign(value: unknown): Design | null {
  const result = project.safeParse(value)
  if (!result.success) return null
  const { fields, quote, ...source } = result.data.form
  // The standalone server handles logic, checkout and mail. Hidden inputs
  // may be absent, and the server may append a calculated estimate.
  const inputs: unknown[] = fields.map((field) => ({
    ...field,
    required: field.when ? false : field.required,
  }))
  if (quote?.forward)
    inputs.push({
      key: 'estimated_total',
      label: 'Estimated total',
      type: 'text',
      required: false,
      hint: '',
      half: false,
      options: [],
    })
  const parsed = design
    .strip()
    .extend({
      fields: design.shape.fields.element.strip().array().min(1).max(60),
    })
    .safeParse({
      ...source,
      fields: inputs,
      access: source.access === 'chat' ? 'chat' : 'agent',
      origin: '',
      delivery: 'desk',
    })
  if (!parsed.success || problem(parsed.data)) return null
  return parsed.data
}
