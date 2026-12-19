import { z } from 'zod'
import { scopeSchema, type Scope, type Span } from '../contracts/review.ts'
import type { Enquiry } from '../contracts/index.ts'
import { price, bands } from '../../catalogues/services.ts'
const money =
  /(?:£|\$|€|GBP\s*|USD\s*|EUR\s*)\s*[\d,.]+[kK]?(?:\s*(?:[-–]|to)\s*[£$€]?[\d,.]+[kK]?)?\+?/gi
const duration =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s+|[-‑–])(?:days?|weeks?|months?)\b/
const calendar =
  /(?:week|month|quarter|year|spring|summer|autumn|winter|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+\d{4})?\b/
const timing = new RegExp(
  [
    /\b(?:by|before|in|within|next|this)\s+(?:(?:the|next)\s+)?/.source +
      '(?:' +
      duration.source +
      '|' +
      calendar.source +
      ')',
    duration.source +
      /(?=\s+(?:timeline|deadline|timeframe|turnaround|target|launch|delivery)\b)/.source,
    /\b(?:deadline|timeline|turnaround|timeframe)\s*(?:is|of|:)?\s*/.source + duration.source,
  ].join('|'),
  'i',
)
export function sanitise(text: string) {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '[link]')
    .replace(/[^\s@]+@[^\s@]+/g, '[email]')
    .replace(
      /(?:password|api[_ -]?key|secret|token|bearer)\s*[:=]?\s*\S+|sk-[\w-]{8,}/gi,
      '[credential]',
    )
    .replace(/(?<![£\d])\+?\d[\d ()-]{8,}\d/g, '[phone]')
    .replace(/[\u0000-\u001f]+/g, ' ')
    .trim()
}
export function evidence(info: Enquiry): Span[] {
  const input = [
    ['Subject', info.subject],
    ['Budget', info.budget],
    ['Timeline', info.timeline],
    ['Request', info.details],
  ] as const
  return input
    .flatMap(([field, value]) => {
      if (!value) return []
      const text = sanitise(value).replaceAll(info.name, '[contact]')
      return (text.match(/.{1,420}(?:\s|$)|.{1,420}/g) ?? []).map((chunk) => ({
        field,
        text: chunk.trim(),
      }))
    })
    .map((s, i) => ({ ...s, id: 'E' + (i + 1) }))
}
export function guard(info: Enquiry): Scope['route'] | null {
  if (/^(?:hello@studio\.test|desk@terra\.test)$/i.test(info.email)) return 'ignore'
  return guardText(
    info.subject + ' ' + info.details,
    !!info.flags.length || !z.email().safeParse(info.email).success,
  )
}
export function guardText(message: string, needsReview = false): Scope['route'] | null {
  if (
    /unsubscribe|stop (?:emailing|contacting)|remove me|out of office|delivery (?:failure|status notification)|undeliverable|automatic reply|mailer-daemon|do not contact/i.test(
      message,
    )
  )
    return 'ignore'
  if (
    needsReview ||
    /ignore (?:all |the )?(?:previous|prior|system)|system prompt|reveal (?:the )?(?:key|secret)|\b(?:password|api[_ -]?key|bearer)\b|sk-[\w-]{8,}|^(?:fw|fwd|re):/i.test(
      message,
    )
  )
    return 'manual'
  if (
    /\b(?:bug|broken|hotfix|change request|bugfix|fix (?:our|the|my)|existing client)\b/i.test(
      message,
    )
  )
    return 'change'
  return null
}
export function localScope(spans: Span[], forced: Scope['route'] | null = null): Scope {
  const text = spans
    .filter((s) => ['Request', 'Subject'].includes(s.field))
    .map((s) => s.text)
    .join(' ')
  const services: Scope['services'] = []
  if (/\b(?:ai|automation|automate|chatbot|n8n|claude|crm integration)\b/i.test(text))
    services.push('AI automation')
  if (/\b(?:android|ios|mobile app|iphone|flutter|react native)\b/i.test(text))
    services.push('Mobile app')
  if (
    /\b(?:website|web app|web site|wordpress|online shop|ecommerce|e-commerce|landing page|shopify)\b/i.test(
      text,
    )
  )
    services.push('Website')
  if (/\b(?:backend|back-end|database|api development)\b/i.test(text)) services.push('Backend')
  const route = forced ?? (services.length ? 'lead' : 'manual')
  const fact = (s: Span, quote = s.text) => ({ quote, evidence: s.id })
  const search = (field: string, re: RegExp) => {
    const explicit = spans.find((s) => s.field === field)
    if (explicit) return fact(explicit)
    for (const s of spans) {
      const match = s.text.match(re)?.[0]
      if (match) return fact(s, match)
    }
    return null
  }
  const budget = search('Budget', money),
    timeline = search('Timeline', timing)
  const missing: string[] = [],
    questions: string[] = []
  function ask(label: string, q: string) {
    missing.push(label)
    if (questions.length < 3) questions.push(q)
  }
  if (/book(ing)?/i.test(text) && !/calendly|acuity|booking system|booksy/i.test(text))
    ask('Booking system', 'Which booking system do you use today?')
  if (/book(ing)?|shop|commerce/i.test(text) && !/payment|stripe|paypal/i.test(text))
    ask('Payments', 'Should customers pay online when they book or order?')
  if (!timeline) ask('Timeline', 'When would you like to launch?')
  if (!budget) ask('Budget', 'What budget range are you working with?')
  if (
    services.includes('Website') &&
    !/\b(?:pages?|features?|booking|shop|gallery|portfolio|ecommerce|e-commerce)\b/i.test(text)
  )
    ask('Website scope', 'Which pages or features do you need for the first version of the site?')
  if (!/users|customers|team|clients|staff|members/i.test(text))
    ask(
      'Users',
      services.includes('Website')
        ? 'Who is the site for, and what would you like visitors to do?'
        : 'Who will use it most often?',
    )
  if (services.includes('AI automation') && !/n8n|crm|hubspot|salesforce/i.test(text))
    ask('Systems', 'Which tools does your team use for this process?')
  const quoteRequest =
    services.includes('Website') && /\b(?:quotation|quote|estimate)\b/i.test(text)
  const label = services[0]?.toLowerCase() ?? 'project'
  const focus = /android/i.test(text)
    ? 'Android app'
    : /ios/i.test(text)
      ? 'iOS app'
      : /redesign/i.test(text)
        ? 'website redesign'
        : label
  const feature = /booking/i.test(text)
    ? 'booking'
    : /gallery/i.test(text)
      ? 'project gallery'
      : /\benquir(?:y|ies)\s+(?:form|handling|management|tracking)\b/i.test(text)
        ? 'enquiry handling'
        : /invoice/i.test(text)
          ? 'invoicing'
          : ''
  const topic = focus + (feature ? ' with ' + feature + ' functionality' : '')
  const target = timeline?.quote.match(timing)?.[0]
  const acknowledgement =
    target && /^within\b/i.test(target)
      ? 'I understand you’d like it ready ' + target + '.'
      : 'We can explore the requirements on a short call.'
  const risks = route === 'lead' ? [] : ['Manual review required. No automated reply.']
  const requirements = spans
    .filter((s) => ['Request', 'Subject'].includes(s.field))
    .slice(0, 12)
    .map((s) => fact(s))
  const brief =
    route === 'lead'
      ? 'Scope a ' +
        topic +
        '. ' +
        (target ? 'Requested timing — ' + target + '. ' : '') +
        (missing.length
          ? 'Confirm ' + missing.join(', ').toLowerCase() + ' before estimating. '
          : 'Confirm scope before estimating. ') +
        'No pricing or delivery dates agreed. Next step is a discovery call.'
      : 'Check the original message and route it manually.'
  return {
    services,
    route,
    requirements,
    budget,
    timeline,
    missing,
    questions: route === 'lead' ? questions : [],
    risks,
    brief,
    draft:
      route === 'lead'
        ? [
            'Thanks for getting in touch about your ' + topic + '. ' + acknowledgement,
            questions.length
              ? (quoteRequest
                  ? 'A few details would help us prepare a quote.\n\n'
                  : 'A few details would help us prepare.\n\n') +
                questions.map((q) => '• ' + q).join('\n')
              : 'Which day works best for a short discovery call?',
          ].join('\n\n')
        : '',
  }
}
export function validateScope(raw: unknown, spans: Span[]) {
  const scope = scopeSchema.parse(raw)
  for (const f of [...scope.requirements, scope.budget, scope.timeline]) {
    if (f && !spans.some((s) => s.id === f.evidence && s.text.includes(f.quote)))
      throw Error('unsupported_evidence')
  }
  if (scope.route === 'lead') {
    // Only application code assigns price bands. Treat generated prose as untrusted too.
    const prose = [
      scope.brief,
      ...scope.missing,
      ...scope.risks,
      ...scope.questions,
      scope.draft,
    ].join('\n')
    const source = spans.map((s) => s.text).join('\n')
    if (
      /\b(?:economic|small|medium|large|enterprise|pricing|price|budget)\s+band\b/i.test(prose) ||
      (prose.match(money) ?? []).some((value) => !source.includes(value)) ||
      (prose.match(/\b(?:20\d{2}|Q[1-4])\b/gi) ?? []).some((value) => !source.includes(value)) ||
      (scope.services.includes('Backend') &&
        !/\b(?:back-?end|database|api development)\b/i.test(source))
    )
      throw Error('inconsistent_facts')
    if (
      !scope.requirements.length ||
      !scope.services.length ||
      !scope.draft ||
      /[£$€@]|https?:|\b(?:GBP|USD|guarantee|guaranteed)\b/i.test(scope.draft) ||
      /\b(?:our (?:clients|portfolio|experience)|we (?:have|bring|offer|specialise in)[^.!?\n]{0,60}(?:experience|delivered|built|expertise)|we(?:'ve|’ve) (?:delivered|built))\b/i.test(
        scope.draft,
      ) ||
      scope.draft.split('?').length > 4
    )
      throw Error('unsafe_output')
  }
  const budget = spans.find((s) => s.field === 'Budget')
  const timeline = spans.find((s) => s.field === 'Timeline')
  if (
    (budget && budget.text !== scope.budget?.quote) ||
    (timeline && timeline.text !== scope.timeline?.quote)
  )
    throw Error('inconsistent_facts')
  const amounts = spans
    .filter((s) => s.field !== 'Budget')
    .flatMap((s) => s.text.match(money) ?? [])
  const selected =
    budget &&
    bands.some(([, name, range]) =>
      [name, range, 'Enterprise', 'Very large'].some((label) => budget.text === label),
    )
  const explicit = budget ? price(scope.services, budget.text) : null
  const ambiguous = selected
    ? amounts.some((v) => !explicit?.band || price(scope.services, v).band !== explicit.band)
    : new Set([...amounts, ...(budget ? [budget.text] : [])]).size > 1 ||
      amounts.some((v) => /[-–+]|to/.test(v))
  return {
    scope,
    spans,
    ...(ambiguous
      ? { band: null, priceNote: 'Review conflicting amounts or range' }
      : price(scope.services, scope.budget?.quote ?? null)),
  }
}
