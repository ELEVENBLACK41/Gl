/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */
/** 管理同一编辑会话中工作面工具的切换、取消和双视口输入归属
 *  统一激活，取消，输入分发以及反馈
 *  工具管理中心
 */

import type { NodeRegistry } from '@gl/core'
import type {
  MeshMoveDelta,
  MeshMoveDrag,
  PlanNodeRenderer,
  PlanPoint,
  PlanReference,
  SceneNodeRenderer,
} from '@gl/viewer-web'
import { useEffectEvent, useLayoutEffect, useState } from 'react'
import { useNodeSelection } from '../selection/use-node-selection'
import type { DrawingBody, DrawingEndpoint } from './drawing/draw-tool-cursor'
import {
  type DrawingTool,
  type PolygonCommit,
  type PolygonPointValidator,
  type TwoPointCommit,
  useNodeDrawing,
} from './drawing/use-node-drawing'
import {
  type PlacementCommit,
  type PlacementValidation,
  useNodePlacement,
} from './placement/use-node-placement'
import { createPlanToolPointers } from './plan-tool'
import { useSiteBoundaryDrag } from './site/use-site-boundary-drag'

type MeshMode = 'vertex' | 'edge' | 'face'

interface MeshSession {
  nodeId: string
  mode: MeshMode
  selected: string | null
  hover: string | null
  /* 捕获期间同一会话的 nodeId、mode、selected 固定为源选择 */
  drag?: MeshMoveDrag
  delta?: MeshMoveDelta | null
}

interface ToolViewports<DrawTool> {
  site: {
    boundary: readonly PlanPoint[] | undefined
    isBoundaryValid: (points: readonly PlanPoint[]) => boolean
    onCommit: (points: readonly PlanPoint[], previous: readonly PlanPoint[]) => boolean
  }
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
 * onPlaceNode、validatePlacement 和 registry 分别提供摆放工具的提交、校验和节点注册入口，两个绘制提交回调由宿主创建正式墙体
 *
 * site 提供场地轮廓、校验与提交，DrawTool 提供工具标识、初始格距和可选的取点画法
 */
export function useToolSession<DrawTool extends DrawingTool>(
  {
    site,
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
  onPlaceNode: PlacementCommit,
  validatePlacement: PlacementValidation,
  registry: NodeRegistry,
) {
  // 摆放工具
  const placement = useNodePlacement(onPlaceNode, validatePlacement, registry)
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
  /* 记录进入时的节点 ID，模式只决定可选组件种类，进入时没有选中组件 */
  const [mesh, setMesh] = useState<MeshSession | null>(null)
  const meshMode = mesh?.mode
  const placingOrDrawing = placement.active || drawTool !== null
  const active = placingOrDrawing || mesh !== null
  const drag = useSiteBoundaryDrag(
    site.boundary,
    site.isBoundaryValid,
    site.onCommit,
    !active,
    /* 场地选边或手柄接管后，退出共用构件单选 */
    () => {
      placement.cancelPlacement()
      selection.setSelectedNodeId(null)
    },
  )
  const dragging = drag.draft !== null || !!placement.capturedNode
  /* 网格模式仍允许换目标，普通悬停和整体手柄由网格输入接管 */
  const selectionEnabled = !placingOrDrawing && !dragging
  const selection = useNodeSelection(selectionEnabled && !meshMode)

  /* 只允许宿主为当前选中的可编辑构件开启网格会话 */
  function startMeshEdit() {
    if (!selectionEnabled || !selection.selectedNodeId) return
    cancel()
    setMesh({ nodeId: selection.selectedNodeId, mode: 'face', selected: null, hover: null })
  }

  /* constraint 标识本次操作和作用轴，平面平移保留两个轴名 */
  function describeConstraint(constraint: MeshMoveDrag['constraint']) {
    if (constraint.startsWith('rotate-')) return `旋转 ${constraint.slice(-1).toUpperCase()}`
    if (constraint.startsWith('scale-')) return `缩放 ${constraint.slice(-1).toUpperCase()}`
    return `平移 ${constraint.toUpperCase()}`
  }

  /* drag 由三维视口持有原生指针，只有当前有效选择可接管 */
  function startMeshMove(drag: MeshMoveDrag) {
    if (!mesh?.selected || mesh.drag) return false
    setMesh({ ...mesh, hover: null, drag })
    return true
  }

  /* delta 是从按下点累计的局部位移，null 表示当前射线无法求解 */
  function updateMeshMove(drag: MeshMoveDrag, delta: MeshMoveDelta | null) {
    setMesh(
      /* 仅更新仍持有该指针的会话，取消后不接收迟到的事件 */
      (current) => current?.drag === drag ? { ...current, delta } : current,
    )
  }

  /* drag 提供活动约束，delta 按米显示，未移动时为零，舍入只影响文案 */
  function meshMoveFeedback(drag: MeshMoveDrag, delta?: MeshMoveDelta | null) {
    const label = describeConstraint(drag.constraint)
    if (drag.initialParameter === undefined) return `已锁定 ${label} · Esc 取消拖动`
    if (drag.initialParameter === null || delta === null)
      return `${label} · 无法测量，请调整视角后重试 · Esc 取消拖动`
    const distance = Number((delta?.distance ?? 0).toFixed(3))
    return `${label} ${distance > 0 ? '+' : ''}${distance.toFixed(3)} m · Esc 取消拖动`
  }

  /* drag 的释放或取消只结束自身，不覆盖后来切换的选择 */
  function endMeshMove(drag: MeshMoveDrag) {
    setMesh(
      /* current 可能已因切换模式或卸载而失效 */
      (current) => current?.drag === drag ? { ...current, drag: undefined, delta: undefined } : current,
    )
  }

  /* 退出时保留整件选择，恢复对象操作 */
  function finishMeshEdit() {
    mesh?.drag?.cancel()
    setMesh(null)
  }

  /* id 是三维视口命中的拓扑组件，移出时清除悬停 */
  function hoverComponent(id: string | null) {
    setMesh(
      /* current 过滤旧节点和旧选择方式 */
      (current) => {
        if (!current || current.drag || current.nodeId !== mesh?.nodeId || current.mode !== mesh.mode)
          return current
        if (current.hover === id) return current
        return { ...current, hover: id }
      },
    )
  }

  /* id 为空时仅清除组件选择，整件仍留在网格会话 */
  function selectComponent(id: string | null) {
    mesh?.drag?.cancel()
    setMesh(
      /* current 与点击时的节点和种类一致才接收结果 */
      (current) =>
        current && current.nodeId === mesh?.nodeId && current.mode === mesh.mode
          ? { ...current, selected: id, hover: null }
          : current,
    )
  }

  useLayoutEffect(
    /* 网格会话接管 Esc，布局变化不重置当前模式 */
    () => {
      if (!meshMode) return
      /* 面板自行阻止冒泡，提示层只阻止默认行为，按住 Esc 不连续退层 */
      function exitOnEscape(event: KeyboardEvent) {
        if (event.key !== 'Escape' || event.repeat) return
        event.preventDefault()
        if (mesh?.drag) mesh.drag.cancel()
        else if (mesh?.selected) selectComponent(null)
        else finishMeshEdit()
      }
      window.addEventListener('keydown', exitOnEscape)
      /* 离开网格会话后交还快捷键 */
      return () => window.removeEventListener('keydown', exitOnEscape)
    },
    [meshMode, mesh?.selected, mesh?.nodeId, mesh?.drag],
  )

  /* 选中 nodeId 对应的构件，清除场地选边 */
  function selectLevelNode(nodeId: string | null) {
    if (meshMode) {
      if (!nodeId || nodeId === selection.selectedNodeId) return selectComponent(null)
      finishMeshEdit()
    }
    drag.selectEdge(null)
    placement.cancelPlacement()
    selection.setSelectedNodeId(nodeId)
  }

  /* 选择绘制工具 tool 时先结束现有的新建或移动草稿 */
  function startDrawing(tool: DrawTool) {
    if (dragging || tool === drawTool) return
    cancel()
    drawing.startDrawing(tool)
  }

  /* args 包含待摆放节点和移动已有节点时的提交回调 */
  function startPlacement(...args: Parameters<typeof placement.startPlacement>) {
    if (dragging) return
    cancel()
    placement.startPlacement(...args)
  }

  /* 切工具或切层时释放旧手势和命中，保留摆放吸附偏好与移动原件的选择 */
  function cancel() {
    finishMeshEdit()
    drag.resetBoundaryInteraction()
    /* 同一批更新可能连续启动两个工具，不能依赖上次渲染的激活状态 */
    drawing.cancelDrawing()
    placement.cancelPlacement()
    selection.clearHoveredNodeId()
  }

  const resetLevelInteraction = useEffectEvent(
    /* 切层时额外清除仅属于原楼层的构件选择 */
    () => {
      cancel()
      selection.setSelectedNodeId(null)
    },
  )
  useLayoutEffect(
    /* 在下一次输入前释放旧楼层的草稿和捕获 */
    () => resetLevelInteraction(),
    [activeLevelId],
  )

  /* 布局切换只丢弃旧落点，活动工具继续等待下一次输入 */
  function clearPoint() {
    mesh?.drag?.cancel()
    selection.clearHoveredNodeId()
    if (mesh?.hover) hoverComponent(null)
    cursor?.onMove(null)
    placement.clearPoint()
  }

  const placementInPlan = placement.activeType !== null && planRenderers.has(placement.activeType)
  const placementInScene = placement.activeType !== null && sceneRenderers.has(placement.activeType)
  const { planPointer, scenePointer } = createPlanToolPointers(
    reference,
    !placement.capturedNode && placement.activeNodeId !== null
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
    active,
    drag,
    dragging,
    selectionEnabled,
    meshMode,
    mesh,
    selectComponent,
    hoverComponent,
    startMeshMove,
    updateMeshMove,
    endMeshMove,
    startMeshEdit,
    finishMeshEdit,
    /* mode 只在网格会话内切换，外部不能借此启动编辑 */
    changeMeshMode(mode: MeshMode) {
      if (!mesh || mesh.mode === mode) return
      mesh.drag?.cancel()
      setMesh({ nodeId: mesh.nodeId, mode, selected: null, hover: null })
    },
    selection,
    selectLevelNode,
    activeToolId: drawTool?.id ?? (placement.intent === 'create' ? placement.activeType : null),
    feedback: mesh?.drag
      ? meshMoveFeedback(mesh.drag, mesh.delta)
      : mesh
        ? mesh.selected
          ? `已选中 1 个${{ vertex: '顶点', edge: '边', face: '面' }[mesh.mode]} · Esc 清除选择`
          : `在 3D 中选择${{ vertex: '顶点', edge: '边', face: '面' }[mesh.mode]}`
        : drawTool
          ? drawing.feedback
          : placement.feedback,
    startDrawing,
    startPlacement,
    capturedNode: placement.capturedNode,
    handleInput: {
      preview: placement.preview,
      update: placement.updatePoint,
      confirm: placement.confirmPlacement,
      cancel: placement.cancelPlacement,
    },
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
