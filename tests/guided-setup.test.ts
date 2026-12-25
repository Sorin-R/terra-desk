import { it, expect } from 'vitest'
import {
  setupInput,
  emptyCard,
  missingSteps,
  type SetupInput,
} from '../packages/contracts/setup.ts'

const valid: SetupInput = {
  name: 'Example Workshop',
  days: 7,
  revision: 0,
  settingsRevision: 0,
  card: { ...emptyCard, email: 'hello@example.test', phone: '+44 (0) 20 7946 0101' },
  step: 5,
  checked: ['channels', 'sales', 'backup', 'delivery', 'skipForms'],
  finished: true,
}
it('accepts only bounded logo pixels and ordinary contact fields', () => {
  expect(
    setupInput.parse({ ...valid, card: { ...valid.card, logo: 'A'.repeat(49152) } }).days,
  ).toBe(7)
  for (const patch of [
    { email: 'no address' },
    { phone: 'no digits' },
    { logo: 'https://example.test/logo.png' },
    { logo: 'data:image/svg+xml;base64,PHN2Zz4=' },
    { logo: 'A'.repeat(49156) },
    { token: 'fixture' },
  ]) {
    expect(setupInput.safeParse({ ...valid, card: { ...valid.card, ...patch } }).success).toBe(
      false,
    )
  }
})
it('rejects malformed, duplicate and contradictory confirmations', () => {
  for (const patch of [
    { business: 'another' },
    { name: 'a\nb' },
    { days: 91 },
    { days: -1 },
    { days: 1.5 },
    { step: 6 },
    { revision: -1 },
    { checked: ['delivery', 'delivery'] },
    { checked: ['forms', 'skipForms'] },
    { checked: ['test'] },
  ])
    expect(setupInput.safeParse({ ...valid, ...patch }).success).toBe(false)
})
it('requires configured channels, explicit recovery and delivery, and either a connected form or opt out', () => {
  const ready = { channels: 1, mailbox: true, form: false }
  expect(missingSteps(valid.checked, ready)).toEqual([])
  expect(missingSteps(valid.checked, { ...ready, channels: 0 })).toEqual([1])
  expect(missingSteps(['channels', 'forms', 'sales'], ready)).toEqual([2, 4, 5])
  expect(
    missingSteps(['channels', 'forms', 'sales', 'backup', 'delivery'], { ...ready, form: true }),
  ).toEqual([])
})
