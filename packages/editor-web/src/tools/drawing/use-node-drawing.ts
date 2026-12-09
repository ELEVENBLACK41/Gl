/** 管理绘制工具的取点、光标、确认与取消 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import type { PlanPoint } from '@gl/viewer-web'
import { useEffect, useMemo, useState } from 'react'
import type { PlanToolInput } from '../plan-tool'
import { createDrawToolCursor } from './draw-tool-cursor'

export interface DrawingTool {
  id: string
  gridStep: number
  shape?: 'rectangle' | 'line'
}

/* 宿主按 tool 和 levelId 提交起点 first 与最终吸附点 opposite，失败时返回提示 */
export type TwoPointCommit<DrawTool> = (
  tool: DrawTool,
  levelId: string,
  first: PlanPoint,
  opposite: PlanPoint,
) => string | null

/* activeLevelId 指定取点楼层，onCommitTwoPointDrawing 接收双视口共用的两点草稿 */
export function useNodeDrawing<DrawTool extends DrawingTool>(
  activeLevelId: string | null,
  onCommitTwoPointDrawing?: TwoPointCommit<DrawTool>,
) {
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null)
  const [firstCorner, setFirstCorner] = useState<PlanPoint | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [inputRevision, setInputRevision] = useState(0)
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

  /* 结束本次取点，等待新的起点 */
  function clearCorners() {
    setFirstCorner(null)
    setFeedback(null)
  }

  /* point 是本次松手后吸附的落点，第二点成功后重新起笔 */
  function pickDrawingPoint(point: PlanPoint) {
    if (!activeLevelId || !drawTool?.shape) return
    if (!firstCorner) {
      setFirstCorner(point)
      return
    }
    /* 矩形需要宽深均非零，单墙只拒绝重合端点 */
    const sameX = point[0] === firstCorner[0]
    const sameZ = point[1] === firstCorner[1]
    if (drawTool.shape === 'rectangle' ? sameX || sameZ : sameX && sameZ) return
    const error = onCommitTwoPointDrawing?.(drawTool, activeLevelId, firstCorner, point)
    if (error) {
      setFeedback(error)
      return
    }
    clearCorners()
  }

  /* 激活 tool 时放弃上一工具的未完成取点 */
  function startDrawing(tool: DrawTool) {
    clearCorners()
    setDrawTool(tool)
  }

  /* 切工具或切层时退出绘制并清除起点 */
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
          onMove: ({ point, view }) => {
            cursor.onMove(point, view)
            if (feedback) setFeedback(null)
          },
          /* 用 view 的最终落点 point 刷新吸附，再交给当前画法取点 */
          onClick: ({ point, view }) => {
            cursor.onMove(point, view)
            const snapped = cursor.store.getState().point
            if (snapped) pickDrawingPoint(snapped)
          },
          /* 只清除来自 view 的悬停 */
          onLeave: (view) => cursor.onMove(null, view),
        }
      : null

  return { drawTool, cursor, firstCorner, feedback, input, startDrawing, cancelDrawing }
}
