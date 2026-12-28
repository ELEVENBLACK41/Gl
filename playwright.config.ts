/** 仅收集 Web 编辑器的浏览器回归用例 */
/* 最后修改时间：2026-12-28；Edit By 性感蟑螂-Sliye */

import { defineConfig } from '@playwright/test'

const port = 3223
const baseURL = `http://127.0.0.1:${port}`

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
    command: `pnpm --filter @gl/web exec next start -p ${port} -H 127.0.0.1`,
    /* 本地复用手动验收的编辑器，持续集成使用本次构建 */
    reuseExistingServer: !process.env.CI,
    url: baseURL,
    timeout: 90000,
  },
})
