import { z } from 'zod'
import type { Enquiry } from './index.ts'
export const mailbox = 'hello@studio.test'
export const liveFolder = 'INBOX'
export const inboxPageSize = 25
export const shadowConfig = z.strictObject({
  folder: z.literal(liveFolder),
  validity: z.string().regex(/^\d+$/),
  baseline: z.number().int().nonnegative(),
})
export type ShadowConfig = z.infer<typeof shadowConfig>
export const socials = ['messenger', 'instagram', 'whatsapp'] as const
export type SocialChannel = (typeof socials)[number]
export const socialNames = { messenger: 'Messenger', instagram: 'Instagram', whatsapp: 'WhatsApp' }
export type SocialMessage = {
  channel: SocialChannel
  account: string
  sender: string
  sentAt: number
  whatsapp?: { business: string; messageId: string; phone?: string }
}
export function socialRecipient(s: SocialMessage) {
  return s.whatsapp?.phone ?? s.sender
}
export const inboxChannels = ['all', 'email', 'quote', ...socials] as const
// Website chat has a separate inbox source but shares the mail transport and quote policy.
export const inboxSources = ['all', 'email', 'quote', 'chat', ...socials] as const
export type InboxSource = (typeof inboxSources)[number]
export type MessageSource = Exclude<InboxSource, 'all'>
export const inboxViews = [
  'active',
  'unread',
  'priority',
  'drafts',
  'awaiting',
  'responded',
  'archived',
] as const
export type InboxChannel = (typeof inboxChannels)[number]
export type InboxView = (typeof inboxViews)[number]
export type QuoteContact = {
  name: string
  email: string
  company: string
  service: string
  budget: string
  timeline: string
}
export type ShadowContent = {
  formFile?: boolean
  social?: SocialMessage
  customer?: QuoteContact
  quoteForm?: boolean
  source: Enquiry
  brief: string
  draft: string
  route: string
}
export type SentCopyState = 'pending' | 'saved' | 'retry' | 'attention'
export type ReplyState =
  'ready' | 'approved' | 'sending' | 'accepted' | 'unknown' | 'rejected' | 'expired'
export type ReplyPreview = {
  from: string
  to: string
  subject: string
  body: string
  expires: number
  token: string
}
export type MessageChannel = Exclude<InboxChannel, 'all'>
export type ReceivedMetrics = Partial<
  Record<
    MessageSource | 'upwork',
    {
      today: number
      week: number
      month: number
      retained: number
    }
  >
>
export type ShadowSummary = {
  qualified: number
  socialQualified?: number
  receivedByChannel: ReceivedMetrics
  pendingByChannel?: Partial<Record<InboxChannel | 'upwork', number>>
  meta: {
    channel: SocialChannel
    online: boolean
    configured: boolean
    verified: string | null
    received: string | null
    issue: string | null
  }[]
  status: string
  scope: string
  folder: string
  checked: string
  last_ok: string | null
  online: boolean
  counts: Record<InboxSource | InboxView, number>
  total: number
  eligible: number
  reviewed: number
  missed: number
  entries: {
    accountLabel?: string
    classification?: import('./agent.ts').Category | null
    reason?: string | null
    sorted?: boolean
    channel: MessageSource
    upwork?: boolean
    unread: boolean
    priority: boolean
    archived: boolean
    draft: boolean
    subject: string
    sender: string
    legacy: boolean
    quoteForm: boolean
    id: string
    received: string
    due: string
    eligible: boolean
    delivery?: ReplyState | null
    reviewed: boolean
    responded: string | null
    missed: boolean
  }[]
}
export type ShadowDetail = ShadowContent & {
  account?: string
  accountLabel?: string
  unread: boolean
  socialHold?: string
  history?: { id?: string; received: string; body: string; reply: string | null }[]
  priority: boolean
  archived: boolean
  reply?: {
    sentCopy: SentCopyState | null
    state: ReplyState
    rejectionCode?: number | null
    finished: string | null
    messageId: string | null
  } | null
  reviews: { recorded: string; action: string; note: string; body: string }[]
}
