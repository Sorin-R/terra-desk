import { describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { command, endpoint } from '../packages/contracts/commerce.ts'
import { invoiceText, amounts } from '../packages/contracts/region.ts'
import {
  validBill,
  totals,
  type Bill,
  type Board,
  type Project,
} from '../packages/contracts/billing.ts'
import { match } from '../packages/workflows/automation.ts'
import { csv, header, inclusiveTax, ledger, reconcile } from '../packages/workflows/ledger.ts'
import { verifyOrder, advice, readOnly } from '../packages/workflows/shop.ts'
import { createDraft, finalise, syncBill, deliver, type Gateway } from '../apps/api/stripe.ts'
import { speechToText } from '../packages/workflows/private-assistant.ts'

const project: Project = {
  id: randomUUID(),
  client: randomUUID(),
  kind: 'project',
  name: 'Visit',
  stage: 'Started',
  total: 12000,
  accepted: true,
}
const at = Date.parse('2026-06-30T23:15:00Z')
const bill: Bill = {
  kind: 'invoice',
  id: randomUUID(),
  project: project.id,
  type: 'Invoice',
  number: 'A1',
  stripe: 'in_fixture',
  description: 'Sample',
  days: 14,
  due: at,
  amount: 12000,
  remaining: 7000,
  created: at,
  paid: 5000,
  paidAt: 0,
  sent: 0,
  status: 'open',
  refunded: 1000,
  charges: [],
  intentIds: [],
  pdf: '',
  link: '',
  error: false,
  refundPending: false,
  checked: at,
  lines: [{ unit: 12000, vat: '20', quantity: 1, name: 'Work' }],
  movements: [
    { reference: 'ip_one', amount: 5000, at },
    { reference: 're_two', amount: -1000, at },
  ],
}
const board: Board = {
  mode: 'sandbox',
  connected: true,
  account: 'demo',
  checked: null,
  lastEvent: null,
  bills: [bill],
  projects: [project],
  clients: [],
}
const period = { from: '2026-07-01', to: '2026-07-31', mode: 'sandbox' as const }
describe('Bookkeeping and language', () => {
  it('groups cash by currency and observes UK day boundaries', () => {
    const fees = [
      {
        date: '2026-07-01',
        currency: 'GBP' as const,
        invoice: bill.id,
        reference: 'fee_1',
        amount: 250,
      },
    ]
    const rows = ledger(board, fees, period)
    expect(rows.issues).toEqual([])
    expect(rows.totals).toEqual([
      { currency: 'GBP', invoiced: 12000, fees: 250, refunded: 1000, paid: 5000, net: 3750 },
    ])
    expect(
      ledger(board, fees, { ...period, from: '2026-06-01', to: '2026-06-30' }).rows,
    ).toHaveLength(0)
    expect(() => totals([bill, { ...bill, currency: 'EUR' }])).toThrow()
    expect(amounts([{ currency: 'EUR' as const }, { currency: 'GBP' as const }], () => 150)).toBe(
      '£1.50 · €1.50',
    )
  })
  it('reports missing movement history and avoids formula cells', () => {
    const result = ledger(
      { ...board, bills: [{ ...bill, number: ' =1+1', movements: [] }] },
      [],
      period,
    )
    expect(result.issues.length).toBe(1)
    expect(csv(result)).toContain("' =1+1")
    expect(result.totals[0]?.paid).toBe(0)
  })
  it('matches positive statement amounts exactly without accepting different fees for one ID', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(at + 86400000)
      const input =
        header +
        '\n2026-07-01,Payment,' +
        bill.id +
        ',ip_one,GBP,50.00\n2026-07-01,Refund,' +
        bill.id +
        ',re_two,GBP,10.00'
      const fee = '\n2026-07-01,Fee,' + bill.id + ',fee_1,GBP,2.50'
      expect(reconcile(board, input + fee + fee)).toMatchObject({
        matched: 2,
        fees: [{ amount: 250 }],
      })
      for (const bad of [
        input + fee + fee.replace('2.50', '3.00'),
        input.replace('GBP', 'EUR'),
        input.replace('50.00', '51.00'),
        input.replace('Refund', 'Fee,Refund'),
      ])
        expect(() => reconcile(board, bad)).toThrow()
    } finally {
      vi.useRealTimers()
    }
  })
  it('applies line-level inclusive tax only where enabled', () => {
    expect(inclusiveTax(bill)).toBe(2000)
    expect(
      inclusiveTax({ ...bill, lines: [{ name: 'Visit', quantity: 1, unit: 10500, vat: '5' }] }),
    ).toBe(500)
    expect(validBill({ ...project, currency: 'USD' }, [], bill)).toBe(false)
    expect(validBill({ ...project, currency: 'EUR' }, [], { ...bill, currency: 'EUR' })).toBe(false)
    expect(
      validBill({ ...project, currency: 'EUR' }, [], {
        ...bill,
        currency: 'EUR',
        lines: undefined,
      }),
    ).toBe(true)
  })
  it('uses the agreed language for dates and templates without changing original descriptions', () => {
    expect(invoiceText({ ...bill, language: 'fr-FR', currency: 'EUR' })).toContain('01/07/2026')
    expect(invoiceText({ ...bill, language: 'ro-RO', currency: 'USD' })).toContain('Factura A1')
    expect(invoiceText(bill)).toContain('£70.00')
  })
  it('guards currency-filtered automations', () => {
    const rule = {
      trigger: 'Payment received' as const,
      title: 'Check',
      hours: 0,
      contains: '',
      currency: 'EUR' as const,
    }
    const event = { trigger: rule.trigger, at, label: 'A1', key: 'key' }
    expect(match(rule, event)).toBeNull()
    expect(match(rule, { ...event, currency: 'EUR' })?.reason).toContain('EUR')
  })
  it('passes the selected speech language to transcription and keeps native wording', async () => {
    const fake = vi.fn(async (_url: string, request: RequestInit) => {
      expect((request.body as FormData).get('language')).toBe('ro')
      return Response.json({ text: 'Vizită încheiată.' })
    })
    vi.stubGlobal('fetch', fake)
    try {
      expect((await speechToText(new Blob(['voice']), 'visit.wav', 'fixture', 'ro')).text).toBe(
        'Vizită încheiată.',
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
const customer = {
  kind: 'client' as const,
  id: project.client,
  name: 'Sample',
  email: 'sample@example.org',
  stripe: 'cus_fixture',
}
describe('Stripe currency checks', () => {
  it('uses the same currency on the invoice and all its items', async () => {
    const b = { ...bill, lines: undefined, currency: 'USD' as const }
    const draft = {
      id: b.stripe,
      status: 'draft',
      currency: 'usd',
      customer: customer.stripe,
      metadata: { desk_bill: b.id },
      total: b.amount,
      amount_due: b.amount,
      livemode: false,
      starting_balance: 0,
      lines: { has_more: false, data: [{}] },
    }
    const create = vi.fn(async () => draft),
      item = vi.fn(),
      finalizeInvoice = vi.fn()
    const stripe = {
      invoices: { create, retrieve: async () => draft, finalizeInvoice },
      invoiceItems: { create: item },
    } as unknown as Gateway
    await createDraft(stripe, b, customer)
    await finalise(stripe, b, customer, 'sandbox')
    for (const fn of [create, item])
      expect(fn).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'usd' }),
        expect.anything(),
      )
    expect(finalizeInvoice).toHaveBeenCalledOnce()
    await expect(syncBill(stripe, bill, customer, 'sandbox')).rejects.toThrow('currency')
  })
  it('rejects a different charge currency before a refund', async () => {
    const create = vi.fn(),
      stripe = {
        charges: {
          retrieve: async () => ({ amount: 12000, customer: customer.stripe, currency: 'eur' }),
        },
        refunds: { create },
      } as unknown as Gateway
    await expect(
      deliver(
        stripe,
        { ...bill, paid: 12000, status: 'paid', charges: ['ch_demo'], refunded: 0 },
        customer,
        'sandbox',
        'refund',
        randomUUID(),
      ),
    ).rejects.toThrow()
    expect(create).not.toHaveBeenCalled()
  })
})

describe('Read-only shops and subscriptions', () => {
  const people = [{ id: 'a', email: 'casey@example.org' }]
  const raw = {
    order: {
      id: 'gid://shopify/Order/123',
      name: '#4',
      email: 'Casey@example.org',
      cancelledAt: null,
      displayFinancialStatus: 'PAID',
      displayFulfillmentStatus: 'FULFILLED',
      lineItems: {
        pageInfo: { hasNextPage: false },
        nodes: [{ name: 'Shelf', currentQuantity: 1, id: 'gid://shopify/LineItem/9' }],
      },
      fulfillments: [
        { displayStatus: 'DELIVERED', deliveredAt: new Date(at).toISOString(), trackingInfo: [] },
      ],
    },
  }
  const policy = { instruction: 'Inspect packaging.', days: 14, until: '2026-08-01' }
  it('requires a unique contact, complete line list and exact order', () => {
    expect(verifyOrder(raw, 'oak', '123', 'a', people)?.items[0]?.id).toBe('9')
    expect(verifyOrder(raw, 'oak', '123', 'a', [...people, ...people])).toBeNull()
    expect(verifyOrder(raw, 'oak', '123', 'b', people)).toBeNull()
    expect(verifyOrder(raw, 'oak', '777', 'a', people)).toBeNull()
    expect(
      verifyOrder(
        {
          order: {
            ...raw.order,
            lineItems: { ...raw.order.lineItems, pageInfo: { hasNextPage: true } },
          },
        },
        'oak',
        '123',
        'a',
        people,
      ),
    ).toBeNull()
  })
  it('routes uncertain delivery and expired policy to a person', () => {
    const o = verifyOrder(raw, 'oak', '123', 'a', people)!
    expect(advice(o, policy, at + 1000)).toContain('Inspect packaging')
    expect(advice(o, policy, at + 16 * 86400000)).toMatch(/Manual review/)
    expect(advice({ ...o, shipments: [] }, policy, at)).toMatch(/Manual review/)
    expect(advice({ ...o, cancelled: true }, policy, at)).toMatch(/Manual review/)
    expect(advice(o, null, at)).toMatch(/Manual review/)
    expect(advice(o, { ...policy, until: '2026-06-01' }, at)).toMatch(/Manual review/)
  })
  it('rejects write scopes and mismatched shops', () => {
    const setup = {
      shop: { myshopifyDomain: 'oak.myshopify.com' },
      currentAppInstallation: { accessScopes: [{ handle: 'read_orders' }] },
    }
    expect(readOnly(setup, 'oak')).toBe(true)
    expect(readOnly(setup, 'other')).toBe(false)
    setup.currentAppInstallation.accessScopes.push({ handle: 'write_orders' })
    expect(readOnly(setup, 'oak')).toBe(false)
    expect(command.safeParse({ op: 'refund', id: randomUUID() }).success).toBe(false)
  })
  it('accepts trusted HTTPS receivers and rejects invalid destinations and invalid scope types', () => {
    for (const url of [
      'https://demo.app.n8n.cloud/webhook/example123',
      'https://hook.eu1.make.com/example123',
    ])
      expect(endpoint.safeParse(url).success).toBe(true)
    for (const url of [
      'http://hook.make.com/example123',
      'https://example.org/example123',
      'https://demo.app.n8n.cloud/webhook-test/example123',
    ])
      expect(endpoint.safeParse(url).success).toBe(false)
    expect(
      command.safeParse({ op: 'subscribe', name: 'Test', url: null, scopes: ['billing'] }).success,
    ).toBe(false)
  })
})
