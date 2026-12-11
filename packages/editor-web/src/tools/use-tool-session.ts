/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */
/** 管理同一编辑会话中工作面工具的切换、取消和双视口输入归属
 *  统一激活，取消，输入分发以及反馈
 *  工具管理中心
 */

import type { PlanNodeRenderer, PlanReference, SceneNodeRenderer } from '@gl/viewer-web'
import type { DrawingBody, DrawingEndpoint } from './drawing/draw-tool-cursor'
import {
  type DrawingTool,
  type PolygonCommit,
  type PolygonPointValidator,
  type TwoPointCommit,
  useNodeDrawing,
} from './drawing/use-node-drawing'
import { useNodePlacement } from './placement/use-node-placement'
import { createPlanToolPointers } from './plan-tool'

interface ToolViewports<DrawTool> {
  wallBodies?: ReadonlyMap<string, DrawingBody>
  wallEndpoints?: readonly DrawingEndpoint[]
  activeLevelId: string | null
  onCommitTwoPointDrawing?: TwoPointCommit<DrawTool>
  onCommitPolygon?: PolygonCommit
  validatePolygonPoint?: PolygonPointValidator
  reference: PlanReference
  planRenderers: ReadonlyMap<string, PlanNodeRenderer>
  sceneRenderers: ReadonlyMap<string, SceneNodeRenderer>
}

/*
 * activeLevelId 指定取点楼层，reference 提供楼层参考面，planRenderers 和 sceneRenderers 决定各侧的摆放预览能力
 * placementArgs 沿用摆放工具的提交、校验和节点注册入口，两个绘制提交回调由宿主创建正式墙体
 *
 * DrawTool 提供工具标识、初始格距和可选的取点画法
 */
export function useToolSession<DrawTool extends DrawingTool>(
  {
    reference,
    planRenderers,
    sceneRenderers,
    activeLevelId,
    onCommitTwoPointDrawing,
    onCommitPolygon,
    validatePolygonPoint,
    wallEndpoints,
    wallBodies,
  }: ToolViewports<DrawTool>,
  ...placementArgs: Parameters<typeof useNodePlacement>
) {
  // 摆放工具
  const placement = useNodePlacement(...placementArgs)
  /* 绘制工具 */
  const drawing = useNodeDrawing<DrawTool>(
    activeLevelId,
    onCommitTwoPointDrawing,
    onCommitPolygon,
    validatePolygonPoint,
    wallEndpoints,
    wallBodies,
  )
  const { drawTool, cursor, firstCorner, vertices } = drawing

  /* 选择绘制工具 tool 时先结束现有的新建或移动草稿 */
  function startDrawing(tool: DrawTool) {
    if (tool === drawTool) return
    placement.cancelPlacement()
    drawing.startDrawing(tool)
  }

  /* args 包含待摆放节点和移动已有节点时的提交回调 */
  function startPlacement(...args: Parameters<typeof placement.startPlacement>) {
    drawing.cancelDrawing()
    placement.startPlacement(...args)
  }

  /* 结束当前工作面操作，保留摆放工具的吸附偏好 */
  function cancel() {
    drawing.cancelDrawing()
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
          onClick: ({ point, view }) => {
            if (point) placement.confirmPlacement(point, view)
          },
          /* 只清除来自 view 的候选 */
          onLeave: (view) => placement.updatePoint(null, view),
        }
      : drawing.input,
  )

  return {
    active: placement.active || drawTool !== null,
    activeToolId: drawTool?.id ?? (placement.intent === 'create' ? placement.activeType : null),
    feedback: drawTool ? drawing.feedback : placement.feedback,
    startDrawing,
    startPlacement,
    cancel,
    clearPoint,
    planPointer,
    scenePointer,
    drawTool,
    cursor,
    firstCorner,
    vertices,
    placement: {
      preview: placement.preview,
      replacedNodeId: placement.replacedNodeId,
      snapping: placement.snapping,
    },
  }
}
