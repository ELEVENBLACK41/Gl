/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 管理同一编辑会话中工作面工具的切换、取消和双视口输入归属
 *  统一激活，取消，输入分发以及反馈
 *  工具管理中心
 */

import type { PlanNodeRenderer, PlanReference, SceneNodeRenderer } from '@gl/viewer-web'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { createDrawToolCursor } from './drawing/draw-tool-cursor'
import {
  cancelDrawingDraft,
  type DrawingRule,
  emptyDrawingDrafts,
  takeDrawingPoint,
} from './drawing/drawing-draft'
import { useNodePlacement } from './placement/use-node-placement'
import { createPlanToolPointers } from './plan-tool'

interface ToolViewports {
  reference: PlanReference
  planRenderers: ReadonlyMap<string, PlanNodeRenderer>
  sceneRenderers: ReadonlyMap<string, SceneNodeRenderer>
}

/*
 * reference 提供楼层参考面，planRenderers 和 sceneRenderers 决定各侧的摆放预览能力
 * placementArgs 沿用摆放工具的提交、校验和节点注册入口，绘制描述由宿主提供
 * 
 * DrawTool 由宿主提供绘制方式、网格精度和各取点阶段的提示
 */
export function useToolSession<
  DrawTool extends DrawingRule & {
    id: string
    gridStep: number
    hint: string
    endHint: string
  },
>(
  { reference, planRenderers, sceneRenderers }: ToolViewports,
  ...placementArgs: Parameters<typeof useNodePlacement>
) {
  // 摆放工具
  const placement = useNodePlacement(...placementArgs)
  /* 绘制工具 */
  const [drawing, setDrawing] = useState<{
    tool: DrawTool
    levelId: string
    revision: number
    cursor: ReturnType<typeof createDrawToolCursor>
  } | null>(null)
  const drawTool = drawing?.tool ?? null
  const [drafts, setDrafts] = useState(emptyDrawingDrafts)
  const { rectangle, segment, polygon } = drafts
  const hasPoints = drawTool?.shape === 'polygon'
    ? polygon.points.length > 0
    : !!drawTool && drafts[drawTool.shape].start !== null
  const cursor = drawing?.cursor ?? null
  const gridStep = useSyncExternalStore(
    /* 工具未激活时无需订阅，step 相同时 React 跳过更新 */
    (notify) => cursor?.store.subscribe(notify) ?? (() => {}),
    /* 光标连续移动时，宿主只读取当前格距 */
    () => cursor?.store.getState().step,
    /* 服务端初始没有绘制会话 */
    () => undefined,
  )
  useEffect(
    /* 仅当前绘制工具接收自己的网格快捷键 */
    () => cursor?.listenForGridStep(),
    [cursor],
  )

  useEffect(
    /* 绘制工具共用退出键 */
    () => {
      if (!drawing) return
      const controller = new AbortController()
      window.addEventListener(
        'keydown',
        /* event 提供按键，已由面板处理的 Esc 留给面板 */
        (event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return
          if (!hasPoints) {
            setDrawing(null)
            return
          }
          /* 更换手势标识，让两侧丢弃取消前的按压，保留当前网格精度 */
          drawing.cursor.onMove(null)
          setDrafts(cancelDrawingDraft)
          setDrawing({ ...drawing, revision: drawing.revision + 1 })
        },
        { signal: controller.signal },
      )
      /* 退出工具或卸载会话时释放监听 */
      return () => controller.abort()
    },
    [drawing, hasPoints],
  )

  /* 选择绘制工具 tool 时先结束旧草稿，levelId 来自激活卡片的楼层 */
  function startDrawing(tool: DrawTool, levelId: string) {
    placement.cancelPlacement()
    setDrafts(cancelDrawingDraft)
    setDrawing({
      tool,
      levelId,
      revision: (drawing?.revision ?? 0) + 1,
      cursor: createDrawToolCursor(tool.gridStep),
    })
  }

  /* args 包含待摆放节点和移动已有节点时的提交回调 */
  function startPlacement(...args: Parameters<typeof placement.startPlacement>) {
    setDrawing(null)
    setDrafts(cancelDrawingDraft)
    placement.startPlacement(...args)
  }

  /* 结束当前工作面操作，保留摆放工具的吸附偏好 */
  function cancel() {
    setDrawing(null)
    setDrafts(cancelDrawingDraft)
    placement.cancelPlacement()
  }

  /* 布局切换只丢弃旧落点，活动工具继续等待下一次输入 */
  function clearPoint() {
    cursor?.onMove(null)
    placement.clearPoint()
  }

  const placementInPlan = placement.activeType !== null && planRenderers.has(placement.activeType)
  const placementInScene = placement.activeType !== null && sceneRenderers.has(placement.activeType)
  const { planPointer, scenePointer } = createPlanToolPointers(
    reference,
    placement.activeNodeId !== null
      ? {
          nodeId: placement.activeNodeId,
          inPlan: placementInPlan,
          inScene: placementInScene,
          referenceHeight: placement.referenceHeight,
          /* 用 view 的局部落点 point 更新摆放候选 */
          onMove: ({ point, view }) => placement.updatePoint(point, view),
          /* 用 view 的最终点击位置 point 重新计算并确认候选 */
          onClick: ({ point, view }) => placement.confirmPlacement(point, view),
          /* 只清除来自 view 的候选 */
          onLeave: (view) => placement.updatePoint(null, view),
        }
      : cursor && drawing
        ? {
            nodeId: `${drawing.tool.id}:${drawing.revision}`,
            inPlan: true,
            inScene: true,
            drawing: true,
            /* 用 view 的局部落点 point 更新共享光标 */
            onMove: ({ point, view }) => cursor.onMove(point, view),
            /* 用 view 的最终落点 point 同步光标，直接复用本次吸附结果 */
            onClick: ({ point, view }) => {
              cursor.onMove(point, view)
              const snapped = cursor.store.getState().point!
              setDrafts(
                /* 从最新的 current 读取已固定点，连续点击按输入顺序处理 */
                (current) => takeDrawingPoint(current, drawing.tool, drawing.levelId, snapped),
              )
            },
            /* 只清除来自 view 的悬停 */
            onLeave: (view) => cursor.onMove(null, view),
          }
        : null,
  )

  let hint = drawTool?.hint
  if (drawTool && hasPoints) {
    if (drawTool.shape === 'polygon') {
      const message = polygon.error ? drawTool.invalidHint[polygon.error] : drawTool.endHint
      hint = '已取 ' + polygon.points.length + ' 点 · ' + message
    } else {
      hint = drafts[drawTool.shape].invalid ? drawTool.invalidHint : drawTool.endHint
    }
  }

  return {
    active: placement.active || drawTool !== null,
    activeToolId: drawTool?.id ?? (placement.intent === 'create' ? placement.activeType : null),
    feedback: drawTool ? `${hint} · Ctrl 切换网格：${gridStep} m` : placement.feedback,
    startDrawing,
    startPlacement,
    cancel,
    clearPoint,
    planPointer,
    scenePointer,
    drawTool,
    rectangle,
    segment,
    polygon,
    cursor,
    placement: {
      preview: placement.preview,
      replacedNodeId: placement.replacedNodeId,
      snapping: placement.snapping,
    },
  }
}
