/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 管理同一编辑会话中工作面工具的切换、取消和双视口输入归属
 *  统一激活，取消，输入分发以及反馈
 *  工具管理中心
 */

import type { PlanNodeRenderer, PlanReference, SceneNodeRenderer } from '@gl/viewer-web'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createDrawToolCursor } from './drawing/draw-tool-cursor'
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
 * DrawTool extends 泛型约束,传入的工具必须包含 id, gridStep, hint 三个属性
 */
export function useToolSession<DrawTool extends { id: string; gridStep: number; hint: string }>(
  { reference, planRenderers, sceneRenderers }: ToolViewports,
  ...placementArgs: Parameters<typeof useNodePlacement>
) {
  // 摆放工具
  const placement = useNodePlacement(...placementArgs)
  /* 绘制工具 */
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null)
  const cursor = useMemo(
    /* 每次激活工具使用独立的悬停预览 */
    () => drawTool && createDrawToolCursor(drawTool.gridStep),
    [drawTool],
  )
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
      if (!drawTool) return
      const controller = new AbortController()
      window.addEventListener(
        'keydown',
        /* event 提供按键，已由面板处理的 Esc 留给面板 */
        (event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) setDrawTool(null)
        },
        { signal: controller.signal },
      )
      /* 退出工具或卸载会话时释放监听 */
      return () => controller.abort()
    },
    [drawTool],
  )

  /* 选择绘制工具 tool 时先结束现有的新建或移动草稿 */
  function startDrawing(tool: DrawTool) {
    placement.cancelPlacement()
    setDrawTool(tool)
  }

  /* args 包含待摆放节点和移动已有节点时的提交回调 */
  function startPlacement(...args: Parameters<typeof placement.startPlacement>) {
    setDrawTool(null)
    placement.startPlacement(...args)
  }

  /* 结束当前工作面操作，保留摆放工具的吸附偏好 */
  function cancel() {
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
            nodeId: drawTool.id,
            inPlan: true,
            inScene: true,
            drawing: true,
            /* 用 view 的局部落点 point 更新共享光标 */
            onMove: ({ point, view }) => cursor.onMove(point, view),
            /* 用 view 的短点击最终落点 point 更新共享光标 */
            onClick: ({ point, view }) => cursor.onMove(point, view),
            /* 只清除来自 view 的悬停 */
            onLeave: (view) => cursor.onMove(null, view),
          }
        : null,
  )

  return {
    active: placement.active || drawTool !== null,
    activeToolId: drawTool?.id ?? (placement.intent === 'create' ? placement.activeType : null),
    feedback: drawTool ? `${drawTool.hint} · Ctrl 切换网格：${gridStep} m` : placement.feedback,
    startDrawing,
    startPlacement,
    cancel,
    clearPoint,
    planPointer,
    scenePointer,
    drawTool,
    cursor,
    placement: {
      preview: placement.preview,
      replacedNodeId: placement.replacedNodeId,
      snapping: placement.snapping,
    },
  }
}
