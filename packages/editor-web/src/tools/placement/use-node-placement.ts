/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */
/** 摆放协调器，管理构件新建与移动的草稿、吸附和确认
 *  主要负责构件得hover和选中状态，鼠标当前悬停在哪个构件，当前选中了哪个构件，2D，3D同步hoverh和选中状态
 *
 */

import {
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type NodeDefinition,
  type NodeRegistry,
  snapPointToGrid,
} from '@gl/core'
import type { SceneDocument } from '@gl/core/schema'
import type { MeshPreviewSource, PlanPoint, PlanReference, PlanScreenDistance } from '@gl/viewer-web'
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'
import {
  type GridStep,
  getNextGridStep,
  listenForSnappingShortcuts,
  snapRotationAngle,
} from '../snapping/snapping-shortcuts'

export type PlacementNode = SceneDocument['nodes'][string] & {
  position: readonly [number, number, number]
}

/* 提交 candidate 后返回失败原因，成功时返回 null */
export type PlacementCommit = (candidate: PlacementNode) => string | null

/* 按 alignmentMode 解析 candidate 的对齐与碰撞，movingNodeId 是移动时排除的原节点 */
export type PlacementValidation = (
  candidate: PlacementNode,
  movingNodeId?: string,
  alignmentMode?: FloorAlignmentMode,
) => FloorPlacementResult

const nextSnappingMode = { grid: 'lines', lines: 'off', off: 'grid' } as const

export type PlacementSnappingMode = keyof typeof nextSnappingMode
type PlacementView = '2d' | '3d'

/** text 是属性栏原文，摆放与侧面编辑都只接受有限十进制数，拒绝空串和非零尾数下溢 */
export function parsePlacementNumber(text: string) {
  const value = Number(text)
  const decimal = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:e[+-]?\d+)?$/i.exec(text.trim())
  if (decimal && Number.isFinite(value) && (value !== 0 || !/[1-9]/.test(decimal[1]!))) return value
}

export interface PlacementSnapping {
  mode: PlacementSnappingMode
  step: GridStep
}

interface EvaluatedPlacement {
  candidate: PlacementNode
  /** 与主候选共用同一帧的联动显示，不进入正式提交 */
  related?: readonly ReturnType<MeshPreviewSource['getSnapshot']>[]
  rawAngle?: number
  rotationDelta?: number
  result: FloorPlacementResult
}

export interface PlacementGesture {
  /** 形状取点由领域解释原始楼层坐标，预览使用候选几何，不平移原始模型 */
  shape?: {
    /** 取点开始时锁定与本次形状编辑联动的正式节点 */
    neighbors?: readonly SceneDocument['nodes'][string][]
    evaluate: (point: PlanPoint, snapping: PlacementSnapping, cuts: number) => EvaluatedPlacement
    hint: string
    /** 分段工具保留正式本体，切线和读数由领域显示贡献提供 */
    division?: {
      maxCuts: number
      plan: (candidate: PlacementNode, valid: boolean, pixelsPerMeter: number, heading: number) => ReactNode
      scene: (candidate: PlacementNode, valid: boolean, reference: PlanReference) => ReactNode
    }
    numeric?: {
      initial: number
      evaluate: (value: number) => EvaluatedPlacement
    }
  }
  /** point 是常规落点，alignmentMode 控制参考线，snapPoint 保留网格取整前的指针，关闭吸附时为 null */
  evaluateMove?: (point: PlanPoint, alignmentMode?: FloorAlignmentMode, snapPoint?: PlanPoint | null) => EvaluatedPlacement
  cancelDrag?: () => void
  rotation?: {
    start: PlanPoint
    initial: number
    free: boolean
    angleAt: (point: PlanPoint) => number
  }
}

interface PlacementDraft extends PlacementGesture {
  cuts?: number
  free?: boolean
  node: PlacementNode
  intent: 'create' | 'move'
  commit: PlacementCommit
  snapProfile: NodeDefinition['snapProfile']
  /** 开始输入后由数值接管预览，允许暂存负号和小数点 */
  numericText?: string
  rawPoint: PlanPoint | null
  pointView: PlacementView | null
  placement: EvaluatedPlacement | null
  error: string | null
}

interface PlacementState {
  releaseError: string | null
  draft: PlacementDraft | null
  snapping: PlacementSnapping
}

export type PlacementPreviewSource = Pick<
  StoreApi<PlacementState>,
  'getInitialState' | 'getState' | 'subscribe'
>

/* 用平面落点更新 node 的局部 XZ，保留原有高度和其他参数 */
function positionNode(node: PlacementNode, [x, z]: PlanPoint): PlacementNode {
  return { ...node, position: [x, node.position[1], z] }
}

/* 从 draft 选取当前视口的操作提示，供外层订阅文本变化 */
function getPlacementFeedback(draft: PlacementDraft | null) {
  if (!draft) return null
  if (draft.error) return draft.error

  const result = draft.placement?.result
  if (draft.cuts && result?.status === 'clear')
    return `${draft.cuts} 刀 · ${draft.cuts + 1} 段 · ${draft.shape!.hint}`
  if (draft.shape && (!result || result.status === 'clear'))
    return draft.numericText === undefined ? draft.shape.hint : null
  if (draft.rotation && (!result || result.status === 'clear'))
    return draft.rotation.free ? '自由旋转 · 松开 Alt 恢复吸附' : '15° 吸附 · 按住 Alt 自由旋转'
  switch (result?.status) {
    case undefined:
      return '在视口选择落点，Esc 取消'
    case 'clear':
      return draft.intent === 'move' ? '左键确认移动，Esc 取消' : '左键放置，Esc 取消'
    case 'unsupported':
      return '当前构件不支持楼层摆放'
    case 'invalid':
      return result.reason
    case 'conflict':
      return result.approximate ? '与同层构件的包围盒重叠' : '与同层构件重叠'
  }
}

/*
 * 管理新建和移动的共享落点流程，onCommit 是创建构件时的正式提交入口
 * validatePlacement 提供两种操作共用的落点校验，registry 提供构件的吸附能力
 */
export function useNodePlacement(
  onCommit: PlacementCommit,
  validatePlacement: PlacementValidation,
  registry: NodeRegistry,
) {
  const [store] = useState(
    /* 每个编辑会话拥有独立的草稿和楼层吸附设置 */
    () =>
      createStore<PlacementState>(
        /* 新会话默认使用半米网格 */
        () => ({ draft: null, releaseError: null, snapping: { mode: 'grid', step: 0.5 } }),
      ),
  )
  const intent = useStore(
    store,
    /* 侧栏和工具互斥由草稿意图派生 */
    ({ draft }) => draft?.intent ?? null,
  )
  const activeType = useStore(
    store,
    /* 视口按摆放构件的类型检查自己是否能显示候选 */
    ({ draft }) => draft?.node.type ?? null,
  )
  const activeNodeId = useStore(
    store,
    /* 用当前候选的 ID 识别捕获期间切换的输入任务 */
    ({ draft }) => draft?.node.id ?? null,
  )
  const referenceHeight = useStore(
    store,
    /* 用草稿锚点高度定位落点参考面 */
    ({ draft }) => draft?.node.position[1] ?? 0,
  )
  const replacedNodeId = useStore(
    store,
    /* 移动候选出现时由草稿接管原构件的显示 */
    ({ draft }) => (draft?.intent === 'move' && draft.placement && !draft.cuts ? draft.node.id : null),
  )
  const capturedNode = useStore(
    store,
    /* 捕获期间维持原手柄挂载，屏蔽普通视口取点 */
    ({ draft }) => (draft?.cancelDrag ? draft.node : null),
  )
  const active = intent !== null
  const division = useStore(store, /** 只在分段工具切换时重新绑定输入 */ ({ draft }) => draft?.shape?.division)
  const lastSurface = useRef<PlanScreenDistance | undefined>(undefined)
  const numeric = useStore(store, /** 只有形状工具能提供数值入口 */ ({ draft }) => draft?.shape?.numeric)
  const numericText = useStore(store, /** 指针移动不触发输入框更新 */ ({ draft }) => draft?.numericText)
  const feedback = useStore(
    store,
    /* 仅订阅当前草稿对应的提示文字 */
    ({ draft, releaseError }) => getPlacementFeedback(draft) ?? releaseError,
  )
  const snapping = useStore(store, /** 端点和摆放共用会话档位 */ (state) => state.snapping)
  const showSnapping = useStore(
    store,
    /** 仅支持吸附的摆放草稿显示控件 */ ({ draft }) => !!draft?.snapProfile,
  )
  const preview: PlacementPreviewSource = store

  const cycleSnappingShortcut = useEffectEvent(
    /* 键盘和按钮调用同一组切换操作，使用当前工具和校验回调 */
    (key: 'Shift' | 'Control') => {
      if (key === 'Shift') cycleSnappingMode()
      else cycleGridStep()
    },
  )

  useEffect(
    /* 工具激活时接收 Esc 和独立的修饰键轻按 */
    () => {
      if (!active) return

      return listenForSnappingShortcuts(cycleSnappingShortcut, cancelPlacement)
    },
    [active, store],
  )

  useEffect(
    /** 单个滚轮刻度改变一刀，触控板连续滚动按累计像素换算，Ctrl 滚轮保留缩放 */
    () => {
      if (!division) return
      const { maxCuts } = division
      const events = new AbortController()
      let last = -Infinity
      let travel = 0
      /** event 只接管编辑画布，菜单和侧栏保持原滚动行为 */
      function wheel(event: WheelEvent) {
        if (event.ctrlKey || !(event.target instanceof Element) ||
            !event.target.closest('[data-editor-viewport] canvas, [data-editor-viewport] svg[role="group"]')) return
        const { draft, snapping } = store.getState()
        if (!draft?.cuts || draft.shape?.division !== division) return
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!event.deltaY) return
        const fresh = event.timeStamp - last > 80 || event.deltaMode !== 0
        last = event.timeStamp
        travel = fresh ? 0 : travel + event.deltaY
        const steps = fresh ? Math.sign(event.deltaY) : Math.trunc(travel / 60)
        if (!fresh) travel -= steps * 60
        const cuts = Math.min(maxCuts, Math.max(1, draft.cuts - steps))
        if (cuts === draft.cuts) return
        const point = cuts === 1 && lastSurface.current
          ? divisionPoint(lastSurface.current, draft.node.id) : null
        updateSnapping({ ...draft, cuts, rawPoint: point ?? draft.rawPoint }, snapping)
      }
      /** event 让静止指针也能通过 Alt 临时关闭吸附 */
      function free(event: KeyboardEvent) {
        if (event.key !== 'Alt' || event.repeat) return
        const { draft, snapping } = store.getState()
        if (draft?.cuts) updateSnapping({ ...draft, free: event.altKey }, snapping)
      }
      window.addEventListener('wheel', wheel, { capture: true, passive: false, signal: events.signal })
      window.addEventListener('keydown', free, { signal: events.signal })
      window.addEventListener('keyup', free, { signal: events.signal })
      window.addEventListener('blur', cancelPlacement, { signal: events.signal })
      return /** 工具退出时恢复相机输入 */ () => {
        lastSurface.current = undefined
        events.abort()
      }
    },
    [division, store],
  )

  const changeRotationMode = useEffectEvent(
    /* event 只切换当前旋转的步进，不改变移动网格设置 */
    (event: KeyboardEvent) => {
      const { draft, snapping } = store.getState()
      if (event.key !== 'Alt' || !draft?.rotation) return
      event.preventDefault()
      const free = event.type === 'keydown'
      if (free === draft.rotation.free) return
      updateSnapping({ ...draft, rotation: { ...draft.rotation, free } }, snapping)
    },
  )
  useEffect(
    /* 按下或释放 Alt 时即使指针静止也重新评估同一落点 */
    () => {
      if (!capturedNode) return
      const events = new AbortController()
      window.addEventListener('keydown', changeRotationMode, { signal: events.signal })
      window.addEventListener('keyup', changeRotationMode, { signal: events.signal })
      /* 手势结束后撤销两种按键监听 */
      return () => events.abort()
    },
    [capturedNode],
  )

  /* 以 node 建立待落点草稿，moveCommit 提供变换提交入口，gesture 持有本次捕获和旋转取点规则 */
  function startPlacement(
    node: PlacementNode,
    moveCommit?: PlacementCommit,
    gesture?: PlacementGesture,
  ) {
    const split = gesture?.shape?.division
    const point: PlanPoint | null = split ? [node.position[0], node.position[2]] : null
    store.setState({
      releaseError: null,
      draft: {
        ...gesture,
        node, //当前构建
        intent: moveCommit ? 'move' : 'create', //是新建的还是移动的
        commit: moveCommit ?? onCommit, // 确认回调
        snapProfile: gesture?.rotation || (gesture?.shape && !split) ? undefined : registry.get(node.type)?.snapProfile,
        cuts: split ? 1 : undefined,
        rawPoint: point, // 鼠标原始落点
        pointView: null, // 哪个视口提供的落点
        placement: point ? gesture!.shape!.evaluate(point, { ...store.getState().snapping, mode: 'off' }, 1) : null, // 计算后的摆放结果
        error: null, // 错误信息
      },
    })
  }

  /* 清除新建或移动草稿及其反馈，保留会话的吸附设置 */
  function cancelPlacement() {
    const { draft, releaseError } = store.getState()
    if (!draft && !releaseError) return
    store.setState({ draft: null, releaseError: null })
    draft?.cancelDrag?.()
  }

  /* 用 snapping 解析本次 point 后校验候选，移动时排除 draft 的原节点 */
  function evaluatePlacement(
    draft: PlacementDraft,
    point: PlanPoint,
    snapping: PlacementSnapping,
  ): EvaluatedPlacement {
    if (draft.shape) return draft.shape.evaluate(point, draft.free ? { ...snapping, mode: 'off' } : snapping, draft.cuts ?? 1)
    if (draft.rotation) {
      const { initial, free, angleAt } = draft.rotation
      /* 以抓取方向为零点，沿用领域返回的最短有向夹角，不累计圈数 */
      const previous = draft.placement?.rawAngle ?? 0
      /* 指针与原点重合时没有方位，保持上一有效方向 */
      const [x, , z] = draft.node.position
      const rawAngle = point[0] === x && point[1] === z ? previous : angleAt(point)
      const delta = snapRotationAngle(rawAngle, free)
      const total = initial + delta
      /* 提交等价的主值角，零位移不改写原始朝向 */
      const rotation =
        delta && Math.abs(total) > Math.PI ? Math.atan2(Math.sin(total), Math.cos(total)) : total
      const candidate = { ...draft.node, rotation }
      return {
        candidate,
        rawAngle,
        rotationDelta: delta,
        result: validatePlacement(candidate, draft.node.id),
      }
    }
    const resolvedPoint =
      draft.snapProfile && snapping.mode === 'grid' ? snapPointToGrid(point, snapping.step) : point
    const alignmentMode = draft.snapProfile
      ? snapping.mode === 'lines'
        ? 'snap'
        : 'reference'
      : undefined
    if (draft.evaluateMove)
      return draft.evaluateMove(resolvedPoint, alignmentMode, snapping.mode === 'off' ? null : point)
    const candidate = positionNode(draft.node, resolvedPoint)
    const movingNodeId = draft.intent === 'move' ? draft.node.id : undefined
    const result = validatePlacement(candidate, movingNodeId, alignmentMode)
    const [dx, dz] = 'alignment' in result ? (result.alignment?.offset ?? [0, 0]) : [0, 0]
    return {
      candidate:
        dx || dz
          ? positionNode(candidate, [resolvedPoint[0] + dx, resolvedPoint[1] + dz])
          : candidate,
      result,
    }
  }

  /** measure 先命中最前面的可见构件，再检查是否为正在切割的 id */
  function divisionPoint(measure: PlanScreenDistance, id: string) {
    const hit = measure.pickSurface?.(/** 具名网格对应正式节点 */ (name) => !!name)
    return hit?.nodeId === id ? hit.point : null
  }

  /** measure 保留最近一次指针投影，view 区分输入来源，confirm 只在点击时复核真实命中 */
  function divisionInput(measure: PlanScreenDistance | undefined, view: PlacementView, confirm = false) {
    const { draft } = store.getState()
    lastSurface.current = measure
    if (!measure || !draft?.cuts || (!confirm && draft.cuts > 1)) return
    const point = divisionPoint(measure, draft.node.id)
    if (!point) return
    if (confirm) confirmPlacement(point, view)
    else updatePoint(point, view)
  }

  /* 用 view 的 point 更新预览，各视口只清除自己提供的落点 */
  function updatePoint(point: PlanPoint | null, view: PlacementView) {
    const { draft, snapping } = store.getState()
    if (draft?.cuts && !point) return
    if (!draft || draft.numericText !== undefined || (!point && draft.pointView !== view)) return

    const placement = point ? evaluatePlacement(draft, point, snapping) : null
    const previous = draft.placement
    const samePoint =
      placement?.candidate.rotation === previous?.candidate.rotation &&
      placement?.candidate.position[0] === previous?.candidate.position[0] &&
      placement?.candidate.position[2] === previous?.candidate.position[2]
    const error =
      samePoint && placement?.result.status === previous?.result.status ? draft.error : null
    store.setState({
      draft: { ...draft, rawPoint: point, pointView: point ? view : null, placement, error },
    })
  }

  /* 布局切换时清除当前来源的落点，保留已启用的工具和吸附设置 */
  function clearPoint() {
    if (store.getState().draft?.cancelDrag) return cancelPlacement()
    const view = store.getState().draft?.pointView
    if (view) updatePoint(null, view)
  }

  /* 应用 snapping，并从 draft 的原始落点刷新当前预览 */
  function updateSnapping(draft: PlacementDraft | null, snapping: PlacementSnapping) {
    if (!draft) {
      store.setState({ snapping })
      return
    }
    const { rawPoint } = draft
    const placement = rawPoint ? evaluatePlacement(draft, rawPoint, snapping) : null
    store.setState({ snapping, draft: { ...draft, placement, error: null } })
  }

  /* 在当前楼层工具的网格、对齐线和关闭吸附之间切换 */
  function cycleSnappingMode() {
    const { draft, snapping } = store.getState()
    if (draft && !draft.snapProfile) return
    updateSnapping(draft, { ...snapping, mode: nextSnappingMode[snapping.mode] })
  }

  /* 在启用网格吸附时轮换步长，预览随新步长刷新 */
  function cycleGridStep() {
    const { draft, snapping } = store.getState()
    if ((draft && !draft.snapProfile) || snapping.mode !== 'grid') return
    updateSnapping(draft, { ...snapping, step: getNextGridStep(snapping.step) })
  }

  /* 用 view 的最终 point 提交，菜单失败可继续取点，手柄释放只保留失败原因 */
  function confirmPlacement(point: PlanPoint, view: PlacementView) {
    const { draft, snapping } = store.getState()
    if (!draft || draft.numericText !== undefined) return
    finishPlacement({ ...draft, rawPoint: point, pointView: view }, evaluatePlacement(draft, point, snapping))
  }

  /** text 保留用户原文，confirm 为真时按当前值确认，空串和非法数值不能被当作零 */
  function updateNumber(text: string, confirm = false) {
    const { draft } = store.getState()
    const input = draft?.shape?.numeric
    if (!draft || !input) return
    const value = parsePlacementNumber(text)
    const valid = value !== undefined
    const placement = valid ? input.evaluate(value) : null
    const next = {
      ...draft,
      numericText: text,
      rawPoint: null,
      pointView: null,
      placement,
      error: valid ? null : '请输入有效数值',
    }
    if (confirm && placement) finishPlacement(next, placement)
    else store.setState({ draft: next })
  }

  /** draft 锁定操作来源，placement 是两种输入共用的最终候选，失败保留菜单草稿 */
  function finishPlacement(draft: PlacementDraft, placement: EvaluatedPlacement) {
    const valid = placement.result.status === 'clear'
    const error = valid ? draft.commit(placement.candidate) : null
    const failed = !valid || error !== null
    const next = { ...draft, placement, error }
    store.setState({
      draft: failed && !draft.cancelDrag ? next : null,
      releaseError: failed && draft.cancelDrag ? getPlacementFeedback(next) : null,
    })
  }

  return {
    active,
    division,
    divisionInput,
    capturedNode,
    intent,
    activeType,
    activeNodeId,
    referenceHeight,
    replacedNodeId,
    preview,
    feedback,
    snapping: { ...snapping, showSnapping, cycleSnappingMode, cycleGridStep },
    startPlacement,
    cancelPlacement,
    updatePoint,
    clearPoint,
    confirmPlacement,
    updateNumber,
    numeric: numeric && { text: numericText, cancel: cancelPlacement },
  }
}
