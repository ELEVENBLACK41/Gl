/** 管理绘制工具的取点、光标、确认与取消 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import type { PlanPoint } from '@gl/viewer-web'
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useState } from 'react'
import type { PlanToolInput } from '../plan-tool'
import { createDrawToolCursor, type DrawingBody, type DrawingEndpoint } from './draw-tool-cursor'
import type { DrawingSegment } from './drawing-measurements'

export interface DrawingTool {
  id: string
  gridStep: number
  shape?: 'rectangle' | 'line' | 'polygon'
}

/* 以当前楼层的墙网解析 points 与候选 point 的取点结果 */
export type PolygonPointValidator = (
  points: readonly PlanPoint[],
  point: PlanPoint,
  shape?: DrawingTool['shape'],
) =>
  | { kind: 'append'; warning?: string }
  | { kind: 'close' | 'borrowed-close'; segments?: readonly DrawingSegment[]; outlines?: readonly (readonly PlanPoint[])[] }
  | { kind: 'split-close'; segments: readonly DrawingSegment[] }
  | { kind: 'invalid'; reason: string }

/* 宿主按 tool 和 levelId 提交起点 first 与最终吸附点 opposite，失败时返回提示 */
export type TwoPointCommit<DrawTool> = (
  tool: DrawTool,
  levelId: string,
  first: PlanPoint,
  opposite: PlanPoint,
) => string | null

/* 以最新场景复核 levelId 中 points 与最终落点 point，再提交新墙 */
export type PolygonCommit = (
  levelId: string,
  points: readonly PlanPoint[],
  point: PlanPoint,
) => string | null

export type DrawingCandidate = ReturnType<PolygonPointValidator>

const emptyEndpoints: readonly DrawingEndpoint[] = []
const emptyVertices: readonly PlanPoint[] = []

/* activeLevelId 指定取点楼层，两个提交回调接收各自完成的草稿 */
export function useNodeDrawing<DrawTool extends DrawingTool>(
  activeLevelId: string | null,
  onCommitTwoPointDrawing?: TwoPointCommit<DrawTool>,
  onCommitPolygon?: PolygonCommit,
  validatePolygonPoint?: PolygonPointValidator,
  wallEndpoints: readonly DrawingEndpoint[] = emptyEndpoints,
  wallBodies?: ReadonlyMap<string, DrawingBody>,
) {
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null)
  const [vertices, setVertices] = useState<readonly PlanPoint[]>(emptyVertices)
  const firstCorner = vertices[0] ?? null
  const [feedback, setFeedback] = useState<string | null>(null)
  const [inputRevision, setInputRevision] = useState(0)
  const cursor = useMemo(
    /* 每次激活工具使用独立的悬停预览 */
    () => drawTool && createDrawToolCursor(drawTool.gridStep, drawTool.shape === 'polygon'),
    [drawTool],
  )
  const targets = useMemo(
    /** 只有单墙支持接入曲线，多边形和矩形继续使用直线目标 */
    () => {
      if (!drawTool || !wallBodies || drawTool.shape === 'line') return wallBodies
      return new Map([...wallBodies].filter(/** 排除自定义路径 */ ([, body]) => !body.path))
    },
    [drawTool, wallBodies],
  )
  useLayoutEffect(
    /* 只更新快照候选，已经确认的顶点保持原坐标 */
    () => {
      const enabled = drawTool?.shape !== undefined
      cursor?.setTargets(
        enabled ? wallEndpoints : emptyEndpoints,
        drawTool?.shape === 'polygon' && vertices.length >= 3
          ? (firstCorner ?? undefined)
          : undefined,
        enabled ? targets : undefined,
        vertices[1],
        firstCorner && validatePolygonPoint
          ? /* 用共享点列和已吸附的 point 生成一次判定，供两个视口订阅 */
            (point) => validatePolygonPoint(vertices, point, drawTool?.shape)
          : undefined,
      )
    },
    [cursor, drawTool, wallEndpoints, targets, firstCorner, vertices, validatePolygonPoint],
  )
  const onEscape = useEffectEvent(
    /* 有取点时先丢弃草稿，再次按下才退出绘制工具 */
    () => {
      if (!firstCorner) return cancelDrawing()
      clearCorners()
      setInputRevision(
        /* 让两侧释放取消前的按压，避免松手时误取下一次首角 */
        (revision) => revision + 1,
      )
    },
  )
  useEffect(
    /* 同一次订阅处理当前绘制工具的格距和退出键 */
    () => cursor?.listenForGridStep(onEscape),
    [cursor],
  )

  /* 结束本次取点，等待新的起点 */
  function clearCorners() {
    cursor?.onMove(null)
    setVertices(emptyVertices)
    setFeedback(null)
  }

  /* point 是本次松手后吸附的落点，第二点成功后重新起笔 */
  function pickDrawingPoint(point: PlanPoint) {
    if (!activeLevelId || !drawTool?.shape) return
    if (!firstCorner) {
      setVertices([point])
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

  /* point 是当前网格落点，合法时追加顶点或一次提交整个闭环 */
  function pickPolygonPoint(point: PlanPoint) {
    if (!activeLevelId || !validatePolygonPoint) return
    const result = validatePolygonPoint(vertices, point)
    if (result.kind === 'invalid') {
      cursor?.store.setState({ error: result.reason })
    } else if (result.kind === 'append') {
      setVertices([...vertices, point])
      cursor?.store.setState({ error: null })
    } else if (onCommitPolygon) {
      const error = onCommitPolygon(activeLevelId, vertices, point)
      if (error) cursor?.store.setState({ error })
      else clearCorners()
    }
  }

  /* 会话结束旧操作后激活 tool */
  function startDrawing(tool: DrawTool) {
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
          onMove: ({ point, view, screenDistance }) => {
            cursor.onMove(point, view, screenDistance)
            if (feedback) setFeedback(null)
          },
          /* 用 view 的最终落点 point 刷新吸附，再交给当前画法取点 */
          onClick: ({ point, view, screenDistance }) => {
            cursor.onMove(point, view, screenDistance)
            const snapped = cursor.store.getState().point
            if (!snapped) return
            if (drawTool.shape === 'polygon') pickPolygonPoint(snapped)
            else pickDrawingPoint(snapped)
          },
          /* 只清除来自 view 的悬停 */
          onLeave: (view) => cursor.onMove(null, view),
        }
      : null

  return { drawTool, cursor, firstCorner, vertices, feedback, input, startDrawing, cancelDrawing }
}
