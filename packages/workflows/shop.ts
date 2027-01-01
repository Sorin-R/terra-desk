import { z } from 'zod'
import { DateTime } from 'luxon'
import type { Policy, Order } from '../contracts/commerce.ts'
import { ukDay } from '../contracts/automation.ts'

const label = z.string().min(1).max(400)
export const shopAccess = z.object({
  shop: z.object({ myshopifyDomain: label }),
  currentAppInstallation: z.object({ accessScopes: z.array(z.object({ handle: label })) }),
})
export function readOnly(response: unknown, shop: string) {
  const r = shopAccess.safeParse(response).data
  const scopes = r?.currentAppInstallation.accessScopes.map((s) => s.handle)
  return (
    r?.shop.myshopifyDomain === shop + '.myshopify.com' &&
    !!scopes?.includes('read_orders') &&
    scopes.every((s) => s.startsWith('read_'))
  )
}
const result = z.object({
  order: z.object({
    id: label,
    name: label,
    email: z.email(),
    cancelledAt: z.string().nullable(),
    displayFinancialStatus: label.nullable(),
    displayFulfillmentStatus: label,
    lineItems: z.object({
      pageInfo: z.object({ hasNextPage: z.literal(false) }),
      nodes: z
        .array(
          z.object({
            id: z.string().regex(/^gid:\/\/shopify\/LineItem\/\d{1,20}$/),
            name: label,
            currentQuantity: z.int().nonnegative(),
          }),
        )
        .max(100),
    }),
    fulfillments: z
      .array(
        z.object({
          displayStatus: label.nullable(),
          deliveredAt: z.iso.datetime({ offset: true }).nullable(),
          trackingInfo: z
            .array(z.object({ number: label.nullable(), company: label.nullable() }))
            .max(50),
        }),
      )
      .max(100),
  }),
})
export function verifyOrder(
  data: unknown,
  shop: string,
  order: string,
  person: string,
  people: { id: string; email: string }[],
  now = Date.now(),
): Order | null {
  const o = result.safeParse(data).data?.order
  if (!o || o.id !== 'gid://shopify/Order/' + order) return null
  const matches = people.filter((p) => p.email?.trim().toLowerCase() === o.email.toLowerCase())
  if (matches.length !== 1 || matches[0]?.id !== person) return null
  return {
    id: crypto.randomUUID(),
    person,
    shop,
    order,
    number: o.name,
    at: now,
    payment: o.displayFinancialStatus ?? 'Unknown',
    status: o.displayFulfillmentStatus,
    cancelled: !!o.cancelledAt,
    items: o.lineItems.nodes.map((i) => ({
      id: i.id.split('/').at(-1)!,
      name: i.name,
      quantity: i.currentQuantity,
    })),
    shipments: o.fulfillments.map((f) => ({
      status: f.displayStatus ?? 'Unknown',
      delivered: f.deliveredAt,
      tracking: f.trackingInfo.map((i) => [i.company, i.number].filter(Boolean).join(' ')),
    })),
  }
}
export function advice(o: Order, p: Policy | null, now: number) {
  if (!p || p.until < ukDay(now)) return 'Manual review · no current policy.'
  if (
    o.cancelled ||
    o.payment !== 'PAID' ||
    o.status !== 'FULFILLED' ||
    o.shipments.length !== 1 ||
    !o.shipments[0]?.delivered
  )
    return 'Manual review · check fulfilment, delivery and payment.'
  const delivered = DateTime.fromISO(o.shipments[0].delivered, { zone: 'Europe/London' })
  if (
    !delivered.isValid ||
    +delivered > now ||
    delivered.plus({ days: p.days }).toISODate()! < ukDay(now)
  )
    return 'Manual review · check the delivery date against the policy.'
  return 'Suggested next step · ' + p.instruction
}
