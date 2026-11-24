/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */
// 摆放协调器

import type { FloorPlacementResult } from '@gl/core'
import type { SceneDocument } from '@gl/core/schema'
import type { PlanPoint } from '@gl/viewer-web'
import { useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'

export type PlacementNode = SceneDocument['nodes'][string] & {
  position: readonly [number, number, number]
}

/* 提交 candidate 后返回失败原因，成功时返回 null */
type PlacementCommit = (candidate: PlacementNode) => string | null

/* 检查 candidate 的落点，movingNodeId 是移动时应排除的原节点 */
type PlacementValidation = (candidate: PlacementNode, movingNodeId?: string) => FloorPlacementResult

interface EvaluatedPlacement {
  candidate: PlacementNode
  result: FloorPlacementResult
}

interface PlacementDraft {
  node: PlacementNode
  intent: 'create' | 'move'
  commit: PlacementCommit
  placement: EvaluatedPlacement | null
  error: string | null
}

export type PlacementPreviewSource = Pick<
  StoreApi<PlacementDraft | null>,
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
      return '在 3D 视口选择落点，Esc 取消'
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
 * validatePlacement 提供两种操作共用的落点校验
 */
export function useNodePlacement(
  onCommit: PlacementCommit,
  validatePlacement: PlacementValidation,
) {
  const [store] = useState(
    /* 每个编辑会话持有独立的摆放草稿来源 */
    () =>
      createStore<PlacementDraft | null>(
        /* 初始状态等待用户选择构件 */
        () => null,
      ),
  )
  const intent = useStore(
    store,
    /* 侧栏和工具互斥由草稿意图派生 */
    (draft) => draft?.intent ?? null,
  )
  const referenceHeight = useStore(
    store,
    /* 用草稿锚点高度定位落点参考面 */
    (draft) => draft?.node.position[1] ?? 0,
  )
  const replacedNodeId = useStore(
    store,
    /* 移动候选出现时由草稿接管原构件的显示 */
    (draft) => (draft?.intent === 'move' && draft.placement ? draft.node.id : null),
  )
  const active = intent !== null
  const feedback = useStore(store, getPlacementFeedback)
  const preview: PlacementPreviewSource = store

  useEffect(
    /* 工具激活时接收 Esc，退出或卸载时移除监听 */
    () => {
      if (!active) return

      /* 由 event 判断是否取消当前摆放 */
      function cancelOnEscape(event: KeyboardEvent) {
        if (event.key !== 'Escape') return
        event.preventDefault()
        store.setState(null, true)
      }

      window.addEventListener('keydown', cancelOnEscape)
      /* 局部工具释放它注册的取消入口 */
      return () => window.removeEventListener('keydown', cancelOnEscape)
    },
    [active, store],
  )

  /* 以 node 建立待落点草稿，moveCommit 提供移动原构件时的提交入口 */
  function startPlacement(node: PlacementNode, moveCommit?: PlacementCommit) {
    store.setState(
      {
        node,
        intent: moveCommit ? 'move' : 'create',
        commit: moveCommit ?? onCommit,
        placement: null,
        error: null,
      },
      true,
    )
  }

  /* 将 draft 和本次 point 合成候选，移动时从校验中排除原节点 */
  function evaluatePlacement(draft: PlacementDraft, point: PlanPoint): EvaluatedPlacement {
    const candidate = positionNode(draft.node, point)
    const movingNodeId = draft.intent === 'move' ? draft.node.id : undefined
    return { candidate, result: validatePlacement(candidate, movingNodeId) }
  }

  /* 更新当前 point，离开参考面时传 null 清除预览 */
  function updatePoint(point: PlanPoint | null) {
    const draft = store.getState()
    if (!draft || (!point && !draft.placement)) return

    const placement = point ? evaluatePlacement(draft, point) : null
    const previous = draft.placement
    const samePoint =
      point?.[0] === previous?.candidate.position[0] &&
      point?.[1] === previous?.candidate.position[2]
    const error =
      samePoint && placement?.result.status === previous?.result.status ? draft.error : null
    store.setState({ ...draft, placement, error }, true)
  }

  /* 用短点击当时的 point 提交，失败后可继续调整落点 */
  function confirmPlacement(point: PlanPoint) {
    const draft = store.getState()
    if (!draft) return

    const placement = evaluatePlacement(draft, point)
    const valid = placement.result.status === 'clear'
    const error = valid ? draft.commit(placement.candidate) : null
    store.setState(valid && error === null ? null : { ...draft, placement, error }, true)
  }

  return {
    active,
    intent,
    referenceHeight,
    replacedNodeId,
    preview,
    feedback,
    startPlacement,
    updatePoint,
    confirmPlacement,
  }
}
