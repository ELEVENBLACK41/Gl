/** 按构件显示贡献组装双视口，数据注册表始终独立于 React */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { getRoomMeasurements } from '@gl/architecture'
import { type RoomLabel, roomDisplay, wallDisplay } from '@gl/architecture/render'
import type { FloorPlanPolygon } from '@gl/core'
import { blockDisplay } from '@gl/nodes/render'
import type { PlanNodeRenderer, SceneNodeRenderer } from '@gl/viewer-web'
import { type ComponentProps, createElement, memo } from 'react'
import { type InspectNode, inspectBlock, inspectWall } from './node-inspection'
import { inspectRoom } from './room-inspection'
import type { getSceneLevels } from './scene-levels'
import { sceneDefinitions } from './scene-registry'

interface NodeDisplay {
  type: string
  Renderer?: SceneNodeRenderer
  plan?: PlanNodeRenderer
  getFill?: PlanNodeRenderer['getFill']
  inspect?: InspectNode
}

/** props 沿用 Block 的拾取和网格编辑，宿主配对建筑受光与通用构件渲染器 */
function RoomBlockRenderer(props: ComponentProps<typeof blockDisplay.Renderer>) {
  const prepareSurface = roomDisplay.useBlockSurface(props.node)
  /** 原渲染器继续管理几何和材质生命周期 */
  return createElement(blockDisplay.Renderer, { ...props, prepareSurface })
}

const displays: NodeDisplay[] = [
  { ...roomDisplay, inspect: inspectRoom },
  { ...wallDisplay, inspect: inspectWall },
  { ...blockDisplay, Renderer: RoomBlockRenderer, inspect: inspectBlock },
]

/** 根据正式 node 查找可选的属性贡献，levels 与该节点来自同一快照，operations 负责确认编辑 */
export const inspectNode: InspectNode = (node, levels, operations) => {
  const display = displays.find(/** type 对应构件定义 */ ({ type }) => type === node.type)
  return display?.inspect?.(node, levels, operations)
}

export const sceneRenderers: ReadonlyMap<string, SceneNodeRenderer> = new Map(
  displays.flatMap(
    /** 按 type 注册一次 Renderer，仅提供平面显示或属性的构件不创建三维实例 */
    ({ type, Renderer }) => (Renderer ? [[type, memo<SceneNodeRenderer>(Renderer)] as const] : []),
  ),
)

/** 将显示贡献与相应定义中的平面几何配对，允许显式注册只依赖宿主轮廓的底图 */
function createPlanRenderers(): ReadonlyMap<string, PlanNodeRenderer> {
  const renderers = new Map<string, PlanNodeRenderer>()
  for (const definition of sceneDefinitions) {
    const display = displays.find(
      /* 按已注册的构件类型匹配 */ ({ type }) => type === definition.type,
    )
    if (display?.plan) {
      renderers.set(definition.type, display.plan)
      continue
    }
    if (!definition.floorplan) continue
    renderers.set(definition.type, {
      buildGeometry: definition.floorplan,
      getFill: display?.getFill,
    })
  }
  return renderers
}

export const planRenderers = createPlanRenderers()

/** levels 只读正式快照，所有可见层共用已求解的净区和灯位，只给活动层显示标签 */
export function getRoomDisplay(levels: ReturnType<typeof getSceneLevels>) {
  const { activeLevelId, levelLayers, footprints, snapshot } = levels
  let plans: Map<string, FloorPlanPolygon> | undefined
  const receivers = roomDisplay.createLightReceivers()
  const labels: RoomLabel[] = []
  for (const layer of levelLayers) {
    const measurements = getRoomMeasurements(layer.nodes)
    receivers.addLevel(layer.nodes, measurements, snapshot)
    for (const [id, measurement] of measurements) {
      plans ??= new Map(footprints)
      plans.set(id, measurement.footprint)
      if (layer.id === activeLevelId) labels.push(roomDisplay.label(snapshot.nodes[id]!, measurement))
    }
  }
  return { displayFootprints: plans ?? footprints, labels, lightAnchors: receivers.lightAnchors, receivers }
}
