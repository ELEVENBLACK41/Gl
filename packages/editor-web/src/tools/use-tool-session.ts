/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */
/** 管理同一编辑会话中工作面工具的切换、取消和双视口输入归属
 *  统一激活，取消，输入分发以及反馈
 *  工具管理中心
 */

import type { PlanNodeRenderer, PlanPoint, PlanReference, SceneNodeRenderer } from '@gl/viewer-web'
import { useEffect, useMemo, useState } from 'react'
import { createDrawToolCursor } from './drawing/draw-tool-cursor'
import { useNodePlacement } from './placement/use-node-placement'
import { createPlanToolPointers } from './plan-tool'

interface ToolViewports {
  activeLevelId: string | null
  reference: PlanReference
  planRenderers: ReadonlyMap<string, PlanNodeRenderer>
  sceneRenderers: ReadonlyMap<string, SceneNodeRenderer>
}

/* 定格时保留点选顺序，四边和尺寸由两端的楼层局部坐标派生 */
interface RectangleDraft {
  first: PlanPoint
  opposite: PlanPoint
}

/*
 * activeLevelId 区分各层定格结果，reference 提供楼层参考面，planRenderers 和 sceneRenderers 决定各侧的摆放预览能力
 * placementArgs 沿用摆放工具的提交、校验和节点注册入口，绘制描述由宿主提供
 * 
 * DrawTool 提供工具标识、初始格距和可选的取点画法
 */
export function useToolSession<
  DrawTool extends { id: string; gridStep: number; shape?: 'rectangle' },
>(
  { reference, planRenderers, sceneRenderers, activeLevelId }: ToolViewports,
  ...placementArgs: Parameters<typeof useNodePlacement>
) {
  // 摆放工具
  const placement = useNodePlacement(...placementArgs)
  /* 绘制工具 */
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null)
  const [firstCorner, setFirstCorner] = useState<PlanPoint | null>(null)
  const [inputRevision, setInputRevision] = useState(0)
  const [rectangles, setRectangles] = useState<ReadonlyMap<string, readonly RectangleDraft[]>>(
    /* 定格集合随编辑会话创建 */
    () => new Map(),
  )
  const frozenRectangles = activeLevelId ? rectangles.get(activeLevelId) ?? [] : []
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

  /* 选择绘制工具 tool 时先结束现有的新建或移动草稿 */
  function startDrawing(tool: DrawTool) {
    if (tool === drawTool) return
    placement.cancelPlacement()
    clearCorners()
    setDrawTool(tool)
  }

  /* args 包含待摆放节点和移动已有节点时的提交回调 */
  function startPlacement(...args: Parameters<typeof placement.startPlacement>) {
    clearCorners()
    setDrawTool(null)
    placement.startPlacement(...args)
  }

  /* 结束当前工作面操作，保留摆放工具的吸附偏好 */
  function cancel() {
    clearCorners()
    setDrawTool(null)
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
      : cursor && drawTool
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
        : null,
  )

  return {
    active: placement.active || drawTool !== null,
    activeToolId: drawTool?.id ?? (placement.intent === 'create' ? placement.activeType : null),
    feedback: placement.feedback,
    startDrawing,
    startPlacement,
    cancel,
    clearPoint,
    planPointer,
    scenePointer,
    drawTool,
    cursor,
    firstCorner,
    frozenRectangles,
    placement: {
      preview: placement.preview,
      replacedNodeId: placement.replacedNodeId,
      snapping: placement.snapping,
    },
  }
}
