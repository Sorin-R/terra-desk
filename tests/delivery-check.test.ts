import { expect, it } from 'vitest'
import { deliveryCheck } from '../packages/workflows/delivery-check.ts'
it('blocks any recipient outside the single approved test', () => {
  for (const address of [
    'other@example.test',
    'other@example.test, second@example.test',
    'a@example.test\r\nBcc: other@example.test',
    '',
  ])
    for (const purpose of ['dashboard', 'sent-copy'] as const)
      expect(() => deliveryCheck(address, purpose)).toThrow('Outside approved test scope')
})
