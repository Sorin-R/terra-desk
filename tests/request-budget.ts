import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

// Keep long disposable scenarios inside the same limits as every real client.
export async function waitForBudget(
  page: Page,
  minimum = 105,
  path: '/' | '/v1/cases' = '/v1/cases',
) {
  const response = await page.request.get(path)
  expect(response.status()).toBe(200)
  const headers = response.headers()
  const remaining = Number(headers['x-ratelimit-remaining'])
  const reset = Number(headers['x-ratelimit-reset'])
  if (remaining < minimum && reset >= 0 && reset <= 60)
    await new Promise(resolve => setTimeout(resolve, (reset + 1) * 1000))
}
