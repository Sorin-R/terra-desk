import { z } from 'zod'
export const socialPath = '/v1/agent/social'
export const networks = ['Facebook', 'Instagram', 'YouTube'] as const
export type Network = (typeof networks)[number]
export const routes = ['Qualified', 'Follow-up', 'Resource', 'Review', 'Support', 'Other'] as const
export type Route = (typeof routes)[number]
const label = z.string().trim().min(1).max(100)
const remote = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/)
export const source = z.strictObject({
  network: z.enum(networks),
  account: remote,
  post: remote,
  label,
  publicReply: z.boolean(),
  privateReply: z.boolean(),
})
export type Source = z.infer<typeof source>
export type Connection = Source & {
  id: string
  checked: string | null
  issue: string
  active: boolean
  caption: string
  url: string
}
export const rule = z
  .strictObject({
    phrase: label,
    service: label,
    intent: z.enum(['Sales', 'Resource', 'Review']),
    network: z.enum(networks),
    account: z.union([remote, z.literal('')]),
    post: z.union([remote, z.literal('')]),
    enabled: z.boolean(),
  })
  .refine((r) => !r.post || r.account !== '')
export type Rule = z.infer<typeof rule>
export const settings = z.strictObject({
  rules: z.array(rule).max(60),
  threshold: z.int().min(50).max(100),
  ai: z.boolean(),
  alerts: z.boolean(),
})
export type Policy = z.infer<typeof settings>
export const initialPolicy: Policy = { rules: [], threshold: 85, ai: false, alerts: false }
export type Incoming = {
  remote: string
  parent: string
  author: string
  identity: string
  body: string
  at: string
}
export type Context = Pick<Source, 'network' | 'account' | 'post'> & {
  caption: string
  parentText: string
  body: string
}
export type Finding = {
  route: Route
  confidence: number | null
  reason: string
  evidence: string
  service: string
  suggestion: string
  match: string
  origin: 'Owner' | 'AI' | 'Review' | 'Simulation'
}
export type Comment = Incoming & {
  id: string
  source: string
  caption: string
  parentText: string
  revision: number
  finding: Finding
  purchase: string | null
  actions: Delivery[]
  history: { mode: Delivery; state: string; text: string }[]
}
export type Direct = {
  id: string
  network: Network | 'WhatsApp'
  account: string
  identity: string
  author: string
  body: string
  at: string
  purchase: string | null
}
export type Board = {
  connections: Connection[]
  policy: Policy
  revision: number
  comments: Comment[]
  direct: Direct[]
  deals: { id: string; title: string }[]
  paired: boolean
  alertIssue: boolean
}
const delivery = z.enum(['Public reply', 'Private message'])
export type Delivery = z.infer<typeof delivery>
export type Preview = {
  mode: Delivery
  account: string
  destination: string
  text: string
  confirmation: string
}
const item = { id: z.uuid(), revision: z.int().positive() }
export const socialCommand = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('settings'), revision: z.int().nonnegative(), policy: settings }),
  z.strictObject({
    op: z.literal('connect'),
    source,
    token: z.string().trim().min(10).max(4096).regex(/^\S+$/),
  }),
  z.strictObject({ op: z.enum(['disconnect', 'sync']), id: z.uuid() }),
  z.strictObject({ op: z.literal('review'), ...item, route: z.enum(routes), reason: label }),
  z.strictObject({ op: z.literal('retry'), ...item }),
  z.strictObject({
    op: z.literal('link'),
    ...item,
    purchase: z.uuid(),
    sameIntent: z.literal(true),
  }),
  z.strictObject({
    op: z.literal('follow'),
    ...item,
    message: z.uuid(),
    sameIntent: z.literal(true),
  }),
  z.strictObject({
    op: z.enum(['preview', 'approve']),
    ...item,
    mode: delivery,
    text: z.string().trim().min(1).max(900),
    confirmation: z.string().max(150).optional(),
  }),
])
export type Action = z.infer<typeof socialCommand>
export const judgement = z.object({
  route: z.enum(routes),
  confidence: z.number(),
  reason: z.string(),
  evidence: z.string(),
  service: z.string(),
  suggestion: z.string(),
  explicitPurchase: z.boolean(),
  conflict: z.boolean(),
})
export type Judgement = z.infer<typeof judgement>
function words(text: string) {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.join(' ') ?? ''
  )
}
export function campaign(input: Context, rules: Rule[]) {
  const text = ' ' + words(input.body) + ' '
  const matches = rules.filter(
    (r) =>
      r.enabled &&
      r.network === input.network &&
      (!r.account || r.account === input.account) &&
      (!r.post || r.post === input.post) &&
      words(r.phrase) &&
      text.includes(' ' + words(r.phrase) + ' '),
  )
  const level = (r: Rule) => (r.post ? 3 : r.account ? 2 : 1)
  const best = Math.max(...matches.map(level))
  return matches.filter((r) => level(r) === best)
}
export function decide(c: Context, p: Policy, ai?: Judgement, simulate = false): Finding {
  const hits = campaign(c, p.rules),
    r = hits[0],
    body = words(c.body)
  const match = hits
    .map(
      (h) =>
        h.phrase +
        ' · ' +
        h.intent +
        ' · ' +
        (h.post ? 'post' : h.account ? 'account' : 'business'),
    )
    .join(', ')
  const make = (route: Route, reason: string, suggestion = ''): Finding => ({
    route,
    reason,
    match,
    service: r?.service || ai?.service.slice(0, 100) || '',
    confidence: ai?.confidence ?? null,
    origin: simulate ? 'Simulation' : ai ? 'AI' : 'Review',
    evidence:
      ai?.evidence && c.body.includes(ai.evidence)
        ? ai.evidence.slice(0, 240)
        : c.body.slice(0, 160),
    suggestion,
  })
  if (!ai && !simulate)
    return make('Review', 'AI disabled, unavailable or blocked. Review this comment manually.')
  if (
    /\b(?:don t|dont|do not|no longer|not interested|never|not looking|no thanks|no need|not need|not buying)\b/.test(
      body,
    )
  )
    return make('Other', 'Negative intent suppressed the trigger.')
  if (
    /\b(stopped working|broken|refund|complaint|not working)\b/.test(body) ||
    ai?.route === 'Support'
  )
    return make('Support', 'Existing problem or support request.')
  if (
    new Set(hits.map((h) => JSON.stringify([h.intent, h.service]))).size > 1 ||
    r?.intent === 'Review' ||
    ai?.conflict
  )
    return make('Review', 'Conflicting evidence or a review rule.')
  if (/^(please )?((dm|message|inbox|contact) me)( please)?$/.test(body))
    return make(
      'Follow-up',
      'Contact request without buying details.',
      'What service do you need and when?',
    )
  if (!body || /^(yes|ok|interested|please|more info)$/.test(body))
    return make('Review', 'Insufficient context for a purchase.')
  if (
    ai &&
    (!ai.evidence.trim() ||
      !c.body.includes(ai.evidence) ||
      ai.confidence < p.threshold ||
      ai.confidence > 100 ||
      !ai.reason.trim())
  )
    return make('Review', 'Check the evidence or confidence before qualifying.')
  if (ai?.route === 'Other' || ai?.route === 'Review')
    return make(ai.route, ai.reason.slice(0, 300))
  const salesPost = /\b(quote|order|book|buy|price|estimate|hire|visit|pricing)\b/.test(
    words(c.caption + ' ' + c.parentText),
  )
  const free = /\b(giveaway|free download|free checklist|free guide|competition|raffle)\b/.test(
    words(c.caption),
  )
  const explicit =
    /\b(quote|price|cost|how much|buy|hire|can you|book|purchase|estimate|order|availability)\b/.test(
      body,
    )
  if (r?.intent === 'Sales' && free)
    return make('Review', 'Sales trigger conflicts with the post offer.')
  if ((r?.intent === 'Resource' || free) && !(explicit && ai?.explicitPurchase))
    return make(
      'Resource',
      'Request for a resource. No separate purchase confirmed.',
      'Which resource would you like?',
    )
  if (simulate)
    return r?.intent === 'Sales' && salesPost
      ? make(
          'Qualified',
          'Sales post matches. AI confirmation is still required.',
          'What would you like us to quote for?',
        )
      : make('Review', 'No clear campaign decision. AI or owner review required.')
  if (!ai) return make('Review', 'Manual review required.')
  if (
    ai.route === 'Qualified' &&
    (!(r?.service || ai.service.trim()) ||
      (!ai.explicitPurchase && !(r?.intent === 'Sales' && salesPost)) ||
      (!explicit && !r && !c.caption && !c.parentText))
  )
    return make('Review', 'A service or buying context is missing.')
  return make(ai.route, ai.reason.slice(0, 300), ai.suggestion.slice(0, 500))
}
export function permitted(s: Connection, m: Incoming, now: number): Delivery[] {
  if (!s.active || s.issue || !s.checked || m.identity === s.account) return []
  const options: Delivery[] = []
  if (s.publicReply) options.push('Public reply')
  const age = now - Date.parse(m.at)
  if (s.privateReply && s.network !== 'YouTube' && m.identity && age >= 0 && age < 7 * 86400000)
    options.push('Private message')
  return options
}
export function verified(s: Source, m: Incoming, d: Direct) {
  return (
    !!m.identity &&
    d.network === s.network &&
    d.account === s.account &&
    d.identity === m.identity &&
    Date.parse(d.at) >= Date.parse(m.at)
  )
}
