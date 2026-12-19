import { z } from 'zod'
import type { Enquiry } from '../contracts/index.ts'
import type { Result } from '../contracts/agent.ts'
import { mailbox, type ShadowContent } from '../contracts/shadow.ts'
import { guard, sanitise, localScope, evidence } from './qualification.ts'

const services: Record<string, string> = {
  'web-development': 'website',
  'ai-chatbots': 'AI chatbot',
  'app-development': 'app',
  'backend-systems': 'backend system',
  'ai-integration': 'AI integration',
  consultation: 'consultation',
  other: 'project',
}
const budgets: Record<string, string> = {
  'under-5k': 'Under £5,000',
  '5k-15k': '£5,000 – £15,000',
  '15k-30k': '£15,000 – £30,000',
  '30k-50k': '£30,000 – £50,000',
  'over-50k': 'Over £50,000',
  '15k-40k': '£15,000 – £40,000',
  '40k-100k': '£40,000 – £100,000',
  'over-100k': 'Over £100,000',
}
const timelines: Record<string, string> = {
  asap: 'As soon as possible',
  '1-month': 'Within 1 month',
  '2-3-months': '2–3 months',
  '3-6-months': '3–6 months',
  '6-months-plus': '6+ months',
  flexible: 'Flexible',
}
const display = (labels: Record<string, string>, value: string) =>
  Object.hasOwn(labels, value) ? labels[value]! : sanitise(value)
export function customerAddress(email: string) {
  return (
    z.email().max(254).safeParse(email).success &&
    email.toLowerCase() !== mailbox &&
    !/^(?:no[._-]?reply|do[._-]?not[._-]?reply|wordpress|mailer-daemon|notifications?|forms?)(?:\+[^@]+)?@/i.test(
      email,
    )
  )
}

// This is a routing label for the primary Example Studio mailbox, never proof of identity.
export function websiteChat(subject: string, account: string) {
  return account === 'email' && /^\[chat\]/i.test(subject.trimStart())
}

export function chatLead(result?: Result): Result {
  if (result?.category === 'lead') return result
  const points = { 'Buyer intent': 30, 'Product fit': result?.product ? 30 : 0 }
  return {
    category: 'lead',
    confidence: 'high',
    evidence: '[Chat]',
    reason: 'The website chat forwards quote requests with [Chat] at the start of the subject.',
    next: 'Review the request and check the customer address before replying.',
    product: result?.product ?? '',
    productName: result?.productName ?? '',
    requirements: result?.requirements ?? '',
    budget: result?.budget ?? '',
    timeline: result?.timeline ?? '',
    meeting: result?.meeting ?? '',
    advice: '',
    points,
    score: points['Buyer intent'] + points['Product fit'],
    engine: 'Website chat rule',
    skills: ['[Chat] subject prefix'],
    tokens: result?.tokens ?? 0,
    cost: result ? result.cost : 0,
  }
}

// Only a complete website notification with one matching Reply-To and contact field can offer a preview.
// Both are customer-supplied. Neither verifies identity or authorises dispatch.
export function quoteMail(
  info: Enquiry & { replyTo?: string },
  source: Enquiry,
  chat = false,
): ShadowContent {
  const manual: ShadowContent = {
    quoteForm: true,
    source,
    route: 'manual',
    brief: 'Check the original in Hostinger. The form or customer address could not be confirmed.',
    draft: '',
  }
  const subject = chat ? info.subject.trimStart().replace(/^\[chat\]\s*/i, '') : info.subject
  const name = /^New quote request from (.{1,120})$/i.exec(subject)?.[1]?.trim()
  const lines = info.details.split(/\r?\n/).map((line) => line.trim())
  const fields = lines.flatMap((line, index) => {
    const match = /^\*?(Email|Phone|Company|Service|Budget|Timeline|Page):\*?\s*(.*)$/i.exec(line)
    return match ? [{ index, label: match[1]!.toLowerCase(), value: match[2]!.trim() }] : []
  })
  const page = fields[6]
  const pageURL = page && (page.value || (chat && lines[page.index + 1]))
  if (
    !name ||
    fields.map((f) => f.label).join(',') !== 'email,phone,company,service,budget,timeline,page' ||
    fields.some((f, i) => f.index !== fields[0]!.index + i) ||
    !pageURL ||
    (chat
      ? !/^https:\/\/(?:www\.)?studio\.test(?:\/\S*)?$/i.test(pageURL) ||
        !lines.includes('Sent by Pip from the website chat.')
      : !/^https:\/\/studio\.test\/get-a-quote\/?$/.test(pageURL))
  )
    return manual
  const email = fields[0]!.value
  if (
    !customerAddress(email) ||
    email.toLowerCase() !== info.replyTo?.toLowerCase() ||
    !info.email ||
    info.flags.some((f) => !['Check reply address', 'Automated sender'].includes(f))
  )
    return manual
  const company = sanitise(fields[2]!.value).slice(0, 160)
  const service = display(services, fields[3]!.value)
  const budget = display(budgets, fields[4]!.value)
  const timeline = display(timelines, fields[5]!.value)
  const customer = { name: sanitise(name), email, company, service, budget, timeline }
  const text = lines
    .slice(0, fields[0]!.index)
    .join('\n')
    .replace(/^[\s\S]*?\n\d{1,2} [A-Za-z]+ \d{4}, \d{1,2}:\d{2}\s*/, '')
    .trim()
  const request = { ...source, email, name, details: text, flags: [], timeline, budget }
  if (
    !text ||
    guard(request) ||
    /\b(?:do not reply|no reply|no response|please ignore|delivery test)\b/i.test(text)
  )
    return {
      ...manual,
      customer,
      brief: 'Check the customer’s instructions manually before responding.',
    }
  const scope = localScope(evidence(request), null)
  const topic = Object.hasOwn(services, fields[3]!.value) ? service : 'project'
  const first = name.split(/\s+/)[0] ?? ''
  const greeting = /^[\p{L}'’-]{1,36}$/u.test(first) ? 'Hello ' + first + ',' : 'Hello,'
  const questions = []
  if (!timeline && !scope.timeline) questions.push('When would you like to launch?')
  if (!budget && !scope.budget) questions.push('What budget range are you working with?')
  if (!questions.length)
    questions.push('Would you be available for a short call to discuss the scope?')
  const draft = [
    greeting,
    'Thanks for your quote request. We’d be happy to discuss your ' + topic + '.',
    questions.join('\n'),
    'Kind regards,\nExample Studio',
  ].join('\n\n')
  return {
    quoteForm: true,
    customer,
    source,
    route: 'lead',
    brief:
      'The form address matches Reply-To. Check the recipient and project details before approving. No price or delivery date has been promised.',
    draft,
  }
}
