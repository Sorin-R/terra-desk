import { z } from 'zod'
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\r\n\0]+$/)
export const quote = z.strictObject({
  submissionId: z.uuid(),
  firstName: line(80),
  lastName: line(80),
  email: z.email().max(254),
  phone: line(45).optional(),
  company: line(160).optional(),
  service: line(160).optional(),
  budget: line(80).optional(),
  timeline: line(120).optional(),
  details: z
    .string()
    .trim()
    .min(1)
    .max(12000)
    .regex(/^[^\0]+$/),
})
export type Quote = z.infer<typeof quote>
export type Enquiry = {
  messageId?: string
  references?: string[]
  name: string
  email: string
  subject: string
  details: string
  company?: string
  phone?: string
  budget?: string
  timeline?: string
  flags: string[]
}
export type Case = {
  pilot?: boolean
  manual?: string | null
  review?: string
  delivery?: string | null
  crm?: boolean
  id: string
  source: 'form' | 'imap'
  received: string
  due: string
  warning: string
  info: Enquiry
}
export type Today = {
  rememberedUntil?: string | null
  shadow?: boolean
  cases: Case[]
  pending: number
  dead: number
  mail: boolean
  worker: boolean
  owner: string
}
