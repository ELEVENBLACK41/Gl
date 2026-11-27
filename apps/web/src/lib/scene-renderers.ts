/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { wallDefinition } from '@gl/architecture/definitions'
import { boxDefinition } from '@gl/nodes'
import { BoxRenderer, WallRenderer } from '@gl/nodes/render'
import type { PlanNodeRenderer, SceneNodeRenderer } from '@gl/viewer-web'
import { sceneDefinitions } from './scene-registry'

/* Web 宿主将构件类型与显示组件配对，供各个三维视口使用 */
export const sceneRenderers: ReadonlyMap<string, SceneNodeRenderer> = new Map([
  [wallDefinition.type, WallRenderer],
  [boxDefinition.type, BoxRenderer],
])

/* 从已启用的节点定义收集平面几何，填色由宿主按构件样式提供 */
function createPlanRenderers(): ReadonlyMap<string, PlanNodeRenderer> {
  const renderers = new Map<string, PlanNodeRenderer>()
  for (const definition of sceneDefinitions) {
    if (!definition.floorplan) continue
    renderers.set(definition.type, {
      buildGeometry: definition.floorplan,
      /* Box 沿用 node 的文档颜色，其余构件使用公共主题 */
      getFill(node) {
        return node.type === boxDefinition.type && typeof node.color === 'string'
          ? node.color
          : undefined
      },
    })
  }
  return renderers
}

export const planRenderers = createPlanRenderers()
