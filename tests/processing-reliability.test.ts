import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { fetchedSource } from '../apps/intake/parse.ts'
import { inTransaction, releaseReader } from '../packages/database/session.ts'
import { structured } from '../packages/workflows/agent.ts'
import { metaAccepted } from '../packages/workflows/meta.ts'

afterEach(() => vi.unstubAllGlobals())

describe('IMAP source completeness', () => {
  it('stops the cursor before missing or truncated message data', () => {
    expect(() => fetchedSource({})).toThrow('incomplete_fetch')
    expect(() => fetchedSource({ size: 20, source: Buffer.from('partial') })).toThrow(
      'incomplete_fetch',
    )
  })
  it('preserves empty messages, full messages and intentional oversize previews', () => {
    const source = Buffer.from('example')
    expect(fetchedSource({ size: 0 })).toHaveLength(0)
    expect(fetchedSource({ size: 7, source })).toBe(source)
    expect(fetchedSource({ size: 40, source }, 6)).toBe(source)
  })
})

describe('pool cleanup', () => {
  const session = () => ({ query: vi.fn(async (_sql: string) => ({})), release: vi.fn() })

  it('commits and returns a healthy connection once', async () => {
    const db = session()
    await expect(inTransaction(db, async () => 42)).resolves.toBe(42)
    expect(db.query.mock.calls.flat()).toEqual(['BEGIN', 'COMMIT'])
    expect(db.release).toHaveBeenCalledExactlyOnceWith(false)
  })

  it.each([false, true])(
    'preserves the callback error when rollback fails = %s',
    async (broken) => {
      const db = session()
      if (broken) db.query.mockResolvedValueOnce({}).mockRejectedValueOnce(Error('offline'))
      const original = Error('work failed')
      await expect(
        inTransaction(db, async () => {
          throw original
        }),
      ).rejects.toBe(original)
      expect(db.query.mock.calls.flat()).toEqual(['BEGIN', 'ROLLBACK'])
      expect(db.release).toHaveBeenCalledExactlyOnceWith(broken)
    },
  )

  it('discards the session on a failed advisory unlock', async () => {
    const db = session()
    db.query.mockRejectedValueOnce(Error('unavailable'))
    await expect(releaseReader(db)).rejects.toThrow('unavailable')
    expect(db.release).toHaveBeenCalledExactlyOnceWith(true)
  })
})

describe('provider results', () => {
  const request = () =>
    structured('test', 'assessment', z.object({ approved: z.boolean() }), '', {})
  const output = (text: string) => [
    { type: 'reasoning' },
    { type: 'message', content: [{ type: 'output_text', text }] },
  ]
  it('accepts a completed result after a reasoning item, even without usage', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ status: 'completed', output: output('{"approved":true}') }),
    )
    await expect(request()).resolves.toEqual({ data: { approved: true }, tokens: 0, cost: null })
  })
  it.each([
    { status: 'completed', output: [] },
    { status: 'completed', output: null },
    { status: 'incomplete', output: output('{"approved":true}') },
    {
      status: 'completed',
      output: output('{"approved":true}'),
      usage: {
        input_tokens: 1,
        output_tokens: 1,
        total_tokens: 2,
        input_tokens_details: { cached_tokens: 2 },
      },
    },
    {
      status: 'completed',
      output: output('{"approved":true}'),
      usage: { input_tokens: -1, output_tokens: 1, total_tokens: 0 },
    },
  ])('rejects invalid provider results %#', async (payload) => {
    vi.stubGlobal('fetch', async () => Response.json(payload))
    await expect(request()).rejects.toThrow('Incomplete')
  })
  it.each(['private text', '{"approved":"private text"}'])(
    'does not include untrusted text in errors %#',
    async (value) => {
      vi.stubGlobal('fetch', async () =>
        Response.json({ status: 'completed', output: output(value) }),
      )
      await expect(request()).rejects.toThrow(/^Invalid provider output$/)
    },
  )
  it('requires a non-empty message ID for Meta acknowledgement', () => {
    for (const id of [null, 42, {}, true, '  '])
      expect(metaAccepted({ message_id: id })).toBe(false)
    expect(metaAccepted({ message_id: 'm1', recipient_id: 'test' })).toBe(true)
  })
})
