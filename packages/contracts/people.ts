import { z } from 'zod'
export const roles = ['manager', 'sales', 'service', 'finance'] as const
export type Role = 'owner' | (typeof roles)[number]
export const rights = (role: Role) => ({
  admin: role === 'owner',
  edit: ['owner', 'manager', 'sales'].includes(role),
  merge: role === 'owner' || role === 'manager',
  messages: role !== 'finance',
  quotes: role !== 'service' && role !== 'finance',
  invoices: role === 'owner' || role === 'finance',
})
export const tools = ['classify', 'sample', 'draft', 'telegram', 'transcribe'] as const
export type Tool = (typeof tools)[number]
export const title = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\p{Cc}]+$/u)
export const mail = z
  .email()
  .max(254)
  .transform((x) => x.toLowerCase())
export const person = z.strictObject({
  name: title,
  email: z.union([mail, z.literal('')]),
  company: z.union([title, z.literal('')]),
})
export type Contact = z.infer<typeof person> & { id: string; joined: string | null }
export const change = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('create'), profile: person }),
  z.strictObject({
    op: z.literal('link'),
    person: z.uuid(),
    source: z.enum(['message', 'client']),
    reference: z.uuid(),
  }),
  z.strictObject({
    op: z.literal('unlink'),
    person: z.uuid(),
    source: z.enum(['message', 'client']),
    reference: z.uuid(),
  }),
  z.strictObject({
    op: z.literal('merge'),
    person: z.uuid(),
    target: z.uuid(),
    confirmed: z.literal(true),
  }),
  z.strictObject({ op: z.literal('undo'), person: z.uuid(), target: z.uuid() }),
  z.strictObject({ op: z.literal('invite'), email: mail, name: title, role: z.enum(roles) }),
  z.strictObject({ op: z.literal('access'), id: z.uuid(), role: z.enum(roles).nullable() }),
  z.strictObject({
    op: z.literal('policy'),
    agent: title,
    tools: z.array(z.enum(tools)).max(tools.length),
    cap: z.int().min(0).max(1000000),
    confirmed: z.literal(true),
  }),
])
export const root = '/v1/agent/people'
export type Membership = { id: string; name: string; role: Role }
export type Staff = { name: string; member: string; businesses: Membership[] }
export type Activity = {
  source: 'message' | 'client'
  reference: string
  at: string
  title: string
  info: string
}
export type PeopleView = {
  teamEnabled: boolean
  role: Role
  people: Contact[]
  events: Activity[]
  links: { person: string; source: Activity['source']; reference: string }[]
  team: { id: string; name: string; email: string; role: Role; state: string }[]
  policy: { agent: string; tools: Tool[]; cap: number } | null
  usage: {
    agent: string
    tool: Tool
    source: string
    state: string
    recorded: string
    micro_usd: string
  }[]
  spent: number
  history: { actor: string; event: string; subject: string; recorded: string }[]
}
export function timeline(view: PeopleView, id: string) {
  const members = new Set(
    view.people.filter((p) => p.id === id || p.joined === id).map((p) => p.id),
  )
  const refs = new Set(
    view.links.filter((l) => members.has(l.person)).map((l) => l.source + l.reference),
  )
  return view.events.filter((e) => refs.has(e.source + e.reference))
}
export function similar(a: Contact, b: Contact) {
  return (
    a.id !== b.id &&
    !a.joined &&
    !b.joined &&
    Boolean(
      (a.email && a.email.toLowerCase() === b.email.toLowerCase()) ||
      (a.name.toLowerCase() === b.name.toLowerCase() &&
        a.company.toLowerCase() === b.company.toLowerCase()),
    )
  )
}
