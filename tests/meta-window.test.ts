import { it, expect, vi } from 'vitest'
import { windowSession } from '../scripts/meta-window.ts'
const verify = '1'.repeat(64)
const input = {
  action: 'check',
  secret: 'fixture-secret-long-value',
  token: 'fixture-token-long-value',
}
const page = { id: '1200', name: 'Test Page', category: 'Test' }
it('prevents empty, invalid or mixed-up credentials from going to Meta', async () => {
  const lookup = vi.fn(),
    save = vi.fn()
  const submit = windowSession(verify, save, lookup)
  for (const change of [
    { secret: '' },
    { token: '' },
    { token: input.secret },
    { secret: verify },
    { token: verify },
    { token: 'f'.repeat(32) },
  ]) {
    const result = await submit({ ...input, ...change })
    expect(result.error).toBeTruthy()
    expect(JSON.stringify(result)).not.toContain(input.secret)
  }
  expect(lookup).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})
it('requires exact confirmed settings and prevents duplicate saves', async () => {
  const lookup = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(page)
  const save = vi.fn(),
    submit = windowSession(verify, save, lookup)
  const confirm = { ...input, action: 'save' }
  expect((await submit(confirm)).error).toBeTruthy()
  expect((await submit(input)).error).toBeTruthy()
  expect(await submit(input)).toEqual({ page: 'Test Page', id: '1200' })
  expect((await submit({ ...confirm, token: 'changed' })).error).toBeTruthy()
  expect(save).not.toHaveBeenCalled()
  await submit(input)
  expect(await submit(confirm)).toEqual({ saved: true })
  expect((await submit(confirm)).error).toBeTruthy()
  expect(save).toHaveBeenCalledExactlyOnceWith({
    appSecret: input.secret,
    messenger: { account: '1200', accessToken: input.token },
  })
  expect(lookup).toHaveBeenCalledWith(input.token, fetch, input.secret)
})
