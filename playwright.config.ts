/** 仅收集 Web 编辑器的浏览器回归用例 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3197'

export default defineConfig({
  timeout: 90000,
  expect: { timeout: 15000 },
  testDir: './apps/web/e2e',
  testMatch: '**/*.spec.ts',
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'pnpm --filter @gl/web exec next start -p 3197 -H 127.0.0.1',
    url: baseURL,
    timeout: 90000,
  },
})
