/** 管理绘制工具的取点、光标、取消和各楼层的定格草稿 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { PlanPoint } from '@gl/viewer-web'
import { useEffect, useMemo, useState } from 'react'
import type { PlanToolInput } from '../plan-tool'
import { createDrawToolCursor } from './draw-tool-cursor'

export interface DrawingTool {
  id: string
  gridStep: number
  shape?: 'rectangle'
}

/* 定格时保留点选顺序，四边和尺寸由两端的楼层局部坐标派生 */
interface RectangleDraft {
  first: PlanPoint
  opposite: PlanPoint
}

const emptyRectangles: readonly RectangleDraft[] = []

/* activeLevelId 指定取点和定格的楼层，双视口共用同一份绘制状态 */
export function useNodeDrawing<DrawTool extends DrawingTool>(activeLevelId: string | null) {
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null)
  const [firstCorner, setFirstCorner] = useState<PlanPoint | null>(null)
  const [inputRevision, setInputRevision] = useState(0)
  const [rectangles, setRectangles] = useState<ReadonlyMap<string, readonly RectangleDraft[]>>(
    /* 定格集合随编辑会话创建 */
    () => new Map(),
  )
  const frozenRectangles = (activeLevelId && rectangles.get(activeLevelId)) || emptyRectangles
  const cursor = useMemo(
    /* 每次激活工具使用独立的悬停预览 */
    () => drawTool && createDrawToolCursor(drawTool.gridStep),
    [drawTool],
  )
  useEffect(
    /* 仅当前绘制工具接收自己的网格快捷键 */
    () => cursor?.listenForGridStep(),
    [cursor],
  )

  useEffect(
    /* 绘制工具共用退出键 */
    () => {
      if (!drawTool) return
      const controller = new AbortController()
      window.addEventListener(
        'keydown',
        /* event 提供按键，已由面板处理的 Esc 留给面板 */
        (event) => {
          if (event.key !== 'Escape' || event.repeat || event.defaultPrevented) return
          event.preventDefault()
          if (!firstCorner) {
            setDrawTool(null)
            return
          }
          clearCorners()
          cursor?.onMove(null)
          setInputRevision(
            /* 让两侧释放取消前的按压，避免松手时误取下一次首角 */
            (revision) => revision + 1,
          )
        },
        { signal: controller.signal },
      )
      /* 退出工具或卸载会话时释放监听 */
      return () => controller.abort()
    },
    [drawTool, firstCorner, cursor],
  )

  /* 放弃本次取点，保留各层已定格的矩形 */
  function clearCorners() {
    setFirstCorner(null)
  }

  /* point 是短点击松手时重新吸附的对角，退化时保留首角供修正 */
  function pickRectangleCorner(point: PlanPoint) {
    if (!activeLevelId) return
    if (!firstCorner) {
      setFirstCorner(point)
      return
    }
    if (point[0] === firstCorner[0] || point[1] === firstCorner[1]) return
    const rectangle = { first: firstCorner, opposite: point }
    setRectangles(
      /* 按楼层追加到 previous，定格结果仅随本次编辑会话存活 */
      (previous) => {
        const current = previous.get(activeLevelId) ?? []
        return new Map(previous).set(activeLevelId, [...current, rectangle])
      },
    )
    clearCorners()
  }

  /* 激活 tool 时放弃上一工具的未完成取点 */
  function startDrawing(tool: DrawTool) {
    clearCorners()
    setDrawTool(tool)
  }

  /* 切工具或切层时退出绘制，定格结果随编辑会话保留 */
  function cancelDrawing() {
    clearCorners()
    setDrawTool(null)
  }

  const input: PlanToolInput | null =
    cursor && drawTool
      ? {
          nodeId: `${drawTool.id}:${inputRevision}`,
          inPlan: true,
          inScene: true,
          drawing: true,
          /* 用 view 的局部落点 point 更新共享光标 */
          onMove: ({ point, view }) => cursor.onMove(point, view),
          /* 用 view 的最终落点 point 刷新吸附，再交给当前画法取点 */
          onClick: ({ point, view }) => {
            cursor.onMove(point, view)
            const snapped = cursor.store.getState().point
            if (drawTool.shape === 'rectangle' && snapped) pickRectangleCorner(snapped)
          },
          /* 只清除来自 view 的悬停 */
          onLeave: (view) => cursor.onMove(null, view),
        }
      : null

  return { drawTool, cursor, firstCorner, frozenRectangles, input, startDrawing, cancelDrawing }
}
