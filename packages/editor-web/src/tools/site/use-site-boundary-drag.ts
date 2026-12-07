/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 管理双视口共享的场地选边、拖动草稿、边长和确认行为 */

import type { PlanPoint } from '@gl/viewer-web'
import { useRef, useState } from 'react'

type BoundaryView = '2d' | '3d'
type BoundaryHandleKind = 'corner' | 'midpoint'

export const SITE_MIDPOINT_DRAG_PIXELS = 4

export interface BoundaryDraft {
  view: BoundaryView
  kind: BoundaryHandleKind
  index: number
  edgeIndex: number
  points: readonly PlanPoint[]
  valid: boolean
}

interface BoundaryGesture {
  boundary: readonly PlanPoint[]
  initialDraft: BoundaryDraft
  cancelPointerDrag: () => void
}

export interface BoundaryHandle {
  kind: BoundaryHandleKind
  index: number
  edgeIndex: number
  point: PlanPoint
}

/* 以 boundary 为基准，将 index 对应的角点替换为 point */
function moveCorner(boundary: readonly PlanPoint[], index: number, point: PlanPoint) {
  const candidate = [...boundary]
  candidate[index] = point
  return candidate
}

/*
 * 从 boundary 创建两侧共用的拖动草稿，isBoundaryValid 校验候选点列
 * onCommit 将确认的轮廓和手势开始时的正式点列交给宿主，返回是否提交成功
 * enabled 指定场地编辑是否可以接收输入，onSelectBoundary 通知宿主退出构件选择
 */
export function useSiteBoundaryDrag(
  boundary: readonly PlanPoint[] | undefined,
  isBoundaryValid: (points: readonly PlanPoint[]) => boolean,
  onCommit: (points: readonly PlanPoint[], previousBoundary: readonly PlanPoint[]) => boolean,
  enabled = true,
  onSelectBoundary?: () => void,
) {
  const [draft, setDraft] = useState<BoundaryDraft | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null)
  const [hoveredEdge, setHoveredEdge] = useState<{ view: BoundaryView; index: number } | null>(null)
  const gesture = useRef<BoundaryGesture | null>(null)
  const edges = getBoundaryMeasurements(draft?.points ?? boundary ?? [])

  /* 记录边界 index，显式选边和手柄接管共用选择互斥规则 */
  function updateSelectedEdge(index: number | null) {
    if (index !== null) onSelectBoundary?.()
    setSelectedEdge(index)
  }

  /* 以 index 同步两侧的选中边，传 null 时清选 */
  function selectEdge(index: number | null) {
    if (!enabled || gesture.current || (index !== null && !boundary?.[index])) return
    updateSelectedEdge(index)
    if (index === null) setHoveredEdge(null)
  }

  /* 记录 view 命中的 index，hovered 为 false 时只清理对应的边，null 清理当前视口 */
  function setEdgeHover(view: BoundaryView, index: number | null, hovered = true) {
    if (gesture.current || (!enabled && index !== null && hovered)) return
    setHoveredEdge(
      /* 使用 current 确认离开的边，避免相邻命中区域覆盖新的悬停 */
      (current) => {
        if (index === null || !hovered) {
          return current?.view === view && (index === null || current.index === index)
            ? null
            : current
        }
        return current?.view === view && current.index === index ? current : { view, index }
      },
    )
  }

  /* view 优先显示自己的悬停边，移出后回到双视口共享的选中边 */
  function getActiveEdge(view: BoundaryView) {
    if (!enabled) return null
    return hoveredEdge?.view === view ? hoveredEdge.index : selectedEdge
  }

  /* 保存 previousBoundary、initialDraft 和释放捕获的 cancelPointerDrag，直到手势结束 */
  function beginGesture(
    previousBoundary: readonly PlanPoint[],
    initialDraft: BoundaryDraft,
    cancelPointerDrag: () => void,
  ) {
    gesture.current = { boundary: previousBoundary, initialDraft, cancelPointerDrag }
    updateSelectedEdge(initialDraft.edgeIndex)
    setDraft(initialDraft)
    return true
  }

  /* 为 view 中第 index 个角点锁定手势，cancelPointerDrag 释放该视口的捕获 */
  function startCorner(view: BoundaryView, index: number, cancelPointerDrag: () => void) {
    const edgeIndex = getActiveEdge(view)
    if (gesture.current || !boundary?.[index] || edgeIndex === null) return false
    if (index !== edgeIndex && index !== (edgeIndex + 1) % boundary.length) return false
    return beginGesture(
      boundary,
      { view, kind: 'corner', index, edgeIndex, points: boundary, valid: true },
      cancelPointerDrag,
    )
  }

  /* 在 view 命中的 edgeIndex 后插入中点，cancelPointerDrag 释放该视口的捕获 */
  function startMidpoint(view: BoundaryView, edgeIndex: number, cancelPointerDrag: () => void) {
    const edge = edges[edgeIndex]
    if (gesture.current || !boundary || !edge || edgeIndex !== getActiveEdge(view)) return false
    const index = edgeIndex + 1
    const points = [...boundary.slice(0, index), edge.center, ...boundary.slice(index)]
    return beginGesture(
      boundary,
      { view, kind: 'midpoint', index, edgeIndex, points, valid: true },
      cancelPointerDrag,
    )
  }

  /* 结束当前场地手势并清空两侧的场地选边与悬停 */
  function resetBoundaryInteraction() {
    gesture.current?.cancelPointerDrag()
    setSelectedEdge(null)
    setHoveredEdge(null)
  }

  /* 用 point 更新当前角点并发布给两侧预览，新插入的顶点走同一条路径 */
  function updateCorner(point: PlanPoint) {
    const initial = gesture.current?.initialDraft
    if (!initial) return
    const points = moveCorner(initial.points, initial.index, point)
    setDraft({
      ...initial,
      points,
      valid: isBoundaryValid(points),
    })
  }

  /* 用最终的 point 结束手势，取消或非法时只清理草稿 */
  function finishDrag(point: PlanPoint | null) {
    const active = gesture.current
    if (!active) return
    gesture.current = null
    setDraft(null)
    setHoveredEdge(null)
    if (!point) return
    const initial = active.initialDraft
    const original = initial.points[initial.index]!
    if (point[0] === original[0] && point[1] === original[1]) return
    const candidate = moveCorner(initial.points, initial.index, point)
    if (
      isBoundaryValid(candidate) &&
      onCommit(candidate, active.boundary) &&
      initial.kind === 'midpoint'
    ) {
      setSelectedEdge(null)
    }
  }

  /* 为 view 派生高亮边和手柄，插点后继续用原边序号标识捕获指针的中点手柄 */
  function getViewState(view: BoundaryView): {
    highlightedEdges: number[]
    handles: BoundaryHandle[]
  } {
    if (draft) {
      const point = draft.points[draft.index]!
      const index = draft.kind === 'midpoint' ? draft.edgeIndex : draft.index
      return {
        highlightedEdges: [(draft.index - 1 + edges.length) % edges.length, draft.index],
        handles: [{ kind: draft.kind, index, edgeIndex: draft.edgeIndex, point }],
      }
    }

    const edgeIndex = getActiveEdge(view)
    const edge = edgeIndex === null ? undefined : edges[edgeIndex]
    if (!edge) return { highlightedEdges: [], handles: [] }
    return {
      highlightedEdges: [edge.index],
      handles: [
        { kind: 'corner', index: edge.index, edgeIndex: edge.index, point: edge.start },
        {
          kind: 'corner',
          index: (edge.index + 1) % edges.length,
          edgeIndex: edge.index,
          point: edge.end,
        },
        { kind: 'midpoint', index: edge.index, edgeIndex: edge.index, point: edge.center },
      ],
    }
  }

  return {
    draft,
    edges,
    selectedEdge,
    getViewState,
    selectEdge,
    setEdgeHover,
    startCorner,
    startMidpoint,
    updateCorner,
    finishDrag,
    resetBoundaryInteraction,
  }
}

export type SiteBoundaryDrag = ReturnType<typeof useSiteBoundaryDrag>

/* 从 points 派生闭合边序、端点、中点与米制长度 */
function getBoundaryMeasurements(points: readonly PlanPoint[]) {
  return points.map(
    /* 将当前的 [x, z] 与下一顶点组成一条边 */
    (start, index) => {
      const end = points[(index + 1) % points.length]!
      const [x, z] = start
      const [nextX, nextZ] = end
      const center: PlanPoint = [(x + nextX) / 2, (z + nextZ) / 2]
      return { index, start, end, center, length: Math.hypot(nextX - x, nextZ - z) }
    },
  )
}
