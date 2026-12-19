import { channels, config, type Skill, type Product } from './agent.ts'

function preset(id: string, name: string, description: string, instructions: string): Skill {
  return { id, name, description, instructions, enabled: true, channels: [...channels] }
}
export const library = [
  preset(
    'buyer',
    'Buyer intent',
    'Distinguish prospective buyers from suppliers and unsolicited pitches.',
    'Identify who would pay whom. Give a lead classification only when the sender wants us to deliver a matching service. A seller offering to improve our website is a promotion even if it mentions an exact product.',
  ),
  preset(
    'care',
    'Client care',
    'Recognise ongoing work and support needs.',
    'When an existing client reports a fault, suggest support. Label a request to modify work already delivered as change. Mention any urgency and recommend what to check first.',
  ),
  preset(
    'discovery',
    'Discovery questions',
    'Prepare useful next steps for an enquiry.',
    'Identify what the buyer already told us. In advice suggest one useful question about a missing detail. Never ask again for a date, requirement or budget they provided.',
  ),
  preset(
    'subscriptions',
    'Subscriptions',
    'Qualify recurring purchases and subscription queries.',
    'Distinguish new plans, trials and upgrades from cancellations, refunds and billing support. Include the plan and number of seats in advice when stated.',
  ),
  preset(
    'partners',
    'Partnerships',
    'Identify collaboration opportunities.',
    'For a joint initiative or referral proposal describe the mutual benefit and any open conditions. Separate partnerships from sales pitches.',
  ),
  preset(
    'brief',
    'Project brief',
    'Summarise the requested deliverables.',
    'In advice summarise the scope, integrations, audience and success criteria that are actually specified. Flag missing acceptance criteria.',
  ),
]
function offer(id: string, name: string, description: string, terms: string): Product {
  return { id, name, description, terms, price: 'On request', enabled: true }
}
export const initial = config.parse({
  consent: false,
  business: 'Example Studio',
  skills: library.slice(0, 3),
  products: [
    offer(
      'web',
      'Website development',
      'Design and build responsive websites, landing pages and front-end experiences.',
      'web design, front-end, booking website, web development',
    ),
    offer(
      'backend',
      'Back-end development',
      'Build custom server-side software and integrate data and services.',
      'API, database, backend, server',
    ),
    offer(
      'mobile',
      'Mobile apps',
      'Build applications for smartphones and tablets.',
      'iOS, Android, mobile application',
    ),
    offer(
      'ai',
      'Custom AI integration',
      'Integrate AI assistants into existing systems and development workflows.',
      'Codex, Claude, AI agents, support, AI reception',
    ),
    offer(
      'workflows',
      'Workflow automation',
      'Connect business tools and automate lead capture, CRM and repetitive tasks.',
      'n8n, inbox, CRM, back-office, automation',
    ),
    offer(
      'marketing',
      'Marketing automation',
      'Automate marketing campaigns and lead follow-up.',
      'campaign, nurture, follow-up',
    ),
    offer(
      'audit',
      'AI readiness audit',
      'Assess business processes and identify opportunities to use AI.',
      'AI audit, assessment, consultation',
    ),
  ],
  modes: {
    email: 'shadow',
    quote: 'shadow',
    instagram: 'shadow',
    messenger: 'shadow',
    whatsapp: 'shadow',
  },
})
// Read instruction text only. Never resolve paths or interpret tool declarations.
export function importSkill(raw: string, filename: string): Skill {
  const text = raw
    .replace(/^\uFEFF/, '')
    .replaceAll('\r', '')
    .trim()
  if (!text || text.includes('\0')) throw Error('Choose a non-empty text or Markdown file.')
  const header = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/)
  const field = (key: string) =>
    header?.[1]
      ?.split('\n')
      .find((l) => l.startsWith(key + ':'))
      ?.slice(key.length + 1)
      .trim()
      .replace(/^["']|["']$/g, '')
  const body = text.slice(header?.[0].length ?? 0).trim()
  return {
    ...preset(
      crypto.randomUUID(),
      field('name') || body.match(/^# (.+)$/m)?.[1] || filename.replace(/\.[^.]+$/, ''),
      field('description') || '',
      body,
    ),
    enabled: false,
  }
}
