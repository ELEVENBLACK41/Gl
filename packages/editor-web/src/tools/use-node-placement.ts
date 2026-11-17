/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */
// 协调器

import type { createSceneStore } from '@gl/core'
import type { SceneDocument } from '@gl/core/schema'
import type { PlanPoint } from '@gl/viewer-web'
import { type ReactNode, useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'

export type PlacementNode = SceneDocument['nodes'][string] & {
  position: readonly [number, number, number]
}

interface PlacementDraft {
  node: PlacementNode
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
  return (
    draft && (draft.error ?? (draft.point ? '左键放置，Esc 取消' : '在 3D 视口选择落点，Esc 取消'))
  )
}

/* 管理一次构件摆放，onCommit 校验并发布最终节点 */
export function useNodePlacement(onCommit: ReturnType<typeof createSceneStore>['addNode']) {
  const [store] = useState(
    /* 每个编辑会话持有独立的摆放草稿来源 */
    () =>
      createStore<PlacementDraft | null>(
        /* 初始状态等待用户选择构件 */
        () => null,
      ),
  )
  const active = useStore(
    store,
    /* 侧栏只订阅工具是否激活 */
    (draft) => draft !== null,
  )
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

  /* 以 node 为模板进入待落点状态，content 是宿主提供的固定预览内容 */
  function startPlacement(node: PlacementNode, content: ReactNode) {
    store.setState({ node, preview: content, point: null, error: null }, true)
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
    const result = onCommit(positionNode(draft.node, point))
    store.setState(
      result.success
        ? null
        : { ...draft, point, error: result.error.issues[0]?.message ?? '无法放置构件' },
      true,
    )
  }

  return { active, preview, feedback, startPlacement, updatePoint, confirmPlacement }
}
