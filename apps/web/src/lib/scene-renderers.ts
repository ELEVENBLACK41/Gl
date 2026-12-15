/** 按构件显示贡献组装双视口，数据注册表始终独立于 React */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { wallDisplay } from '@gl/architecture/render'
import { blockDisplay } from '@gl/nodes/render'
import type { PlanNodeRenderer, SceneNodeRenderer } from '@gl/viewer-web'
import { memo } from 'react'
import { sceneDefinitions } from './scene-registry'

const displays = [wallDisplay, blockDisplay]

export const sceneRenderers: ReadonlyMap<string, SceneNodeRenderer> = new Map(
  displays.map(
    /* 按 type 注册一次 Renderer，宿主的正式节点与接角轮廓只在变化时更换引用 */
    ({ type, Renderer }) => [type, memo<SceneNodeRenderer>(Renderer)] as const,
  ),
)

/* 将显示贡献与相应定义中的平面几何配对，保留只提供二维几何的类型 */
function createPlanRenderers(): ReadonlyMap<string, PlanNodeRenderer> {
  const renderers = new Map<string, PlanNodeRenderer>()
  for (const definition of sceneDefinitions) {
    if (!definition.floorplan) continue
    const display = displays.find(
      /* 按已注册的构件类型匹配 */ ({ type }) => type === definition.type,
    )
    renderers.set(definition.type, {
      buildGeometry: definition.floorplan,
      getFill: display && 'getFill' in display ? display.getFill : undefined,
    })
  }
  return renderers
}

export const planRenderers = createPlanRenderers()
