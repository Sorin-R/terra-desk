import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  timeout: 45000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:' + (process.env.DESK_PORT ?? '4310'),
    ...(process.platform === 'win32' ? { channel: 'chrome' } : {}),
    headless: true,
  },
})
