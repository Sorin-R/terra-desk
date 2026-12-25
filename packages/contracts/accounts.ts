import { z } from 'zod'
export const providers = {
  hostinger: 'Hostinger Mail',
  gmail: 'Gmail',
  outlook: 'Outlook / Microsoft 365',
  messenger: 'Facebook Page',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
}
export const mailProviders = ['hostinger', 'gmail', 'outlook'] as const
export const provider = z.enum(Object.keys(providers) as (keyof typeof providers)[])
export const accountInput = z.strictObject({
  id: z.uuid().optional(),
  business: z.string().min(1).max(40),
  provider,
  label: z.string().trim().min(1).max(72),
  address: z.string().trim().max(254),
  token: z.string().trim().min(1).max(8192),
  waba: z
    .string()
    .regex(/^\d{1,32}$/)
    .optional(),
  client: z.uuid().optional(),
  clientSecret: z.string().max(512).optional(),
  unified: z.boolean().optional(),
})
export type Credentials = z.infer<typeof accountInput>
export type Directory = {
  setup?: {logo:string; finished:boolean}
  businesses: { id: string; name: string; consent: boolean }[]
  accounts: {
    id: string
    label: string
    address: string
    active: boolean
    provider: keyof typeof providers
    channel: string
    business: string
    status: string | null
    checked: string | null
    received: number
    qualified: number
    won: number
    revenue: number
  }[]
}
export const primary = ['email', 'messenger', 'instagram', 'whatsapp']
