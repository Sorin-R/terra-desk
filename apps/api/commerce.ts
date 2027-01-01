import type { FastifyInstance, FastifyRequest } from 'fastify'
import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import {
  command,
  commercePath,
  type Action,
  type Case,
  type Commerce,
  type Order,
  type Policy,
  type Result,
} from '../../packages/contracts/commerce.ts'
import { transaction } from '../../packages/database/runtime.ts'
import { advice, readOnly, verifyOrder } from '../../packages/workflows/shop.ts'
import { businessOf } from './business.ts'
import { staffFor } from './team.ts'
import { deny, logAction } from './audit.ts'
import { customerList } from './purchases.ts'
import { subscriptions, manage, startEvents, eventRoutes } from './integrations.ts'
import { load, list, put, books } from './commerce-store.ts'
type Shop = { shop: string; token: string }
const storeQuery =
  'query { shop { myshopifyDomain } currentAppInstallation { accessScopes { handle } } }'
const orderQuery = `query Order($id:ID!) {
 shop { myshopifyDomain } currentAppInstallation { accessScopes { handle } }
 order(id:$id){id name email cancelledAt displayFinancialStatus displayFulfillmentStatus
 lineItems(first:100){pageInfo{hasNextPage} nodes{id name currentQuantity}}
 fulfillments{displayStatus deliveredAt trackingInfo{company number}}
 }
}`
async function shopify(s: Shop, order?: string) {
  let data: unknown
  try {
    const response = await fetch(
      'https://' + s.shop + '.myshopify.com/admin/api/2026-10/graphql.json',
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': s.token },
        body: JSON.stringify(
          order
            ? { query: orderQuery, variables: { id: 'gid://shopify/Order/' + order } }
            : { query: storeQuery },
        ),
      },
    )
    if (!response.ok) throw Error()
    const result = (await response.json()) as { data?: unknown; errors?: unknown }
    if (result.errors) throw Error()
    data = result.data
  } catch {
    return deny(
      'Shopify unavailable or order access denied. Check the shop and read permissions.',
      502,
    )
  }
  if (!readOnly(data, s.shop))
    deny('Use a read-only Shopify app with order access for this store.', 422)
  return data
}
function owner(req: FastifyRequest) {
  if (staffFor(req)) deny()
  return businessOf(req)
}
async function board(db: PoolClient, b: string): Promise<Commerce> {
  const shop = (await load<Shop>(db, b, 'shop'))?.shop ?? ''
  return {
    shop,
    people: (await customerList(db, b)).map(({ id, name, email }) => ({ id, name, email })),
    policy: shop ? await load<Policy>(db, b, 'policy', shop) : null,
    cases: (await list<Case>(db, b, 'case')).sort((a, b) => b.at - a.at),
    ...(await subscriptions(db, b)),
  }
}
async function change(db: PoolClient, b: string, a: Action, external: boolean): Promise<Result> {
  if (a.op === 'ledger') return books(db, b, a)
  await db.query("SELECT pg_advisory_xact_lock(hashtext('commerce'),hashtext($1))", [b])
  await logAction(db, b, 'owner', 'Commerce · ' + a.op, 'id' in a ? a.id : 'settings')
  switch (a.op) {
    case 'import':
      return books(db, b, a)
    case 'subscribe':
      if (a.url && !external) deny('Webhook delivery needs an active HTTPS installation.', 403)
      return manage(db, b, a)
    case 'revoke':
    case 'retry':
      return manage(db, b, a)
    case 'connect':
      if (!external) deny()
      await shopify(a)
      await put(db, b, 'shop', { shop: a.shop, token: a.token })
      await db.query("DELETE FROM commerce_store WHERE business=$1 AND kind='lookup'", [b])
      return {}
    case 'disconnect':
      await db.query("DELETE FROM commerce_store WHERE business=$1 AND kind IN ('shop','lookup')", [
        b,
      ])
      return {}
    case 'decide': {
      const v = await load<Case>(db, b, 'case', a.id)
      if (!v || v.version !== a.version || !['Pending', 'More information'].includes(v.decision))
        deny('Refresh and review this case.', 409)
      await put(
        db,
        b,
        'case',
        { ...v, version: v.version + 1, decision: a.outcome, note: a.note },
        a.id,
      )
      return {}
    }
  }
  const shop = (await load<Shop>(db, b, 'shop')) ?? deny('Connect a shop first.', 409)
  if (a.op === 'policy') {
    await put(db, b, 'policy', a.policy, shop.shop)
    return {}
  }
  if (!external) deny()
  const previous = a.op === 'return' ? await load<Order>(db, b, 'lookup') : null
  if (a.op === 'return' && (!previous || previous.id !== a.id || previous.at < Date.now() - 900000))
    deny('Look up this order again.', 409)
  const id = a.op === 'lookup' ? a.order : previous!.order
  const person = a.op === 'lookup' ? a.person : previous!.person
  const data = await shopify(shop, id)
  const order = verifyOrder(data, shop.shop, id, person, await customerList(db, b))
  if (!order)
    deny('Manual review required. Check the order ID and unique contact email in Shopify.', 409)
  if (a.op === 'lookup') {
    await put(db, b, 'lookup', order)
    return { order }
  }
  const item = order.items.find((l) => l.id === a.line)
  if (
    !item?.quantity ||
    !previous?.items.some(
      (i) => i.id === item.id && i.name === item.name && i.quantity === item.quantity,
    )
  )
    deny('Product unavailable or changed. Look up the order again.', 409)
  const existing = (await list<Case>(db, b, 'case')).find(
    (c) => c.shop === order.shop && c.order === id && c.line === item.id,
  )
  if (existing) return { id: existing.id }
  const v: Case = {
    id: randomUUID(),
    shop: order.shop,
    order: id,
    number: order.number,
    line: item.id,
    product: item.name,
    kind: a.kind,
    reason: a.reason,
    evidence: a.evidence,
    advice: advice(order, await load<Policy>(db, b, 'policy', shop.shop), Date.now()),
    decision: 'Pending',
    note: '',
    version: 1,
    at: Date.now(),
  }
  await put(db, b, 'case', v, v.id)
  return { id: v.id }
}
export function commerceRoutes(app: FastifyInstance, enabled: boolean, external: boolean) {
  app.get(commercePath, (req) => transaction((db) => board(db, owner(req))))
  app.post(commercePath, { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, (req) => {
    const b = owner(req)
    const a =
      command.safeParse(req.body).data ?? deny('Check the commerce fields and try again.', 422)
    return transaction((db) => change(db, b, a, external))
  })
  if (enabled) {
    eventRoutes(app)
    startEvents(app, external)
  }
}
