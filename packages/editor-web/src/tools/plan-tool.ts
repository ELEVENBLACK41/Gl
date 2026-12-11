/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */
/** 
 * 主要是一个输入适配器，2D,3D，视口的统一输入问题
 * 将双视口的工作面落点交给同一个工具，保留输入来源和各侧的可用范围
 * 
 *  */

import type { PlanPoint, PlanReference, PlanScreenDistance } from '@gl/viewer-web'

type ToolView = '2d' | '3d'

interface ToolPointerInput {
  readonly point: PlanPoint | null
  readonly screenDistance?: PlanScreenDistance
  readonly view: ToolView
}

export interface PlanToolInput {
  /* 视口用节点或工具的标识识别按压期间的任务切换 */
  readonly nodeId: string
  readonly inPlan: boolean //是否允许再2D中操作
  readonly inScene: boolean //是否允许在3D中操作
  readonly drawing?: boolean  // 是否处于绘制模式
  readonly referenceHeight?: number
  onMove(input: ToolPointerInput): void
  onClick(input: ToolPointerInput): void
  onLeave(view: ToolView): void
}

/* reference 提供楼层原点和旋转，tool 提供当前操作的输入回调和视口能力 */
export function createPlanToolPointers(reference: PlanReference, tool: PlanToolInput | null) {
  if (!tool) return { planPointer: undefined, scenePointer: undefined }

  /* 为 view 绑定来源，失去交点时只通知工具该侧离开 */
  const bind = (view: ToolView) => {
    return {
      nodeId: tool.nodeId,
      drawing: tool.drawing,
      /* point 是视口投影后的楼层局部坐标，吸附由工具处理 */
      onMove(point: PlanPoint | null, screenDistance?: ToolPointerInput['screenDistance']) {
        if (point === null && !screenDistance) tool.onLeave(view)
        else tool.onMove({ point, view, screenDistance })
      },
      /* point 使用本次有效短点击的最终落点 */
      onClick(point: PlanPoint | null, screenDistance?: ToolPointerInput['screenDistance']) {
        tool.onClick({ point, view, screenDistance })
      },
    }
  }

  const [x, y, z] = reference.origin
  /* 未指定锚点高度时沿用三维视口的楼层参考面 */
  const sceneReference: PlanReference | undefined =
    tool.referenceHeight === undefined
      ? undefined
      : { origin: [x, y + tool.referenceHeight, z], rotation: reference.rotation }
  return {
    planPointer: tool.inPlan ? bind('2d') : undefined,
    scenePointer: tool.inScene ? { ...bind('3d'), reference: sceneReference } : undefined,
  }
}
