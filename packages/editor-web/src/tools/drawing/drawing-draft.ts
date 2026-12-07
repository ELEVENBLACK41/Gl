/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 按画法处理离散取点，保留各楼层定格结果，移动候选仍由共享光标提供 */

import type { PlanPoint } from '@gl/viewer-web'
import { cancelRectangle, emptyRectangleDraft, takeRectanglePoint } from './rectangle-draft'
import { cancelSegment, emptySegmentDraft, takeSegmentPoint } from './segment-draft'

type PolygonError = 'too-few-points' | 'duplicate' | 'overlap' | 'intersection'

export type DrawingRule =
  | { shape: 'rectangle' | 'segment'; invalidHint: string }
  | {
      shape: 'polygon'
      checkPoint: (points: readonly PlanPoint[], point: PlanPoint) => 'append' | 'close' | PolygonError
      invalidHint: Record<PolygonError, string>
    }

interface PolygonDraft {
  readonly points: readonly PlanPoint[]
  readonly error: PolygonError | null
  readonly completed: readonly { levelId: string; points: readonly PlanPoint[] }[]
}

const emptyPolygon: PolygonDraft = { points: [], error: null, completed: [] }

export const emptyDrawingDrafts = {
  rectangle: emptyRectangleDraft,
  segment: emptySegmentDraft,
  polygon: emptyPolygon,
}

type DrawingDrafts = typeof emptyDrawingDrafts

/* 根据 tool 处理本次吸附点 point，定格结果记录 levelId，drafts 中其他画法保持不变 */
export function takeDrawingPoint(
  drafts: DrawingDrafts,
  tool: DrawingRule,
  levelId: string,
  point: PlanPoint,
): DrawingDrafts {
  if (tool.shape !== 'polygon') {
    return tool.shape === 'rectangle'
      ? { ...drafts, rectangle: takeRectanglePoint(drafts.rectangle, levelId, point) }
      : { ...drafts, segment: takeSegmentPoint(drafts.segment, levelId, point) }
  }

  const { points, completed } = drafts.polygon
  const result = tool.checkPoint(points, point)
  if (result === 'append') {
    return { ...drafts, polygon: { points: [...points, point], error: null, completed } }
  }
  if (result === 'close') {
    /* 首点已在点列中，闭合时直接保留原点列 */
    return { ...drafts, polygon: { ...emptyPolygon, completed: [...completed, { levelId, points }] } }
  }
  return { ...drafts, polygon: { points, error: result, completed } }
}

/* 只放弃 drafts 中唯一未完成的绘制，切换画法和楼层时保留全部定格结果 */
export function cancelDrawingDraft(drafts: DrawingDrafts): DrawingDrafts {
  const { rectangle, segment, polygon } = drafts
  if (rectangle.start) return { ...drafts, rectangle: cancelRectangle(rectangle) }
  if (segment.start) return { ...drafts, segment: cancelSegment(segment) }
  if (polygon.points.length) {
    return { ...drafts, polygon: { ...emptyPolygon, completed: polygon.completed } }
  }
  return drafts
}
