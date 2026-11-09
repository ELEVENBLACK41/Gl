/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

import { PlanDragHandle, PlanOverlay, type PlanPoint, PlanSurface } from '@gl/viewer-web'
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
  const gesture = useRef<BoundaryGesture | null>(null)

  /* 为 view 中的第 index 个角点锁定同一个场地手势 */
  function startCorner(view: BoundaryView, index: number) {
    if (gesture.current || !boundary?.[index]) return false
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

  return { draft, startCorner, updateCorner, finishDrag }
}

export type SiteBoundaryDrag = ReturnType<typeof useSiteBoundaryDrag>

/* 从 points 按闭合边序计算标注的中点与米制长度 */
export function getBoundaryMeasurements(points: readonly PlanPoint[]) {
  return points.flatMap(
    /* 将当前的 [x, z] 与下一顶点组成一条边 */
    ([x, z], index) => {
      const next = points[(index + 1) % points.length]
      if (!next) return []
      const [nextX, nextZ] = next
      const center: PlanPoint = [(x + nextX) / 2, (z + nextZ) / 2]
      return { center, length: Math.hypot(nextX - x, nextZ - z) }
    },
  )
}

/* 用 boundary 和 drag 绘制三维手柄、边长和非法轮廓 */
export function SiteBoundaryEditor({
  boundary,
  drag: { draft, startCorner, updateCorner, finishDrag },
}: {
  boundary: readonly PlanPoint[]
  drag: SiteBoundaryDrag
}) {
  const points = draft?.points ?? boundary

  return (
    <>
      {/* 非法草稿仅显示红色轮廓，由宿主继续绘制正式场地 */}
      {draft && !draft.valid && <PlanSurface points={draft.points} edgeColor="#ad423e" />}
      {points.map(
        /* 按固定角点顺序绑定手柄，草稿位置变化时保持同一个输入元素 */
        (point, index) => (
          <PlanDragHandle
            key={`corner-${index}`}
            point={point}
            label={`拖动场地角点 ${index + 1}`}
            disabled={draft !== null && (draft.view !== '3d' || draft.index !== index)}
            onStart={
              /* 由三维视口开始移动该角点 */
              () => startCorner('3d', index)
            }
            onMove={updateCorner}
            onEnd={finishDrag}
          />
        ),
      )}
      {draft &&
        getBoundaryMeasurements(draft.points).map(
          /* 在 center 显示对应边的长度 */
          ({ center, length }, index) => (
            <PlanOverlay key={`edge-${index}`} point={center}>
              <span className="rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none">
                {length.toFixed(2)} m
              </span>
            </PlanOverlay>
          ),
        )}
    </>
  )
}
