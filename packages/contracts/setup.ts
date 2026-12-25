import { z } from 'zod'

export const setupSteps = [
  'Business',
  'Channels',
  'Website form',
  'Sales',
  'Recovery',
  'Test enquiry',
]
export const logoSize = 96
// Only a fixed square of RGBA pixels crosses the API. Never store the original file, SVG or a URL.
const logo = z.union([
  z.literal(''),
  z
    .string()
    .length(((logoSize * logoSize * 4) / 3) * 4)
    .regex(/^[A-Za-z0-9+/]+$/),
])
export const contactCard = z.strictObject({
  email: z.union([z.literal(''), z.email().max(254)]),
  phone: z
    .string()
    .max(40)
    .regex(/^(?:[+()\d .-]{3,40})?$/)
    .refine((s) => !s || /\d{3}/.test(s.replace(/\D/g, ''))),
  logo,
})
export type Card = z.infer<typeof contactCard>
export const emptyCard: Card = { email: '', phone: '', logo: '' }
const key = z.enum(['channels', 'forms', 'skipForms', 'sales', 'backup', 'delivery'])
export type Check = z.infer<typeof key>
export const setupProgress = z.strictObject({
  card: contactCard,
  step: z
    .int()
    .min(0)
    .max(setupSteps.length - 1),
  checked: z
    .array(key)
    .max(6)
    .refine(
      (a) => new Set(a).size === a.length && !(a.includes('skipForms') && a.includes('forms')),
    ),
  finished: z.boolean(),
})
export const setupInput = setupProgress.extend({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\p{Cc}]+$/u),
  days: z.int().min(0).max(90),
  revision: z.int().nonnegative(),
  settingsRevision: z.int().nonnegative(),
})
export type SetupInput = z.infer<typeof setupInput>
export type Readiness = { channels: number; mailbox: boolean; form: boolean }
export type Setup = SetupInput & { readiness: Readiness }
export function missingSteps(checked: Check[], ready: Readiness) {
  return [
    !(ready.channels > 0 && checked.includes('channels')),
    !(checked.includes('skipForms') || (ready.form && checked.includes('forms'))),
    !checked.includes('sales'),
    !checked.includes('backup'),
    !checked.includes('delivery'),
  ].flatMap((missing, i) => (missing ? [i + 1] : []))
}
