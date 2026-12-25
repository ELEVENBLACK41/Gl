/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */
/** 管理同一编辑会话中工作面工具的切换、取消和双视口输入归属
 *  统一激活，取消，输入分发以及反馈
 *  工具管理中心
 */

import type { NodeRegistry, SceneSnapshot } from '@gl/core'
import type {
  MeshExtrusion,
  MeshMoveDelta,
  MeshMoveDrag,
  MeshRotationDelta,
  PlanNodeRenderer,
  PlanPoint,
  PlanReference,
  SceneNodeRenderer,
} from '@gl/viewer-web'
import { useEffectEvent, useLayoutEffect, useState } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { createStore } from 'zustand/vanilla'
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
import { isMeshTranslation, resolveMeshMove, resolveMeshScale } from './snapping/mesh-move'
import {
  type GridStep,
  getNextGridStep,
  listenForSnappingShortcuts,
  snapRotationAngle,
} from './snapping/snapping-shortcuts'

type MeshMode = 'vertex' | 'edge' | 'face'
type MeshMeasurement = MeshMoveDelta | MeshRotationDelta

interface MeshSession {
  nodeId: string
  mode: MeshMode
  tool: 'transform' | 'extrude'
  extrusion?: MeshExtrusion
  distance?: number | null
  selected: string | null
  hover: string | null
  /* 捕获期间同一会话的 nodeId、mode、selected 固定为源选择 */
  drag?: MeshMoveDrag
  source?: SceneSnapshot['nodes'][string]
  snapping: { mode: 'off' | 'grid'; step: GridStep }
  free?: boolean
  rawDelta?: MeshMeasurement | null
  delta?: MeshMeasurement | ReturnType<typeof resolveMeshScale>
  releaseError?: string | null
}

type MeshMoveCommit<T = MeshMoveDelta['local']> = (
  reference: PlanReference,
  source: SceneSnapshot['nodes'][string],
  selection: Pick<MeshSession, 'nodeId' | 'mode' | 'selected'>,
  delta: T,
) => string | null

/** 宿主提供历史可用状态与跳转入口，工具会话负责结束当前操作 */
export interface HistoryCommands {
  canUndo: boolean
  canRedo: boolean
  run: (action: 'undo' | 'redo') => void
}

interface ToolViewports<DrawTool> {
  history?: HistoryCommands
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
    history,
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
  /* 原生指针释放和切档可能在同一帧发生，沿用摆放工具的会话级 Store 同步读取 */
  const [meshStore] = useState(
    /* 每个编辑器独立持有网格会话，正式文档不会收到预览变更 */
    () => createStore<MeshSession | null>(() => null),
  )
  /** 工具栏和视口布局只订阅交互状态，连续测量由构件和提示直接读取 */
  const mesh = useStore(
    meshStore,
    useShallow(
      /** current 中的原始位移、吸附结果与挤出距离仅用于实时预览 */
      (current) => {
        if (!current) return null
        const { rawDelta, delta, free, distance, ...session } = current
        return session
      },
    ),
  )
  /* next 是完整会话或更新函数，切换模式时不合并上一轮的捕获和草稿 */
  function setMesh(
    next: MeshSession | null | ((current: MeshSession | null) => MeshSession | null),
  ) {
    meshStore.setState(next, true)
  }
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
    setMesh({
      nodeId: selection.selectedNodeId,
      mode: 'face',
      tool: 'transform',
      selected: null,
      hover: null,
      /* 进入时沿用整件步长，组件默认自由移动，后续切档互不影响 */
      snapping: { mode: 'off', step: placement.preview.getState().snapping.step },
    })
  }

  /* constraint 标识本次操作和作用轴，平面平移保留两个轴名 */
  function describeConstraint(constraint: MeshMoveDrag['constraint']) {
    if (constraint.startsWith('rotate-')) return `旋转 ${constraint.slice(-1).toUpperCase()}`
    if (constraint.startsWith('scale-')) return `缩放 ${constraint.slice(-1).toUpperCase()}`
    return `平移 ${constraint.toUpperCase()}`
  }

  /* current 中的原始测量不随步进和 Alt 改变，派生值仅用于当前约束 */
  function withMeshDelta(current: MeshSession): MeshSession {
    const { drag, rawDelta, free, snapping } = current
    /* 手柄未捕获时切档只更新偏好 */
    if (!drag) return current
    if (rawDelta && 'angle' in rawDelta) {
      return {
        ...current,
        delta: { ...rawDelta, angle: snapRotationAngle(rawDelta.angle, !!free) },
      }
    }
    const step = !free && snapping.mode === 'grid' ? snapping.step : undefined
    const delta = !rawDelta
      ? rawDelta
      : drag.constraint.startsWith('scale-')
        ? resolveMeshScale(drag, rawDelta.distance, step)
        : resolveMeshMove(drag.constraint, rawDelta, step)
    return { ...current, delta }
  }

  /* source 和 drag 锁定正式节点与源选择，initial 为初始测量，altKey 兼容按下前已持有 Alt */
  function startMeshMove(
    source: SceneSnapshot['nodes'][string],
    drag: MeshMoveDrag,
    initial: MeshMeasurement | null | undefined,
    altKey: boolean,
  ) {
    const latest = meshStore.getState()
    if (
      !latest?.selected ||
      latest.tool !== 'transform' ||
      latest.drag ||
      latest.nodeId !== source.id ||
      latest.mode !== mesh?.mode ||
      latest.selected !== mesh.selected
    )
      return false
    const current = withMeshDelta({
      ...latest,
      hover: null,
      drag,
      source,
      rawDelta: initial,
      free: altKey,
      releaseError: null,
    })
    setMesh(current)
    return true
  }

  /* drag 匹配当前手势，delta 为累计位移或转角，altKey 决定是否临时释放吸附 */
  function updateMeshMove(drag: MeshMoveDrag, delta: MeshMeasurement | null, altKey: boolean) {
    setMesh(
      /* current 只接收仍持有该指针的事件 */
      (current) =>
        current?.drag === drag
          ? withMeshDelta({ ...current, rawDelta: delta, free: altKey })
          : current,
    )
  }

  /* drag 指定活动方向，delta 按操作显示角度、倍率或位移，free 标识临时自由旋转 */
  function meshMoveFeedback(drag: MeshMoveDrag, delta: MeshSession['delta'], free?: boolean) {
    const label = describeConstraint(drag.constraint)
    if (delta === undefined) return `已锁定 ${label} · Esc 取消拖动`
    if (delta === null) return `${label} · 无法测量，请调整视角后重试 · Esc 取消拖动`
    if ('angle' in delta) {
      const degrees = Number(((delta.angle * 180) / Math.PI).toFixed(2))
      return `${label} ${degrees}° · ${free ? '自由旋转' : '15° 吸附 · 按住 Alt 自由旋转'} · Esc 取消拖动`
    }
    if ('factors' in delta)
      return `${label} ${Number((delta.factor * 100).toFixed(2))}% · Esc 取消拖动`
    /* value 只在展示时舍入并归零负零 */
    function signed(value: number) {
      const distance = Number(value.toFixed(3))
      return `${distance > 0 ? '+' : ''}${distance.toFixed(3)}`
    }
    const { constraint } = drag
    const parts = (['x', 'y', 'z'] as const).flatMap(
      /* axis 仅展示活动分量，i 对应局部坐标 */
      (axis, i) =>
        constraint.includes(axis) ? [`${axis.toUpperCase()} ${signed(delta.local[i]!)} m`] : [],
    )
    const distance =
      parts.length === 1
        ? signed(delta.distance)
        : `${parts.join(' · ')} · 距离 ${delta.distance.toFixed(3)}`
    return `${label} ${distance} m · Esc 取消拖动`
  }

  /*
   * commit 由当前插件提供，drag 和按下时的选择必须仍属于当前会话
   * final 来自松手射线，按释放时 altKey 和最新步长重算，取消或无效时不复用旧帧
   */
  function endMeshMove(
    commit: {
      translate?: MeshMoveCommit
      scale?: MeshMoveCommit
      rotate?: MeshMoveCommit<MeshRotationDelta>
    },
    drag: MeshMoveDrag,
    final: MeshMeasurement | null,
    altKey: boolean,
  ) {
    const current = meshStore.getState()
    if (current?.drag !== drag) return
    /* 先消费手势，正式发布不能放在可能重复执行的 React 状态更新函数中 */
    const released = {
      ...current,
      drag: undefined,
      source: undefined,
      free: false,
      rawDelta: undefined,
      delta: undefined,
      releaseError: null,
    }
    setMesh(released)
    if (
      !final ||
      !current.source ||
      !current.selected ||
      current.nodeId !== mesh?.nodeId ||
      current.mode !== mesh.mode ||
      current.selected !== mesh.selected
    )
      return
    const { delta } = withMeshDelta({ ...current, rawDelta: final, free: altKey })
    if (!delta) return
    const releaseError =
      'angle' in delta
        ? commit.rotate?.(reference, current.source, current, delta)
        : 'factors' in delta
          ? commit.scale?.(reference, current.source, current, delta.factors)
          : isMeshTranslation(drag.constraint)
            ? commit.translate?.(reference, current.source, current, delta.local)
            : null
    if (releaseError && meshStore.getState() === released) setMesh({ ...released, releaseError })
  }

  /* Shift 切换相对位移或倍率吸附，Ctrl 只在吸附开启时切档 */
  function changeMeshSnapping(key: 'Shift' | 'Control') {
    setMesh(
      /* current 的原始位移在静止切档时也参与复算 */
      (current) => {
        if (!current || current.drag?.constraint.startsWith('rotate-')) return current
        const { mode, step } = current.snapping
        if (key === 'Control' && mode !== 'grid') return current
        return withMeshDelta({
          ...current,
          snapping:
            key === 'Shift'
              ? { mode: mode === 'grid' ? 'off' : 'grid', step }
              : { mode, step: getNextGridStep(step) },
        })
      },
    )
  }

  const translating = useStore(
    meshStore,
    /** 只在 current 开始或结束测量时切换 Alt 监听 */
    (current) => !!current?.drag && current.rawDelta !== undefined,
  )
  useLayoutEffect(
    /* 网格编辑独占吸附快捷键，切换点边面保留同一份步长 */
    () => {
      if (!meshMode || mesh?.tool === 'extrude') return
      const stop = listenForSnappingShortcuts(changeMeshSnapping)
      /* event 在指针静止时也能改变当前手势的吸附方式 */
      function changeFree(event: KeyboardEvent) {
        if (!translating || event.key !== 'Alt' || event.repeat) return
        event.preventDefault()
        const free = event.altKey
        setMesh(
          /* current 保留原始投影，切换 Alt 后重新计算当前约束的参数 */
          (current) =>
            current?.drag && current.free !== free ? withMeshDelta({ ...current, free }) : current,
        )
      }
      window.addEventListener('keydown', changeFree)
      window.addEventListener('keyup', changeFree)
      /* 离开网格后归还修饰键 */
      return () => {
        stop()
        window.removeEventListener('keydown', changeFree)
        window.removeEventListener('keyup', changeFree)
      }
    },
    [meshMode, mesh?.tool, translating],
  )

  /* 退出时保留整件选择，恢复对象操作 */
  function finishMeshEdit() {
    meshStore.getState()?.drag?.cancel()
    setMesh(null)
  }

  /* id 是三维视口命中的拓扑组件，移出时清除悬停 */
  function hoverComponent(id: string | null) {
    setMesh(
      /* current 过滤旧节点和旧选择方式 */
      (current) => {
        if (
          !current ||
          current.drag ||
          current.nodeId !== mesh?.nodeId ||
          current.mode !== mesh.mode
        )
          return current
        if (current.hover === id) return current
        return { ...current, hover: id }
      },
    )
  }

  /* id 为空时仅清除组件选择，整件仍留在网格会话 */
  function selectComponent(id: string | null) {
    meshStore.getState()?.drag?.cancel()
    setMesh(
      /* current 与点击时的节点和种类一致才接收结果 */
      (current) =>
        current && current.nodeId === mesh?.nodeId && current.mode === mesh.mode
          ? {
              ...current,
              selected: id,
              tool: 'transform',
              extrusion: undefined,
              distance: undefined,
              hover: null,
              source: undefined,
              releaseError: null,
              rawDelta: undefined,
              delta: undefined,
            }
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
        const current = meshStore.getState()
        if (current?.drag) current.drag.cancel()
        else if (current?.extrusion) current.extrusion.finish(null)
        else if (current?.selected) selectComponent(null)
        else finishMeshEdit()
      }
      window.addEventListener('keydown', exitOnEscape)
      /* 离开网格会话后交还快捷键 */
      return () => window.removeEventListener('keydown', exitOnEscape)
    },
    [meshMode, mesh?.selected, mesh?.nodeId, mesh?.drag],
  )

  /** nodeId 是命中的构件，additive 由宿主判断本次是否可切换多选成员 */
  function selectLevelNode(nodeId: string | null, additive = false) {
    if (meshMode) {
      if (!nodeId || nodeId === selection.selectedNodeId) return selectComponent(null)
      finishMeshEdit()
    }
    drag.selectEdge(null)
    placement.cancelPlacement()
    selection.setSelectedNodeId(nodeId, additive && !meshMode)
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
    if (selection.selectedNodeIds.length > 1) selection.setSelectedNodeId(null)
    finishMeshEdit()
    drag.resetBoundaryInteraction()
    /* 同一批更新可能连续启动两个工具，不能依赖上次渲染的激活状态 */
    drawing.cancelDrawing()
    placement.cancelPlacement()
    selection.clearHoveredNodeId()
  }

  /** action 由按钮或快捷键传入，先释放旧手势，网格模式保留仍有效的组件选择 */
  function runHistory(action: 'undo' | 'redo') {
    if (!history || !(action === 'undo' ? history.canUndo : history.canRedo)) return
    const current = meshStore.getState()
    if (current) selectComponent(current.selected)
    else cancel()
    history.run(action)
  }

  const historyShortcut = useEffectEvent(
    /** event 来自当前窗口，文本编辑、输入法和已消费的按键由原控件处理 */
    (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey === event.metaKey
      )
        return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]'))
      )
        return
      const key = event.key.toLowerCase()
      if (key !== 'z' && !(key === 'y' && event.ctrlKey && !event.shiftKey)) return
      event.preventDefault()
      if (!event.repeat) runHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    },
  )
  const hasHistory = !!history
  useLayoutEffect(
    /** 分屏共用一个键盘入口，按键继续冒泡以结束吸附工具对修饰键轻按的判断 */
    () => {
      if (!hasHistory) return
      window.addEventListener('keydown', historyShortcut)
      /** 会话卸载时释放监听 */
      return () => window.removeEventListener('keydown', historyShortcut)
    },
    [hasHistory],
  )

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
    const current = meshStore.getState()
    current?.drag?.cancel()
    current?.extrusion?.finish(null)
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
          drawing: !!placement.division,
          /* 用 view 的局部落点 point 更新摆放候选 */
          onMove: ({ point, view, screenDistance }) => {
            if (placement.division) placement.divisionInput(screenDistance, view)
            else placement.updatePoint(point, view)
          },
          /* 用 view 的最终点击位置 point 重新计算并确认候选 */
          onClick: ({ point, view, screenDistance }) => {
            if (placement.division) placement.divisionInput(screenDistance, view, true)
            else if (point) placement.confirmPlacement(point, view)
          },
          /* 只清除来自 view 的候选 */
          onLeave: (view) => placement.updatePoint(null, view),
        }
      : drawing.input,
  )

  /** current 是两侧预览共同使用的网格快照，提示与实际使用的测量值同步 */
  function meshFeedback(current: MeshSession) {
    if (current.drag) return meshMoveFeedback(current.drag, current.delta, current.free)
    if (current.tool === 'extrude') {
      const { distance } = current
      if (distance === null) return '单面挤出 · 无法测量，按 Esc 取消后调整视角'
      if (distance === undefined) return '单面挤出 · 沿外法线移动鼠标 · 点击确认 · Esc 取消'
      return `单面挤出 ${distance.toFixed(3)} m · ${distance > 0 ? '点击确认' : '请向外移动'} · Esc 取消`
    }
    const label = { vertex: '顶点', edge: '边', face: '面' }[current.mode]
    return current.selected ? `已选中 1 个${label} · Esc 清除选择` : `在 3D 中选择${label}`
  }

  return {
    active,
    history: history && { ...history, run: runHistory },
    drag,
    dragging,
    selectionEnabled,
    meshMode,
    mesh,
    meshPreview: { subscribe: meshStore.subscribe, getState: meshStore.getState, meshFeedback },
    meshSnapping:
      mesh && mesh.tool === 'transform' && !mesh.drag?.constraint.startsWith('rotate-')
        ? {
            label: mesh.drag?.constraint.startsWith('scale-') ? '组件缩放吸附' : '组件位移吸附',
            percentage: mesh.drag?.constraint.startsWith('scale-'),
            ...mesh.snapping,
            /* 与键盘共用模式切换 */
            cycleSnappingMode: () => changeMeshSnapping('Shift'),
            /* 与键盘共用档位切换 */
            cycleGridStep: () => changeMeshSnapping('Control'),
          }
        : null,
    selectComponent,
    hoverComponent,
    startMeshMove,
    updateMeshMove,
    endMeshMove,
    startMeshEdit,
    finishMeshEdit,
    /* source 与 anchor 固定起始构件和局部面中心，commit 在确认时按原楼层参考复核 */
    toggleMeshExtrusion(
      source: SceneSnapshot['nodes'][string],
      anchor: MeshExtrusion['anchor'],
      commit: MeshMoveCommit<number>,
    ) {
      const current = meshStore.getState()
      if (
        current?.mode !== 'face' ||
        !current.selected ||
        current.nodeId !== source.id ||
        current.selected !== mesh?.selected ||
        current.drag ||
        current.tool !== 'transform'
      )
        return
      const extrusion: MeshExtrusion = {
        anchor,
        /* distance 为相对启动点的累计米数，过期视口不能改写新命令 */
        update(distance) {
          const latest = meshStore.getState()
          if (latest?.extrusion === extrusion && distance !== latest.distance)
            setMesh({ ...latest, distance })
        },
        /* distance 为空表示取消，先消费命令再提交，连续点击只发布一次 */
        finish(distance) {
          if (meshStore.getState()?.extrusion !== extrusion) return
          const released = { ...current, hover: null, releaseError: null }
          setMesh(released)
          if (distance === null) return
          const releaseError = commit(reference, source, current, distance)
          if (releaseError && meshStore.getState() === released)
            setMesh({ ...released, releaseError })
        },
      }
      setMesh({
        nodeId: current.nodeId,
        mode: current.mode,
        tool: 'extrude',
        extrusion,
        source,
        selected: current.selected,
        hover: null,
        snapping: current.snapping,
      })
    },
    /* mode 只在网格会话内切换，外部不能借此启动编辑 */
    changeMeshMode(mode: MeshMode) {
      const current = meshStore.getState()
      if (!current || current.mode === mode) return
      current.drag?.cancel()
      setMesh({
        nodeId: current.nodeId,
        mode,
        tool: 'transform',
        selected: null,
        hover: null,
        snapping: current.snapping,
      })
    },
    selection,
    selectLevelNode,
    activeToolId: drawTool?.id ?? (placement.intent === 'create' ? placement.activeType : null),
    feedback: mesh ? meshFeedback(mesh) : drawTool ? drawing.feedback : placement.feedback,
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
      numeric: placement.numeric,
      updateNumber: placement.updateNumber,
      preview: placement.preview,
      replacedNodeId: placement.replacedNodeId,
      snapping: placement.snapping,
    },
  }
}
