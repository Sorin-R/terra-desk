import type { ContactDecision } from '../contracts/inbox-filter.ts'

export function internationalNumber(input: string) {
  const compact = input
    .trim()
    .replace(/[\s().-]/g, '')
    .replace(/^00/, '+')
  if (!/^\+?[1-9]\d{5,14}$/.test(compact)) return null
  return compact.replace(/^\+/, '')
}

const promotional =
  /\b(?:you(?:'ve| have)? won (?:a |the )?(?:prize|lottery|gift)|claim (?:your |a )?(?:free )?(?:prize|reward|gift)|guaranteed (?:returns?|profit)|double your money|earn (?:cash|money) (?:fast|daily)|limited time offer|click (?:here|now) to (?:win|claim)|promo code|buy now and save|buy one get one free|unsubscribe (?:here|now)|we (?:offer|provide) (?:cheap |affordable )?(?:seo|web design|backlinks)|boost your (?:traffic|sales|rankings))\b|\b\d{1,3}% off\b/i
const personal =
  /\b(?:happy (?:birthday|anniversary)|love you|miss you|family dinner|pick (?:me|the kids|the children) up|school run|what(?:'s| is) for dinner|see you (?:at home|at dinner)|come home|hi (?:mum|mom|dad|bro|sis|darling|honey)|hey (?:mum|mom|dad|bro|sis|darling|honey))\b/i
const business =
  /\b(?:quot(?:e|es|ation|ations)|estimat(?:e|es)|proposal|enquir(?:y|ies)|inquir(?:y|ies)|pricing|price list|how much (?:do you charge|would (?:it|this) cost)|book (?:a |an )?(?:demo|consultation|discovery call)|project brief|android app|ios app|ongoing support|new project|when can we start|project enquiry|web ?sites?|web (?:design|development|app)|e-?commerce|online (?:store|shop)|landing page|(?:mobile|android|ios|custom) apps?|software development|(?:ai|workflow|business) automation|chatbots?|crm|api integration|digital products?|subscription[s]?|membership plan|licen[cs]e key|customer (?:service|support)|(?:need|require|request|technical|ongoing|product|after.sales) support|support (?:request|ticket)|(?:my|our) (?:order|account|invoice|payment|purchase|download|booking)|refund|billing (?:issue|problem)|cancel my plan|renew my plan|log ?in (?:issue|problem)|(?:app|site|payment|checkout|download) (?:is )?(?:broken|down|not working))\b/i

export function classifyMessage(text: string, decision?: ContactDecision, automatic = true) {
  if (decision === 'exclude') return 'discard'
  if (decision === 'approve') return 'inbox'
  if (!automatic) return 'review'
  const value = text.normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
  if (promotional.test(value) || personal.test(value))
    return business.test(value) ? 'review' : 'discard'
  return business.test(value) ? 'inbox' : 'review'
}
