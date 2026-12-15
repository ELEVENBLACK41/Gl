/** 保证三个纯数据入口可在没有 React 和 WebGL 的环境加载 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { expect, test, vi } from 'vitest'

/* 任何纯数据模块求值时触碰显示依赖都会让导入失败 */
vi.mock(
  'react',
  /* 禁止加载 React */ () => {
    throw new Error('数据入口加载了 React')
  },
)
vi.mock(
  'react/jsx-runtime',
  /* 禁止加载 JSX */ () => {
    throw new Error('数据入口加载了 JSX')
  },
)
vi.mock(
  'three',
  /* 禁止加载三维渲染 */ () => {
    throw new Error('数据入口加载了 Three.js')
  },
)
vi.mock(
  '@react-three/fiber',
  /* 禁止加载 R3F */ () => {
    throw new Error('数据入口加载了 R3F')
  },
)

/* 单独加载实际公开入口，防止注册表通过间接依赖引入显示组件 */
test('核心、基础节点与建筑领域保持独立的数据入口', async () => {
  const [core, nodes, architecture] = await Promise.all([
    import('@gl/core'),
    import('@gl/nodes'),
    import('@gl/architecture'),
  ])
  expect(core.createSceneStore).toBeTypeOf('function')
  expect(nodes.blockDefinition.schema).toBe(nodes.BlockNodeSchema)
  expect(architecture.wallDefinition.schema).toBe(architecture.WallNodeSchema)
})
