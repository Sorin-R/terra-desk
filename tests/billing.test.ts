import { it, expect, describe, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import {
  command,
  progress,
  validBill,
  totals,
  parsePounds,
  safeLink,
  state,
  type Bill,
  type Project,
} from '../packages/contracts/billing.ts'
import {
  gateway,
  verifyEvent,
  syncBill,
  finalise,
  deliver,
  connectStripe,
  type Gateway,
} from '../apps/api/stripe.ts'

const client = {
  kind: 'client' as const,
  id: randomUUID(),
  name: 'Example',
  email: 'studio@example.test',
  stripe: 'cus_test',
}
const project: Project = {
  kind: 'project',
  id: randomUUID(),
  stage: 'Accepted',
  client: client.id,
  total: 10000,
  name: 'Website',
  accepted: true,
}
const b: Bill = {
  kind: 'invoice',
  project: project.id,
  id: randomUUID(),
  type: 'Deposit',
  amount: 5000,
  description: 'Website',
  days: 14,
  created: 1,
  number: 'EXAMPLE',
  stripe: 'in_test',
  link: '',
  pdf: '',
  status: 'open',
  remaining: 5000,
  due: 10,
  paid: 0,
  paidAt: 0,
  sent: 0,
  refunded: 0,
  refundPending: false,
  error: false,
  charges: [],
  intentIds: [],
  checked: 0,
}
const invoice = {
  id: b.stripe,
  customer: client.stripe,
  currency: 'gbp',
  livemode: false,
  total: b.amount,
  amount_due: b.amount,
  starting_balance: 0,
  metadata: { desk_bill: b.id },
  amount_paid: 5000,
  amount_remaining: 0,
  status: 'paid',
  status_transitions: { paid_at: 50 },
  payments: {
    data: [{ status: 'paid', payment: { payment_intent: 'pi_example' } }],
    has_more: false,
  },
}
const mock = (v: unknown) => v as Gateway
describe('GBP billing', () => {
  it('keeps pence exact and rejects malformed amounts', () => {
    expect(parsePounds('109.90')).toBe(10990)
    for (const input of ['-5', '1.001', '1e3', '0.29', '1000000', '1,000'])
      expect(parsePounds(input)).toBe(0)
  })
  it('blocks invalid prices, quantities and duplicate deposits', () => {
    expect(validBill(project, [], b)).toBe(true)
    expect(validBill(project, [b], b)).toBe(false)
    expect(
      validBill(project, [], {
        ...b,
        lines: [{ name: 'Work', unit: 2000, quantity: 2, vat: '20' }],
      }),
    ).toBe(false)
    expect(command.safeParse({ op: 'invoice', id: b.id, input: { ...b, amount: 1 } }).success).toBe(
      false,
    )
    expect(validBill(project, [b], { ...b, type: 'Final', amount: 4000 })).toBe(false)
    expect(validBill(project, [b], { ...b, type: 'Milestone', amount: 5010 })).toBe(false)
    expect(validBill(project, [b], { ...b, type: 'Final' })).toBe(true)
    expect(validBill(project, [{ ...b, status: 'void' }], b)).toBe(true)
  })
  it('counts overdue once, handles partial payments and subtracts refunds', () => {
    const partial = { ...b, paid: 500, remaining: 4500 }
    expect(state(partial, 1)).toBe('Part paid')
    expect(state(partial, 12)).toBe('Overdue')
    const paid = { ...b, status: 'paid', remaining: 0, paid: 5000, refunded: 500 }
    expect(state(paid)).toBe('Part refunded')
    expect(totals([partial, paid, { ...b, status: 'void' }], 20)).toEqual({
      outstanding: 4500,
      overdue: 4500,
      paid: 5000,
      refunds: 500,
    })
  })
  it('keeps project delivery separate from collecting the deposit and final balance', () => {
    const paid = { ...b, status: 'paid', remaining: 0, paid: 5000 }
    expect(progress(project, [paid]).stage).toBe('Deposit paid')
    const final = { ...paid, type: 'Final' as const }
    expect(progress(project, [paid, final]).stage).toBe('Paid')
    expect(progress({ ...project, stage: 'Completed' }, [paid, final]).stage).toBe('Completed')
    expect(progress(project, [paid, { ...final, refunded: 5000 }]).settled).toBe(false)
  })
  it('rejects non-Stripe links and incorrect mode keys', async () => {
    for (const url of [
      'javascript:alert(1)',
      'https://invoice.stripe.com.example.org',
      'https://name@invoice.stripe.com',
      'http://invoice.stripe.com',
    ])
      expect(safeLink(url)).toBe('')
    expect(safeLink('https://invoice.stripe.com/i/example')).toBeTruthy()
    await expect(
      connectStripe('rk_live_invalid', 'sandbox', 'https://example.test'),
    ).rejects.toThrow('restricted')
  })
  it('validates signed raw bodies, timestamp tolerance and Stripe environment', () => {
    const key = 'rk_test_' + randomUUID(),
      signing = randomUUID(),
      s = gateway(key)
    const keys = { key, signing, endpoint: 'example' }
    const payload = JSON.stringify({
      id: 'evt_demo',
      livemode: false,
      type: 'invoice.paid',
      data: { object: { object: 'invoice', id: b.stripe } },
    })
    const sig = s.webhooks.generateTestHeaderString({ payload, secret: signing })
    expect(verifyEvent(s, keys, Buffer.from(payload), sig, 'sandbox')).toEqual({
      id: 'evt_demo',
      reference: b.stripe,
    })
    expect(() => verifyEvent(s, keys, Buffer.from(payload + ' '), sig, 'sandbox')).toThrow()
    expect(() => verifyEvent(s, keys, Buffer.from(payload), sig, 'live')).toThrow()
    const expired = s.webhooks.generateTestHeaderString({ payload, secret: signing, timestamp: 1 })
    expect(() => verifyEvent(s, keys, Buffer.from(payload), expired, 'sandbox')).toThrow()
  })
  it('re-reads the charge and does not count refunded money twice', async () => {
    const s = mock({
      invoices: { retrieve: async () => invoice },
      paymentIntents: { retrieve: async () => ({ latest_charge: 'ch_test' }) },
      charges: {
        retrieve: async () => ({ customer: client.stripe, currency: 'gbp', amount_refunded: 5000 }),
      },
      refunds: {
        list: () => ({ autoPagingToArray: async () => [{ status: 'succeeded', amount: 5000 }] }),
      },
    })
    const paid = await syncBill(s, b, client, 'sandbox')
    expect(state(paid)).toBe('Refunded')
    expect(totals([await syncBill(s, paid, client, 'sandbox')]).paid).toBe(0)
    await expect(syncBill(s, b, client, 'live')).rejects.toThrow('details')
    await expect(syncBill(s, b, { ...client, stripe: 'other' }, 'sandbox')).rejects.toThrow(
      'details',
    )
  })
  it('recovers an invoice item without duplicating it, and blocks unexpected totals', async () => {
    const create = vi.fn(),
      finalizeInvoice = vi.fn()
    const draft = {
      ...invoice,
      status: 'draft',
      lines: { data: [{ metadata: { desk_line: b.id + ':0' } }], has_more: false },
    }
    const s = mock({
      invoiceItems: { create },
      invoices: { retrieve: async () => draft, finalizeInvoice },
    })
    await finalise(s, b, client, 'sandbox')
    expect(create).not.toHaveBeenCalled()
    expect(finalizeInvoice).toHaveBeenCalledOnce()
    await expect(finalise(s, { ...b, amount: 7000 }, client, 'sandbox')).rejects.toThrow('details')
    expect(finalizeInvoice).toHaveBeenCalledOnce()
  })
  it('does not send sandbox email or refund an unpaid invoice', async () => {
    await expect(deliver(mock({}), b, client, 'sandbox', 'send', randomUUID())).rejects.toThrow(
      'disabled',
    )
    await expect(deliver(mock({}), b, client, 'sandbox', 'refund', randomUUID())).rejects.toThrow(
      'review',
    )
  })
})
it('shows a failed payment attempt without marking a pending transfer as paid', async () => {
  const openInvoice = {
    ...invoice,
    status: 'open',
    amount_paid: 0,
    amount_remaining: 5000,
    payments: {
      data: [{ status: 'open', payment: { payment_intent: 'pi_demo' } }],
      has_more: false,
    },
  }
  const status = async (value: string) =>
    syncBill(
      mock({
        invoices: { retrieve: async () => openInvoice },
        paymentIntents: {
          retrieve: async () => ({ status: value, last_payment_error: { code: 'failed' } }),
        },
      }),
      b,
      client,
      'sandbox',
    )
  expect(state(await status('requires_payment_method'))).toBe('Payment failed')
  expect((await status('processing')).paid).toBe(0)
})
it('requires an exact recipient before sending an invoice and confirms an eligible full refund', async () => {
  const sendInvoice = vi.fn(),
    create = vi.fn(async () => ({ status: 'succeeded', amount: 5000 }))
  const s = mock({
    invoices: {
      retrieve: async () => ({ ...invoice, livemode: true, customer_email: 'other@example.test' }),
      sendInvoice,
    },
    charges: {
      retrieve: async () => ({
        amount: 5000,
        id: 'ch_demo',
        amount_refunded: 0,
        currency: 'gbp',
        customer: client.stripe,
      }),
    },
    refunds: { create },
  })
  await expect(deliver(s, b, client, 'live', 'send', randomUUID())).rejects.toThrow('recipient')
  expect(sendInvoice).not.toHaveBeenCalled()
  const r = await deliver(
    s,
    { ...b, status: 'paid', paid: 5000, charges: ['ch_demo'] },
    client,
    'sandbox',
    'refund',
    randomUUID(),
  )
  expect(r.refunded).toBe(5000)
  expect(create).toHaveBeenCalledOnce()
})
