/** 公开通用构件的三维渲染器 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

/* 集中导出构件的三维显示组件，供宿主按节点类型注册 */
import type { SceneSnapshot } from '@gl/core'
import { boxDefinition } from './box/definition.js'
import { BoxRenderer } from './box/render.js'

export { BoxRenderer }
export const boxDisplay = {
  type: boxDefinition.type,
  Renderer: BoxRenderer,
  /* 从已校验的 node 读取 Box 自身的二维填色 */
  getFill(node: SceneSnapshot['nodes'][string]) {
    return typeof node.color === 'string' ? node.color : undefined
  },
}
