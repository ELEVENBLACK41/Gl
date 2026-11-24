/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */
// 摆放协调器

import type { SceneDocument } from '@gl/core/schema'
import type { PlanPoint } from '@gl/viewer-web'
import { type ReactNode, useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'

export type PlacementNode = SceneDocument['nodes'][string] & {
  position: readonly [number, number, number]
}

/* 提交 candidate 后返回失败原因，成功时返回 null */
type PlacementCommit = (candidate: PlacementNode) => string | null

interface PlacementDraft {
  node: PlacementNode
  intent: 'create' | 'move'
  commit: PlacementCommit
  preview: ReactNode
  point: PlanPoint | null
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
  if (!draft.point) return '在 3D 视口选择落点，Esc 取消'
  return draft.intent === 'move' ? '左键确认移动，Esc 取消' : '左键放置，Esc 取消'
}

/* 管理新建和移动的共享落点流程，onCommit 是创建构件时的正式提交入口 */
export function useNodePlacement(onCommit: PlacementCommit) {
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
    (draft) => (draft?.intent === 'move' && draft.point ? draft.node.id : null),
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

  /* 以 node 和 content 建立待落点草稿，moveCommit 提供移动原构件时的提交入口 */
  function startPlacement(node: PlacementNode, content: ReactNode, moveCommit?: PlacementCommit) {
    store.setState(
      {
        node,
        intent: moveCommit ? 'move' : 'create',
        commit: moveCommit ?? onCommit,
        preview: content,
        point: null,
        error: null,
      },
      true,
    )
  }

  /* 更新当前 point，离开参考面时传 null 清除预览 */
  function updatePoint(point: PlanPoint | null) {
    const draft = store.getState()
    if (!draft || (draft.point?.[0] === point?.[0] && draft.point?.[1] === point?.[1])) return
    store.setState({ ...draft, point, error: null }, true)
  }

  /* 用短点击当时的 point 提交，失败后可继续调整落点 */
  function confirmPlacement(point: PlanPoint) {
    const draft = store.getState()
    if (!draft) return
    const error = draft.commit(positionNode(draft.node, point))
    store.setState(error === null ? null : { ...draft, point, error }, true)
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
