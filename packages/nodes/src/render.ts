/** 公开通用构件的三维渲染器 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

/* 集中导出构件的三维显示组件，供宿主按节点类型注册 */
import type { SceneSnapshot } from '@gl/core'
import { blockDefinition } from './block/definition.js'
import { BlockRenderer } from './block/render.js'

export { getBlockPlanEdges } from './block/plan.js'
export { BlockRenderer }
export const blockDisplay = {
  type: blockDefinition.type,
  Renderer: BlockRenderer,
  /* 从已校验的 node 读取 Block 自身的二维填色 */
  getFill(node: SceneSnapshot['nodes'][string]) {
    return typeof node.color === 'string' ? node.color : undefined
  },
}
