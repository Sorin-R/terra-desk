import type { InboxChannel } from './shadow.ts'
export type FilterChannel = Exclude<InboxChannel, 'all'>
export const filterNames = {
  whatsapp: 'WhatsApp',
  messenger: 'Messenger',
  instagram: 'Instagram',
  email: 'Email',
  quote: 'Quote Forms',
} as const
export type ContactDecision = 'approve' | 'exclude'
export type FilterContact = {
  id: string
  address: string
  label: string
  decision: ContactDecision
}
export type ChannelFilter = {
  revision: number
  automatic: boolean
  contacts: FilterContact[]
}
export type PendingItem = {
  id: string
  address: string
  received: string
  expires: string
  text: string
  reason: string
  canSetRule: boolean
}
export type ChannelReview = { total: number; items: PendingItem[] }
