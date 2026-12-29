import { test, expect, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import { base, type Board } from '../packages/contracts/billing.ts'

// Runs only inside the disposable Docker Compose trial, with a fake gateway.
if (
  process.env.DESK_TRIAL === '1' &&
  process.env.DESK_BILLING_FIXTURE === 'isolated' &&
  !process.env.DESK_VPS_STAGE
) {
  test('A sealed sandbox deposit survives retries and signed payment and refund events', async () => {
    const { pool } = await import('../packages/database/runtime.ts')
    const original = await import('../apps/api/stripe.ts')
    const key = 'rk_test_' + randomUUID().replaceAll('-', ''),
      signing = randomUUID()
    const sdk = original.gateway(key)
    const customer = {
      id: 'cus_test',
      livemode: false,
      name: 'Fictional Studio',
      email: 'example@example.test',
    }
    const id = randomUUID(),
      client = randomUUID(),
      project = randomUUID()
    let paid = false,
      refunded = false,
      ready = false,
      hasItem = false
    const create = vi.fn(async () => ({ id: 'in_demo' }))
    const stripe = {
      webhooks: sdk.webhooks,
      customers: { create: async () => customer, retrieve: async () => customer },
      invoices: {
        create,
        retrieve: async () => ({
          id: 'in_demo',
          metadata: { desk_bill: id },
          customer: customer.id,
          currency: 'gbp',
          livemode: false,
          lines: { data: hasItem ? [{ metadata: { desk_line: id + ':0' } }] : [], has_more: false },
          starting_balance: 0,
          total: 5000,
          status: paid ? 'paid' : ready ? 'open' : 'draft',
          amount_paid: paid ? 5000 : 0,
          amount_due: 5000,
          amount_remaining: paid ? 0 : 5000,
          hosted_invoice_url: 'https://invoice.stripe.com/i/example',
          status_transitions: { paid_at: paid ? 100 : 0 },
          payments: {
            data: paid ? [{ status: 'paid', payment: { payment_intent: 'pi_test' } }] : [],
            has_more: false,
          },
        }),
        finalizeInvoice: async () => {
          ready = true
        },
      },
      invoiceItems: {
        create: async () => {
          hasItem = true
        },
      },
      paymentIntents: { retrieve: async () => ({ latest_charge: 'ch_test' }) },
      charges: {
        retrieve: async () => ({
          customer: customer.id,
          currency: 'gbp',
          amount: 5000,
          amount_refunded: refunded ? 5000 : 0,
        }),
      },
      refunds: {
        list: () => ({ autoPagingToArray: async () => [{ status: 'succeeded', amount: 5000 }] }),
      },
    }
    vi.doMock('../apps/api/deployment.ts', () => ({ live: true }))
    vi.doMock('../apps/api/stripe.ts', () => ({
      ...original,
      gateway: () => stripe,
      connectStripe: async () => ({
        account: 'acct_demo',
        keys: { key, signing, endpoint: 'we_test' },
      }),
    }))
    const { billingRoutes } = await import('../apps/api/billing.ts')
    const app = Fastify()
    billingRoutes(app)
    const url = base + '/sandbox'
    const post = (payload: object) => app.inject({ method: 'POST', url, payload })
    const get = async () => (await app.inject({ url })).json<Board>()
    try {
      expect((await post({ op: 'connect', key, confirmLive: false })).statusCode).toBe(200)
      const profile = (
        await pool.query(
          "SELECT id,credentials FROM billing_profiles WHERE business='main' AND mode='sandbox'",
        )
      ).rows[0]
      expect(profile.credentials.includes(key)).toBe(false)
      expect(JSON.stringify(await get())).not.toContain(key)
      expect(
        (
          await post({
            op: 'client',
            id: client,
            input: { name: customer.name, email: customer.email },
          })
        ).statusCode,
      ).toBe(200)
      expect(
        (
          await post({
            op: 'project',
            id: project,
            input: { client, name: 'Booking project', total: 10000, accepted: true },
          })
        ).statusCode,
      ).toBe(200)
      const action = {
        op: 'invoice',
        id,
        input: {
          project,
          type: 'Deposit',
          days: 14,
          amount: 5000,
          description: 'Initial booking',
          lines: [{ name: 'Design', quantity: 2, unit: 2500, vat: 'none' }],
        },
      }
      expect((await post(action)).statusCode).toBe(200)
      expect((await post(action)).statusCode).toBe(200)
      expect(create).toHaveBeenCalledOnce()
      expect((await post({ ...action, id: randomUUID() })).statusCode).toBe(409)
      expect((await get()).bills[0]?.status).toBe('open')
      expect((await app.inject({ url: base + '/live' })).json<Board>().bills).toHaveLength(0)
      expect(
        (await app.inject({ url, headers: { 'x-desk-business': randomUUID() } })).json<Board>()
          .bills,
      ).toHaveLength(0)
      const event = async (type: string, object: string, ref: string, invalid = false) => {
        const payload = JSON.stringify({
          id: 'evt_' + type,
          type,
          livemode: false,
          data: { object: { object, id: ref } },
        })
        const sig = sdk.webhooks.generateTestHeaderString({
          payload,
          secret: invalid ? 'incorrect' : signing,
        })
        return app.inject({
          method: 'POST',
          url: base + '/hook/' + profile.id,
          headers: { 'stripe-signature': sig, 'content-type': 'application/json' },
          payload,
        })
      }
      paid = true
      expect((await event('invoice.paid', 'invoice', 'in_demo', true)).statusCode).toBe(400)
      expect((await get()).bills[0]?.paid).toBe(0)
      for (let i = 0; i < 2; i++)
        expect((await event('invoice.paid', 'invoice', 'in_demo')).statusCode).toBe(200)
      expect((await get()).bills[0]?.paid).toBe(5000)
      refunded = true
      expect((await event('charge.refunded', 'charge', 'ch_test')).statusCode).toBe(200)
      expect((await get()).bills[0]?.refunded).toBe(5000)
      expect(
        (await pool.query('SELECT event FROM billing_events WHERE profile=$1', [profile.id]))
          .rowCount,
      ).toBe(2)
    } finally {
      await app.close()
      await pool.end()
    }
  })
} else {
  test('database fixture cannot run against a live workspace', () =>
    expect(process.env.DESK_BILLING_FIXTURE).not.toBe('isolated'))
}
