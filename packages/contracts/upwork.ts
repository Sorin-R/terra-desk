import { z } from 'zod'
import { category } from './agent.ts'

export const views = ['all', 'qualified', 'review', 'other', 'pending'] as const
export type UpworkView = (typeof views)[number]
export const upworkQuery = z.strictObject({
  view: z.enum(views).default('all'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
})
export const upworkPage = z.strictObject({
  counts: z.record(z.enum(views), z.int().nonnegative()),
  page: z.int().positive(),
  pages: z.int().positive(),
  enabled: z.boolean(),
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      sender: z.string(),
      subject: z.string(),
      received: z.string(),
      held: z.boolean(),
      body: z.string(),
      category: category.nullable(),
      state: z.enum(['qualified', 'review', 'other', 'pending']),
      reason: z.string(),
      next: z.string(),
      evidence: z.string(),
      product: z.string(),
      budget: z.string(),
      skills: z.array(z.string()),
      score: z.number().nullable(),
      reviewed: z.boolean(),
    }),
  ),
})
export type UpworkPage = z.infer<typeof upworkPage>
export type UpworkItem = UpworkPage['items'][number]
