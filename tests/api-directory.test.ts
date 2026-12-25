import Fastify from 'fastify'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { accountRoutes } from '../apps/api/accounts.ts'
import { agentRoutes } from '../apps/api/agent.ts'
import { initial } from '../packages/contracts/library.ts'

const query = vi.hoisted(() => vi.fn())
vi.mock('../packages/database/runtime.ts', () => ({
  pool: { query },
  transaction: async (work: (db: { query: typeof query }) => Promise<unknown>) => work({ query }),
}))
vi.mock('../packages/database/shadow.ts', () => ({
  seal: (data: unknown) => data,
  open: (data: unknown) => data,
}))
vi.mock('../packages/workflows/pilot-reply.ts', () => ({ localTest: true }))
vi.mock('../packages/workflows/connection-env.ts', () => ({ readSettings: () => ({}) }))

function setup() {
  const app = Fastify()
  accountRoutes(app)
  agentRoutes(app)
  return app
}
let app: ReturnType<typeof setup>
beforeEach(() => {
  query.mockReset()
  app = setup()
})
afterEach(() => app.close())
const accounts = '/v1/agent/accounts'
const create = (name: string) =>
  app.inject({ method: 'POST', url: accounts + '/business', payload: { name } })

it('serialises business creation before the case-insensitive lookup and rejects a duplicate', async () => {
  query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rowCount: 1 })
  expect((await create('  Example studio ')).statusCode).toBe(409)
  expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining('pg_advisory_xact_lock'), [
    'Example studio',
  ])
  expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('lower(name)=lower($1)'), [
    'Example studio',
    expect.any(String),
  ])
  expect(query).toHaveBeenCalledTimes(2)
})

it('rejects an incomplete workspace when the filter defaults are missing', async () => {
  query
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ rowCount: 0 })
    .mockResolvedValueOnce({ rowCount: 0 })
  expect((await create('New Studio')).statusCode).toBe(503)
})

it('applies the same name reservation on renaming a business', async () => {
  query
    .mockResolvedValueOnce({ rows: [{ revision: 2, consent: false }] })
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ rowCount: 1 })
  const response = await app.inject({
    method: 'POST',
    url: '/v1/agent/settings',
    payload: { revision: 2, config: { ...initial, business: 'Existing Studio' } },
  })
  expect(response.statusCode).toBe(409)
  expect(query).toHaveBeenNthCalledWith(3, expect.stringContaining('id<>$2'), [
    'Existing Studio',
    'main',
  ])
  expect(query).toHaveBeenCalledTimes(3)
})

const mailbox = {
  provider: 'gmail',
  business: 'main',
  label: 'Mailbox',
  token: 'fixture-credentials-only',
  address: 'owner@example.test',
}
it('rejects control characters before attempting to store names or account labels', async () => {
  expect((await create('Studio\u0000Name')).statusCode).toBe(400)
  const response = await app.inject({
    method: 'POST',
    url: accounts,
    payload: { ...mailbox, label: 'Mail\nBox' },
  })
  expect(response.statusCode).toBe(422)
  expect(query).not.toHaveBeenCalled()
})

it('returns a conflict when the same address is registered concurrently without saving credentials', async () => {
  query
    .mockResolvedValueOnce({ rows: [{ id: 'main' }] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rowCount: 0 })
  const response = await app.inject({ method: 'POST', url: accounts, payload: mailbox })
  expect(response.statusCode).toBe(409)
  expect(query).toHaveBeenNthCalledWith(
    3,
    expect.stringContaining('ON CONFLICT (channel,address) DO NOTHING'),
    expect.any(Array),
  )
  expect(query).toHaveBeenCalledTimes(3)
})

it('aggregates deal and feedback totals by account even with interleaved rows', async () => {
  query
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ id: 'one' }, { id: 'two' }] })
    .mockResolvedValueOnce({
      rows: [
        { account: 'two', feedback: { outcome: 'won', value: 20 } },
        { account: 'one', payload: { stage: 'won', value: 40 } },
        { account: 'two', payload: { stage: 'lost', value: 17 } },
        { account: 'unknown', payload: { stage: 'won', value: 1 } },
      ],
    })
    .mockResolvedValueOnce({rows:[{payload:{card:{email:'private@example.test',phone:'',logo:''},finished:true,step:5,checked:[]}}]})
  const response = await app.inject({ method: 'GET', url: accounts })
  expect(response.json().setup).toEqual({logo:'',finished:true})
  expect(response.body).not.toContain('private@example.test')
  expect(response.statusCode).toBe(200)
  expect(response.json().accounts).toMatchObject([
    { id: 'one', qualified: 1, won: 1, revenue: 40 },
    { id: 'two', qualified: 2, won: 1, revenue: 20 },
  ])
})
