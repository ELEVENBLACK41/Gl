/** 在当前构件的渲染边界订阅本体或网格预览，保持其他构件的正式输入稳定 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon, SceneSnapshot } from '@gl/core'
import { type ReactNode, useSyncExternalStore } from 'react'
import type { MeshSelection } from './mesh-picking'

interface MeshDisplay {
  node: SceneSnapshot['nodes'][string]
  /** 草稿中待消失的构件同时退出两侧绘制与拾取，取消后恢复原订阅 */
  hidden?: boolean
  /** 与当前候选配套的平面轮廓，未提供时由构件从候选字段派生 */
  footprint?: FloorPlanPolygon
  mesh?: MeshSelection
  stroke?: string
}

export interface MeshPreviewSource {
  /** 一次编辑中联动的其他节点按原 ID 订阅同一草稿，保留各自的拾取和选中状态 */
  related?: ReadonlyMap<string, MeshPreviewSource>
  subscribe: (notify: () => void) => () => void
  getSnapshot: () => MeshDisplay
}

/** source 由两侧视口共享，children 只绘制本次编辑涉及的节点 */
export function MeshPreview({
  source,
  children,
}: {
  source: MeshPreviewSource
  children: (display: MeshDisplay) => ReactNode
}) {
  const display = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
  return display.hidden ? null : children(display)
}
