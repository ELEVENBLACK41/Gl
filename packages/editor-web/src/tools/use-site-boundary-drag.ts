/* 最后修改时间：2026-11-10；Edit By 性感蟑螂-Sliye */

import type { PlanPoint } from '@gl/viewer-web'
import { useRef, useState } from 'react'

type BoundaryView = '2d' | '3d'

export interface BoundaryDraft {
  view: BoundaryView
  index: number
  points: readonly PlanPoint[]
  valid: boolean
}

interface BoundaryGesture {
  view: BoundaryView
  index: number
  boundary: readonly PlanPoint[]
}

/* 以 boundary 为基准，将 index 对应的角点替换为 point */
function moveCorner(boundary: readonly PlanPoint[], index: number, point: PlanPoint) {
  const candidate = [...boundary]
  candidate[index] = point
  return candidate
}

/*
 * 从 boundary 创建两侧共用的拖动草稿，isBoundaryValid 校验候选点列
 * onCommit 将确认的轮廓交给宿主提交
 */
export function useSiteBoundaryDrag(
  boundary: readonly PlanPoint[] | undefined,
  isBoundaryValid: (points: readonly PlanPoint[]) => boolean,
  onCommit: (points: readonly PlanPoint[]) => void,
) {
  const [draft, setDraft] = useState<BoundaryDraft | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null)
  const gesture = useRef<BoundaryGesture | null>(null)
  const selectedCorners =
    selectedEdge !== null && boundary?.[selectedEdge]
      ? [selectedEdge, (selectedEdge + 1) % boundary.length]
      : []

  /* 以 index 同步两侧的选中边，传 null 时清选 */
  function selectEdge(index: number | null) {
    if (gesture.current || (index !== null && !boundary?.[index])) return
    setSelectedEdge(index)
  }

  /* 为 view 中的第 index 个角点锁定同一个场地手势 */
  function startCorner(view: BoundaryView, index: number) {
    if (gesture.current || !boundary?.[index] || !selectedCorners.includes(index)) return false
    gesture.current = { view, index, boundary }
    setDraft({ view, index, points: boundary, valid: true })
    return true
  }

  /* 用 point 更新当前角点并发布给两侧预览 */
  function updateCorner(point: PlanPoint) {
    const active = gesture.current
    if (!active) return
    const points = moveCorner(active.boundary, active.index, point)
    setDraft({
      view: active.view,
      index: active.index,
      points,
      valid: isBoundaryValid(points),
    })
  }

  /* 用最终的 point 结束手势，取消或非法时只清理草稿 */
  function finishDrag(point: PlanPoint | null) {
    const active = gesture.current
    gesture.current = null
    setDraft(null)
    if (!active || !point) return
    const original = active.boundary[active.index]
    if (point[0] === original?.[0] && point[1] === original[1]) return
    const candidate = moveCorner(active.boundary, active.index, point)
    if (isBoundaryValid(candidate)) onCommit(candidate)
  }

  const edges = getBoundaryMeasurements(draft?.points ?? boundary ?? [])

  return {
    draft,
    edges,
    selectedEdge,
    selectedCorners,
    selectEdge,
    startCorner,
    updateCorner,
    finishDrag,
  }
}

export type SiteBoundaryDrag = ReturnType<typeof useSiteBoundaryDrag>

/* 从 points 派生闭合边序、端点、中点与米制长度 */
function getBoundaryMeasurements(points: readonly PlanPoint[]) {
  return points.flatMap(
    /* 将当前的 [x, z] 与下一顶点组成一条边 */
    (start, index) => {
      const end = points[(index + 1) % points.length]
      if (!end) return []
      const [x, z] = start
      const [nextX, nextZ] = end
      const center: PlanPoint = [(x + nextX) / 2, (z + nextZ) / 2]
      return { index, start, end, center, length: Math.hypot(nextX - x, nextZ - z) }
    },
  )
}
