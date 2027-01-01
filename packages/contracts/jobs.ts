import { z } from 'zod'
import { label, member, type Member } from './visits.ts'
export const template = [
  'Confirm access and scope',
  'Carry out agreed work',
  'Check result with customer',
]
export const jobInput = z.strictObject({
  title: label,
  member,
  appointment: z.uuid().nullable().optional(),
  site: z.uuid().nullable(),
  asset: z.string().trim().max(120),
  due: z.iso.date(),
  access: z.string().trim().max(1000),
  tasks: z.array(label).min(1).max(16),
})
export type Input = z.infer<typeof jobInput>
export const siteInput = z.strictObject({
  name: label,
  address: z.string().trim().min(1).max(400),
  assets: z.array(label).max(40),
})
export type Site = z.infer<typeof siteInput> & {
  id: string
  version: number
  history: { asset: string; note: string; at: number; job: string }[]
}
export type Evidence = {
  id: string
  name: string
  type: 'image/png' | 'text/plain'
  expires: number
  proof: boolean
}
export type Job = Input & {
  id: string
  version: number
  origin: string | null
  done: boolean[]
  closed: number | null
  files: Evidence[]
  transcripts?: string[]
  notes: string
  report: VisitReport | null
  reviewed: boolean
  approved: boolean
}
export type Jobs = {
  templates?: import('./automation.ts').Industry[]
  owner: boolean
  appointments: { id: string; member: string; label: string }[]
  scopes: Record<string, string>
  members: Member[]
  sites: Site[]
  jobs: Job[]
  accepted: { id: string; title: string }[]
}
const ref = { id: z.uuid(), version: z.int().positive() }
export const jobCommand = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('site'), input: siteInput }),
  z.strictObject({ op: z.literal('equipment'), ...ref, asset: label }),
  z.strictObject({
    op: z.literal('save'),
    previous: z.strictObject(ref).nullable(),
    input: jobInput,
  }),
  z.strictObject({ op: z.literal('convert'), id: z.uuid() }),
  z.strictObject({
    op: z.literal('task'),
    ...ref,
    index: z.int().nonnegative(),
    done: z.boolean(),
  }),
  z.strictObject({
    op: z.literal('maintenance'),
    ...ref,
    note: z.string().trim().min(1).max(1200),
  }),
  z.strictObject({
    op: z.literal('attach'),
    ...ref,
    name: label,
    type: z.enum(['image/png', 'text/plain']),
    bytes: z.base64().max(1400000),
    days: z.int().min(1).max(365),
    proof: z.boolean(),
  }),
  z.strictObject({ op: z.literal('file'), id: z.uuid(), file: z.uuid() }),
  z.strictObject({ op: z.literal('remove'), ...ref, file: z.uuid() }),
  z.strictObject({
    op: z.literal('dictate'),
    language: z.enum(['en', 'fr', 'ro']).optional(),
    ...ref,
    bytes: z.base64().max(2700000),
    type: z.literal('wav'),
  }),
  z.strictObject({
    op: z.literal('draft'),
    originals: z.array(z.string().trim().min(1).max(1500)).max(12).optional(),
    ...ref,
    text: z.string().trim().min(1).max(4000),
    ai: z.boolean(),
  }),

  z.strictObject({ op: z.literal('erase'), ...ref }),
  z.strictObject({ op: z.literal('review'), ...ref }),
  z.strictObject({ op: z.literal('approve'), ...ref, confirmed: z.literal(true) }),
  z.strictObject({ op: z.literal('close'), ...ref }),
])
export function missing(j: Job, now = Date.now()) {
  return [
    ...(!j.site ? ['Choose a site'] : []),
    ...j.tasks.filter((_, i) => !j.done[i]),
    ...(!j.files.some((f) => f.proof && f.expires > now)
      ? ['Add unexpired completion evidence']
      : []),
    ...(!j.reviewed ? ['Review the visit report'] : []),
  ]
}
export const kinds = ['Work', 'Action', 'Material'] as const
export const classification = z.strictObject({
  items: z.array(z.strictObject({ source: z.int(), kind: z.enum(kinds) })),
})
export type VisitReport = {
  notes: string[]
  items: { source: number; kind: (typeof kinds)[number]; quantity: string; price: string }[]
  missing: string[]
}
export function sentences(text: string) {
  const lines = text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!lines.length || lines.length > 60) throw Error('Use 1 to 60 notes.')
  return lines
}
// Only the grouping may be suggested by a model. Wording and values must be in the original note.
export function extract(text: string, choice?: z.infer<typeof classification>): VisitReport {
  const notes = sentences(text)
  const selected =
    choice?.items ??
    notes.map((v, i) => ({
      source: i + 1,
      kind: /^(?:action|follow up|next|return|arrange|call|order|send|book)\b/i.test(v)
        ? ('Action' as const)
        : /\b(materials?|parts?|used|supplies|fittings)\b/i.test(v)
          ? ('Material' as const)
          : ('Work' as const),
    }))
  if (
    selected.length !== notes.length ||
    new Set(selected.map((a) => a.source)).size !== notes.length
  )
    throw Error('Check the note references.')
  const gaps: string[] = []
  const items = selected.map(({ source, kind }) => {
    const v = notes[source - 1]
    if (!v) throw Error('Unknown note.')
    let quantity = '',
      price = ''
    if (kind === 'Material') {
      quantity = v.match(/\b(?:qty|quantity|used)\s*[:=]?\s*(\d+(?:\.\d+)?)\b/i)?.[1] ?? ''
      price =
        v.match(/(?:£|\bGBP\s*)(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?!\d|[.,]\d)/i)?.[0] ?? ''
      if (!quantity || !price)
        gaps.push(
          'Note ' +
            source +
            ' · ' +
            [!quantity ? 'quantity' : '', !price ? 'price' : ''].filter(Boolean).join(' and '),
        )
    }
    return { source, kind, quantity, price }
  })
  if (!items.some((i) => i.kind === 'Work')) gaps.push('Work completed')
  if (!items.some((i) => i.kind === 'Action')) gaps.push('Confirm next steps')
  return { notes, items, missing: gaps }
}
export function summary(j: Job) {
  const actions = j.report?.items.filter((i) => i.kind === 'Action').length
  const n = j.tasks.length,
    d = j.done.filter(Boolean).length
  return (
    (j.closed ? 'Job closed. ' : '') +
    d +
    ' of ' +
    n +
    ' tasks complete. ' +
    (j.report
      ? actions +
        (actions === 1 ? ' follow-up action. ' : ' follow-up actions. ') +
        j.report.missing.length +
        (j.report.missing.length === 1 ? ' detail to check.' : ' details to check.')
      : 'No report yet.')
  )
}
export function reportText(report: VisitReport) {
  return report.items.map((i) => i.kind + ' · ' + report.notes[i.source - 1]).join('\n')
}
