import { it, expect } from 'vitest'
import { classifyMessage, internationalNumber } from '../packages/workflows/inbox-filter.ts'

it('recognises enquiries, support and subscription requests', () => {
  for (const text of [
    'How much does a subscription cost?',
    'Can you help with my order?',
    'I want to buy a digital product',
    'Could I have a quote?',
    'I need help with my subscription',
  ])
    expect(classifyMessage(text)).toBe('inbox')
})
it('keeps ambiguous and mixed signals for review', () => {
  for (const text of [
    '',
    'Thanks',
    'Hi there!',
    'Happy birthday! Is the website ready?',
    'My subscription promo code failed',
  ])
    expect(classifyMessage(text)).toBe('review')
})
it('respects explicit rules before automatic sorting', () => {
  expect(classifyMessage('Happy birthday mum!')).toBe('discard')
  expect(classifyMessage('Claim your free prize')).toBe('discard')
  expect(classifyMessage('Happy birthday', 'approve', false)).toBe('inbox')
  expect(classifyMessage('New website', 'exclude')).toBe('discard')
  expect(classifyMessage('New website', undefined, false)).toBe('review')
  expect(classifyMessage('Happy birthday', undefined, false)).toBe('review')
})
it('matches international numbers without guessing a country', () => {
  for (const value of ['+44 7700 900123', '0044 (7700) 900-123', '447700900123'])
    expect(internationalNumber(value)).toBe('447700900123')
  for (const value of ['07700900123', '1234', 'GB.234567', 'abc', '+1234567891234567'])
    expect(internationalNumber(value)).toBe(null)
})
