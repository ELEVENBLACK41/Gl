/** 单元测试直接加载工作区的公开源码入口，避免读到过期构建产物 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

/* 将 path 解析为仓库内的绝对路径，兼容 Windows */
function source(path: string) {
  return fileURLToPath(new URL(path, import.meta.url))
}

export default defineConfig({
  resolve: {
    alias: {
      '@gl/core/schema': source('./packages/core/src/schema/index.ts'),
      '@gl/core': source('./packages/core/src/index.ts'),
      '@gl/nodes/render': source('./packages/nodes/src/render.ts'),
      '@gl/nodes': source('./packages/nodes/src/index.ts'),
      '@gl/architecture/render': source('./packages/architecture/src/render.ts'),
      '@gl/architecture': source('./packages/architecture/src/index.ts'),
    },
  },
  test: { include: ['packages/*/test/**/*.test.{ts,tsx}', 'apps/*/test/**/*.test.{ts,tsx}'] },
})
