/* 最后修改时间：2026-12-01；Edit By 性感蟑螂-Sliye */
// 摆放协调器

import {
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type NodeDefinition,
  type NodeRegistry,
  snapPointToGrid,
} from '@gl/core'
import type { SceneDocument } from '@gl/core/schema'
import type { PlanPoint } from '@gl/viewer-web'
import { useEffect, useEffectEvent, useState } from 'react'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'

export type PlacementNode = SceneDocument['nodes'][string] & {
  position: readonly [number, number, number]
}

/* 提交 candidate 后返回失败原因，成功时返回 null */
type PlacementCommit = (candidate: PlacementNode) => string | null

/* 按 alignmentMode 解析 candidate 的对齐与碰撞，movingNodeId 是移动时排除的原节点 */
type PlacementValidation = (
  candidate: PlacementNode,
  movingNodeId?: string,
  alignmentMode?: FloorAlignmentMode,
) => FloorPlacementResult

/* 两种工具沿用相同的米制网格档位 */
const gridSteps = [0.5, 0.25, 0.1, 0.05] as const

/* step 是当前米制间距，最后一档回到首档 */
export function getNextGridStep(step: number) {
  const index = gridSteps.findIndex(/* value 是候选档位 */ (value) => value === step)
  return gridSteps[(index + 1) % gridSteps.length]!
}

/* onShortcut 接收独立轻按的修饰键，onEscape 由接管退出键的工具提供 */
export function listenForSnappingShortcuts(
  onShortcut: (key: 'Shift' | 'Control') => void,
  onEscape?: () => void,
) {
  let pendingTap: 'Shift' | 'Control' | null = null

  /* event 为 Esc 时取消草稿，其他键用于识别是否形成组合键 */
  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && onEscape) {
      event.preventDefault()
      onEscape()
      pendingTap = null
      return
    }
    if (event.repeat && event.key === pendingTap) return
    pendingTap = null
    if (event.defaultPrevented || event.altKey || event.metaKey) return

    const target = event.target
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.closest('input, textarea, select'))
    ) {
      return
    }
    if (event.key === 'Shift' && !event.ctrlKey) pendingTap = 'Shift'
    if (event.key === 'Control' && !event.shiftKey) pendingTap = 'Control'
  }

  /* 只有单独按下并释放的 event 才触发切换 */
  function handleKeyUp(event: KeyboardEvent) {
    if (event.key !== pendingTap) return
    const key = pendingTap
    pendingTap = null
    if (!event.defaultPrevented) onShortcut(key)
  }

  /* 失焦或指针参与导航时，取消待识别的修饰键轻按 */
  function clearPendingTap() {
    pendingTap = null
  }

  window.addEventListener('keydown', handleKeyDown)
  window.addEventListener('keyup', handleKeyUp)
  window.addEventListener('blur', clearPendingTap)
  window.addEventListener('wheel', clearPendingTap, true)
  window.addEventListener('pointerup', clearPendingTap, true)
  window.addEventListener('pointerdown', clearPendingTap, true)
  /* 工具结束时释放自己的键盘入口 */
  return () => {
    window.removeEventListener('keydown', handleKeyDown)
    window.removeEventListener('keyup', handleKeyUp)
    window.removeEventListener('blur', clearPendingTap)
    window.removeEventListener('wheel', clearPendingTap, true)
    window.removeEventListener('pointerup', clearPendingTap, true)
    window.removeEventListener('pointerdown', clearPendingTap, true)
  }
}

const nextSnappingMode = { grid: 'lines', lines: 'off', off: 'grid' } as const

export type PlacementSnappingMode = keyof typeof nextSnappingMode
type PlacementView = '2d' | '3d'

interface PlacementSnapping {
  mode: PlacementSnappingMode
  step: (typeof gridSteps)[number]
}

interface EvaluatedPlacement {
  candidate: PlacementNode
  result: FloorPlacementResult
}

interface PlacementDraft {
  node: PlacementNode
  intent: 'create' | 'move'
  commit: PlacementCommit
  snapProfile: NodeDefinition['snapProfile']
  rawPoint: PlanPoint | null
  pointView: PlacementView | null
  placement: EvaluatedPlacement | null
  error: string | null
}

interface PlacementState {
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
        () => ({ draft: null, snapping: { mode: 'grid', step: 0.5 } }),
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
    ({ draft }) => (draft?.intent === 'move' && draft.placement ? draft.node.id : null),
  )
  const active = intent !== null
  const feedback = useStore(
    store,
    /* 仅订阅当前草稿对应的提示文字 */
    ({ draft }) => getPlacementFeedback(draft),
  )
  const snapping = useStore(
    store,
    /* 支持吸附的活动草稿才显示相关控件 */
    ({ draft, snapping }) => (draft?.snapProfile ? snapping : null),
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

  /* 以 node 建立待落点草稿，moveCommit 提供移动原构件时的提交入口 */
  function startPlacement(node: PlacementNode, moveCommit?: PlacementCommit) {
    store.setState({
      draft: {
        node,
        intent: moveCommit ? 'move' : 'create',
        commit: moveCommit ?? onCommit,
        snapProfile: registry.get(node.type)?.snapProfile,
        rawPoint: null,
        pointView: null,
        placement: null,
        error: null,
      },
    })
  }

  /* 清除新建或移动草稿及其反馈，保留会话的吸附设置 */
  function cancelPlacement() {
    if (store.getState().draft) store.setState({ draft: null })
  }

  /* 用 snapping 解析本次 point 后校验候选，移动时排除 draft 的原节点 */
  function evaluatePlacement(
    draft: PlacementDraft,
    point: PlanPoint,
    snapping: PlacementSnapping,
  ): EvaluatedPlacement {
    const resolvedPoint =
      draft.snapProfile && snapping.mode === 'grid' ? snapPointToGrid(point, snapping.step) : point
    const candidate = positionNode(draft.node, resolvedPoint)
    const movingNodeId = draft.intent === 'move' ? draft.node.id : undefined
    const alignmentMode = draft.snapProfile
      ? snapping.mode === 'lines'
        ? 'snap'
        : 'reference'
      : undefined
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

  /* 用 view 的 point 更新预览，各视口只清除自己提供的落点 */
  function updatePoint(point: PlanPoint | null, view: PlacementView) {
    const { draft, snapping } = store.getState()
    if (!draft || (!point && draft.pointView !== view)) return

    const placement = point ? evaluatePlacement(draft, point, snapping) : null
    const previous = draft.placement
    const samePoint =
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
    const view = store.getState().draft?.pointView
    if (view) updatePoint(null, view)
  }

  /* 应用 snapping，并从 draft 的原始落点刷新当前预览 */
  function updateSnapping(draft: PlacementDraft, snapping: PlacementSnapping) {
    const { rawPoint } = draft
    const placement = rawPoint ? evaluatePlacement(draft, rawPoint, snapping) : null
    store.setState({ snapping, draft: { ...draft, placement, error: null } })
  }

  /* 在当前楼层工具的网格、对齐线和关闭吸附之间切换 */
  function cycleSnappingMode() {
    const { draft, snapping } = store.getState()
    if (!draft?.snapProfile) return
    updateSnapping(draft, { ...snapping, mode: nextSnappingMode[snapping.mode] })
  }

  /* 在启用网格吸附时轮换步长，预览随新步长刷新 */
  function cycleGridStep() {
    const { draft, snapping } = store.getState()
    if (!draft?.snapProfile || snapping.mode !== 'grid') return
    updateSnapping(draft, { ...snapping, step: getNextGridStep(snapping.step) })
  }

  /* 用 view 短点击当时的 point 提交，失败后保留这次候选以继续调整 */
  function confirmPlacement(point: PlanPoint, view: PlacementView) {
    const { draft, snapping } = store.getState()
    if (!draft) return

    const placement = evaluatePlacement(draft, point, snapping)
    const valid = placement.result.status === 'clear'
    const error = valid ? draft.commit(placement.candidate) : null
    store.setState({
      draft:
        valid && error === null
          ? null
          : { ...draft, rawPoint: point, pointView: view, placement, error },
    })
  }

  return {
    active,
    intent,
    activeType,
    activeNodeId,
    referenceHeight,
    replacedNodeId,
    preview,
    feedback,
    snapping: snapping && { ...snapping, cycleSnappingMode, cycleGridStep },
    startPlacement,
    cancelPlacement,
    updatePoint,
    clearPoint,
    confirmPlacement,
  }
}
