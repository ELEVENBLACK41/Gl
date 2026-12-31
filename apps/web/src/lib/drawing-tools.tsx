/** 组装 Web 宿主的绘制工具、卡片外观和预览组件 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  buildPolygonWallSegments,
  buildRectangleWallSegments,
  createWallPolygonChanges,
  type WallSegment,
} from '@gl/architecture'
import { WallPreview } from '@gl/architecture/render'
import type { DrawingCandidate } from '@gl/editor-web'
import type { PlanPoint } from '@gl/viewer-web'
import type { ReactNode } from 'react'

interface WallPreviewProps {
  first: PlanPoint
  vertices?: readonly PlanPoint[]
  candidate?: DrawingCandidate
  opposite: PlanPoint
  height: number
  view: '2d' | '3d'
  color: string
  renderMeasurements?: (segment: WallSegment, adjacent?: WallSegment) => ReactNode
  renderGuides?: (start: PlanPoint, end?: PlanPoint) => ReactNode
}

/* first 与 opposite 来自取点会话，其余显示参数交给共享墙段预览 */
function RectangleWallPreview({
  first,
  opposite,
  candidate,
  renderMeasurements,
  ...display
}: WallPreviewProps) {
  const segments = buildRectangleWallSegments(first, opposite)
  return (
    <>
      {/* 只预览待建边，宽深量测仍使用完整矩形 */}
      <WallPreview
        segments={candidate?.kind === 'close' && candidate.segments ? candidate.segments : segments}
        {...display}
      />
      {/* 首角相邻两边远离活动光标，沿用矩形固定绕向 */}
      {segments[0] && segments[3] && renderMeasurements?.(segments[0], segments[3])}
    </>
  )
}

export const rectangleTool = {
  id: 'wall.rectangle', //工具ID
  shape: 'rectangle', //自己绘制的形状
  label: 'Rectangle',
  gridStep: 0.25, // 网格吸附的默认步长
  Preview: RectangleWallPreview, // 预览组件
  createNodes: createWallPolygonChanges,
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="m2 8 7-5 13 3-6 6Zm4-1 10 2.5 2.4-2.3L9.6 5Z" />
      <path d="m2 9 14 4v7L2 16Z" opacity=".8" />
      <path d="m17 13 5-5v7l-5 5Z" opacity=".6" />
    </svg>
  ),
} as const

/* first 和 opposite 分别为单墙起点与实时吸附终点，display 沿用楼层高度和视口配色 */
function SingleWallPreview({
  candidate,
  first,
  opposite,
  renderMeasurements,
  renderGuides,
  ...display
}: WallPreviewProps) {
  const segment = { start: first, end: opposite }
  return (
    <>
      {renderGuides?.(first, opposite)}
      {/* 单段与矩形共用墙体预览 */}
      <WallPreview segments={[segment]} outlines={candidate?.kind === 'close' ? candidate.outlines : undefined} {...display} />
      {renderMeasurements?.(segment)}
    </>
  )
}

export const wallTool = {
  id: 'wall.line',
  shape: 'line',
  label: 'Wall',
  gridStep: 0.25,
  Preview: SingleWallPreview,
  createNodes: createWallPolygonChanges,
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m2 10 16-8 4 2-16 8Z" />
      <path d="m2 11 3.5 1.75V22L2 20.25Z" opacity=".6" />
      <path d="M6.5 12.75 22 5v9.25L6.5 22Z" opacity=".8" />
    </svg>
  ),
} as const

/* vertices 为固定点列，opposite 为候选终点，合法时才显示正在追加或闭合的边 */
function PolygonWallPreview({
  first,
  vertices = [first],
  opposite,
  candidate,
  renderMeasurements,
  renderGuides,
  ...display
}: WallPreviewProps) {
  const points =
    candidate?.kind === 'append' || candidate?.kind === 'borrowed-close'
      ? [...vertices, opposite]
      : vertices
  const segments =
    candidate && 'segments' in candidate && candidate.segments
      ? candidate.segments
      : buildPolygonWallSegments(points, candidate?.kind === 'close')
  const active = candidate && candidate.kind !== 'invalid' && segments.at(-1)
  return (
    <>
      {renderGuides?.(vertices.at(-1) ?? first, active ? active.end : undefined)}
      {/* 借弧闭合时两侧预览复用正式接角，开放折线继续显示已有段 */}
      <WallPreview segments={segments} outlines={candidate?.kind === 'close' ? candidate.outlines : undefined} {...display} />
      {active && renderMeasurements?.(active)}
    </>
  )
}

export const polygonTool = {
  id: 'wall.polygon',
  shape: 'polygon',
  label: 'Polygon',
  gridStep: 0.25,
  Preview: PolygonWallPreview,
  createNodes: createWallPolygonChanges,
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M3 7 13 2l8 5-2 12-10 3-7-6Zm3 2-1 6 5 4 6-2 2-8-5-4Z" />
    </svg>
  ),
} as const

export const drawingTools = [rectangleTool, polygonTool, wallTool] as const
export type DrawTool = (typeof drawingTools)[number]
