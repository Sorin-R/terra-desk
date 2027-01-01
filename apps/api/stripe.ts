import { code } from '../../packages/contracts/region.ts'
import Stripe from 'stripe'
import { safeLink, type Bill, type Client, type Mode } from '../../packages/contracts/billing.ts'

export type Keys = { key: string; signing: string; endpoint: string }
export function fail(message: string, statusCode = 400): never {
  throw Object.assign(Error(message), { statusCode, review: true })
}
export function gateway(key: string) {
  return new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 })
}
export type Gateway = ReturnType<typeof gateway>
export const events: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_succeeded',
  'invoice.sent',
  'invoice.voided',
  'invoice.updated',
  'invoice.marked_uncollectible',
  'invoice.finalized',
  'charge.refunded',
  'refund.updated',
  'refund.failed',
]
export function verifyEvent(stripe: Gateway, keys: Keys, raw: Buffer, sig: string, mode: Mode) {
  const event = stripe.webhooks.constructEvent(raw, sig, keys.signing)
  if (event.livemode !== (mode === 'live')) fail('Wrong Stripe mode.')
  const object = event.data.object
  if (object.object === 'invoice') return { id: event.id, reference: object.id }
  if (object.object === 'charge') return { id: event.id, reference: object.id }
  if (object.object === 'refund' && object.charge)
    return {
      id: event.id,
      reference: typeof object.charge === 'string' ? object.charge : object.charge.id,
    }
  return null
}

const opts = (id: string, action: string) => ({ idempotencyKey: 'desk:' + id + ':' + action })
export async function connectStripe(
  key: string,
  mode: Mode,
  hook: string,
  old?: { account: string; keys: Keys | null },
  checkAccount?: (account: string) => Promise<void>,
) {
  if (!key.startsWith(mode === 'live' ? 'rk_live_' : 'rk_test_'))
    fail('Use a restricted key for the selected mode.')
  const stripe = gateway(key)
  const account = (await stripe.accounts.retrieve(null)).id
  if (old && old.account !== account)
    fail('This workspace is already linked to a different Stripe account.')
  await checkAccount?.(account)
  await stripe.invoices.list({ limit: 1 })
  await stripe.customers.list({ limit: 1 })
  if (old?.keys) {
    const endpoint = await stripe.webhookEndpoints.retrieve(old.keys.endpoint)
    if (
      endpoint.status !== 'enabled' ||
      endpoint.url !== hook ||
      endpoint.livemode !== (mode === 'live') ||
      !events.every((e) => endpoint.enabled_events.includes(e))
    )
      fail('Check the webhook in Stripe before reconnecting.')
    return { account, keys: { ...old.keys, key } }
  }
  const endpoint = await stripe.webhookEndpoints.create(
    {
      url: hook,
      enabled_events: events,
      api_version: '2026-12-16.endive',
      description: 'Terra Desk invoice tracking',
    },
    opts(hook.split('/').at(-1)!, 'endpoint:' + crypto.randomUUID()),
  )
  if (!endpoint.secret || endpoint.livemode !== (mode === 'live'))
    fail('Unable to verify the webhook.')
  return { account, keys: { key, signing: endpoint.secret, endpoint: endpoint.id } }
}

export async function createDraft(stripe: Gateway, b: Bill, c: Client) {
  const invoice = await stripe.invoices.create(
    {
      customer: c.stripe,
      collection_method: 'send_invoice',
      pending_invoice_items_behavior: 'exclude',
      days_until_due: b.days,
      auto_advance: false,
      currency: code(b).toLowerCase(),
      description: b.description,
      metadata: { desk_bill: b.id, desk_project: b.project, desk_kind: b.type },
    },
    opts(b.id, 'invoice'),
  )
  return { ...b, stripe: invoice.id }
}

function validate(invoice: Stripe.Invoice, b: Bill, c: Client, mode: Mode) {
  if (
    invoice.id !== b.stripe ||
    invoice.customer !== c.stripe ||
    invoice.currency !== code(b).toLowerCase() ||
    invoice.livemode !== (mode === 'live') ||
    invoice.total !== b.amount ||
    invoice.metadata?.desk_bill !== b.id
  )
    fail('Invoice details have changed in Stripe. Check the customer, amount and currency.', 409)
}

export async function finalise(stripe: Gateway, b: Bill, c: Client, mode: Mode) {
  const prior = await stripe.invoices.retrieve(b.stripe)
  if (prior.status !== 'draft') return
  const lines = b.lines ?? [
    { name: b.description, unit: b.amount, quantity: 1, vat: 'none' as const },
  ]
  for (const [index, line] of lines.entries()) {
    const itemId = b.id + ':' + index
    if (prior.lines.data.some((row) => row.metadata?.desk_line === itemId)) continue
    const rates =
      line.vat === 'none'
        ? []
        : [
            (
              await stripe.taxRates.create(
                {
                  active: true,
                  display_name: 'VAT',
                  inclusive: true,
                  percentage: Number(line.vat),
                  country: 'GB',
                },
                opts(b.project, 'vat:' + line.vat),
              )
            ).id,
          ]
    await stripe.invoiceItems.create(
      {
        invoice: b.stripe,
        customer: c.stripe,
        currency: code(b).toLowerCase(),
        unit_amount_decimal: Stripe.Decimal.from(line.unit),
        quantity: line.quantity,
        description: line.name,
        metadata: { desk_bill: b.id, desk_line: itemId },
        ...(rates.length ? { tax_rates: rates } : {}),
      },
      opts(b.id, 'item:' + index),
    )
  }
  const draft = await stripe.invoices.retrieve(b.stripe)
  validate(draft, b, c, mode)
  if (
    draft.lines.has_more ||
    draft.lines.data.length !== lines.length ||
    draft.amount_due !== b.amount ||
    draft.starting_balance !== 0
  )
    fail(
      'The Stripe draft contains extra items, discounts or account credit. Check it before continuing.',
      409,
    )
  await stripe.invoices.finalizeInvoice(b.stripe, { auto_advance: false }, opts(b.id, 'finalise'))
}

export async function syncBill(stripe: Gateway, b: Bill, c: Client, mode: Mode): Promise<Bill> {
  const invoice = await stripe.invoices.retrieve(b.stripe, { expand: ['payments'] })
  validate(invoice, b, c, mode)
  if (invoice.status === 'draft') return b
  const charges = new Set<string>(),
    intents = new Set<string>()
  const payments =
    invoice.payments && !invoice.payments.has_more
      ? invoice.payments.data
      : await stripe.invoicePayments
          .list({ invoice: b.stripe, limit: 100 })
          .autoPagingToArray({ limit: 1000 })
  let failed = false
  const movements: NonNullable<Bill['movements']> = []
  for (const row of payments) {
    if (row.status === 'open' && invoice.status === 'open' && row.payment.payment_intent) {
      const pi = row.payment.payment_intent
      const current = await stripe.paymentIntents.retrieve(typeof pi === 'string' ? pi : pi.id)
      failed ||= current.status === 'requires_payment_method' && !!current.last_payment_error
    }
    if (row.status !== 'paid') continue
    if (row.amount_paid && row.status_transitions?.paid_at)
      movements.push({
        reference: row.id,
        amount: row.amount_paid,
        at: row.status_transitions.paid_at * 1000,
      })
    const { charge, payment_intent: pi } = row.payment
    if (charge) charges.add(typeof charge === 'string' ? charge : charge.id)
    if (pi) {
      const id = typeof pi === 'string' ? pi : pi.id
      intents.add(id)
      const latest = (await stripe.paymentIntents.retrieve(id)).latest_charge
      if (latest) charges.add(typeof latest === 'string' ? latest : latest.id)
    }
  }
  let disputed = false
  let refunded = 0,
    refundPending = false
  for (const id of charges) {
    const charge = await stripe.charges.retrieve(id)
    if (charge.currency !== code(b).toLowerCase() || charge.customer !== c.stripe)
      fail('Unexpected payment details.')
    disputed ||= !!charge.disputed
    if (charge.amount_refunded || b.refundPending || charge.refunded) {
      const refunds = await stripe.refunds
        .list({ charge: id, limit: 100 })
        .autoPagingToArray({ limit: 1000 })
      for (const r of refunds) {
        if (r.status === 'succeeded') {
          refunded += r.amount
          if (r.created)
            movements.push({ reference: r.id, at: r.created * 1000, amount: -r.amount })
        }
        if (r.status === 'pending' || r.status === 'requires_action') refundPending = true
      }
    }
  }
  return {
    ...b,
    movements,
    charges: [...charges],
    intentIds: [...intents],
    refunded,
    disputed,
    refundPending,
    failed,
    paid: invoice.amount_paid,
    remaining: invoice.amount_remaining,
    status: invoice.status ?? 'unknown',
    number: invoice.number ?? '',
    due: (invoice.due_date ?? 0) * 1000,
    issued: (invoice.status_transitions.finalized_at ?? 0) * 1000 || b.issued || b.created,
    paidAt: (invoice.status_transitions.paid_at ?? 0) * 1000,
    link: safeLink(invoice.hosted_invoice_url),
    pdf: safeLink(invoice.invoice_pdf, true),
    checked: Date.now(),
    error: false,
  }
}

export async function deliver(
  stripe: Gateway,
  b: Bill,
  c: Client,
  mode: Mode,
  op: 'send' | 'void' | 'refund',
  request: string,
) {
  if (op === 'refund') {
    if (
      b.status !== 'paid' ||
      b.charges.length !== 1 ||
      b.refundPending ||
      b.paid !== b.amount ||
      b.refunded
    )
      fail('Use Stripe to review this refund.')
    const charge = await stripe.charges.retrieve(b.charges[0]!)
    if (
      charge.currency !== code(b).toLowerCase() ||
      charge.customer !== c.stripe ||
      charge.amount !== b.amount ||
      charge.amount_refunded ||
      charge.disputed
    )
      fail('Review this charge in Stripe.')
    const r = await stripe.refunds.create(
      { charge: charge.id, amount: b.amount },
      opts(b.id, 'refund'),
    )
    return {
      ...b,
      refundPending: r.status !== 'succeeded',
      refunded: r.status === 'succeeded' ? r.amount : 0,
    }
  }
  if (b.status !== 'open' || !b.remaining) fail('Only open invoices can be sent or voided.')
  if (op === 'void') {
    if (b.paid) fail('Review partial payments in Stripe first.')
    await stripe.invoices.voidInvoice(b.stripe, {}, opts(b.id, 'void'))
    return { ...b, status: 'void', remaining: 0, link: '' }
  }
  if (mode !== 'live') fail('Email delivery is disabled in the sandbox.')
  const invoice = await stripe.invoices.retrieve(b.stripe)
  validate(invoice, b, c, mode)
  if (invoice.customer_email?.toLowerCase() !== c.email || invoice.customer_name !== c.name)
    fail('The invoice recipient has changed. Review it in Stripe.')
  await stripe.invoices.sendInvoice(b.stripe, {}, opts(b.id, request))
  return { ...b, sent: Date.now() }
}
