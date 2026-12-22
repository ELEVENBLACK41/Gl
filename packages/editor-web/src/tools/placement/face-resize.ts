/** 管理选中构件的一次侧面拖动，合并指针输入并向两侧和属性面板发布同一份预览 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { createStore } from 'zustand/vanilla'

export type ResizeFace = 'A' | 'B'
type Action = 'resize' | 'move'
type Display = { node: SceneSnapshot['nodes'][string]; reason?: string; conflictId?: string }

/** initial 为正式显示，prepare 在按下时锁定面并准备本次测量，confirm 用抓取面和松手总位移复核提交 */
export function createFaceResize<T extends Display>(
  initial: T,
  prepare: (face: ResizeFace, action: Action) => (distance: number) => T,
  confirm: (face: ResizeFace, distance: number, action: Action) => void,
) {
  const store = createStore<T & { face?: ResizeFace; action?: Action }>(
    /** 初始不占用手势 */ () => initial,
  )
  let active:
    | { face: ResizeFace; action: Action; release: () => void; evaluate: (distance: number) => T }
    | undefined
  let frame: number | undefined
  let latest: (() => number | null) | undefined

  /** face、release 和 action 分别锁定抓取侧、指针释放入口和操作，另一视口不能抢占 */
  function start(face: ResizeFace, release: () => void, action: Action = 'resize') {
    if (active) return false
    active = { face, action, release, evaluate: prepare(face, action) }
    store.setState({ ...initial, face, action }, true)
    return true
  }

  /** measure 使用冻结的视口投影，帧内仅为最后一次指针输入计算射线 */
  function move(measure: () => number | null) {
    if (!active) return
    latest = measure
    if (frame !== undefined) return
    frame = requestAnimationFrame(
      /** 每帧只派生一次候选，连续事件取最后一次 */
      () => {
        frame = undefined
        if (!active || !latest) return
        const distance = latest()
        latest = undefined
        const next =
          distance === null
            ? { ...initial, reason: '当前视角无法测量，请调整视角' }
            : active.evaluate(distance)
        store.setState({ ...next, face: active.face, action: active.action }, true)
      },
    )
  }

  /** distance 取松手时的最终测量，取消或无法投影时只清理预览和待执行帧 */
  function end(distance: number | null = null) {
    if (!active) return
    const { face, action } = active
    active = undefined
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    latest = undefined
    store.setState(initial, true)
    if (distance !== null) confirm(face, distance, action)
  }

  return {
    start,
    move,
    end,
    subscribe: store.subscribe,
    getSnapshot: store.getState,
    /** 会话切换时调用原生捕获的取消入口，由其统一触发 end */
    cancel() {
      active?.release()
    },
    /** 布局只订阅状态变化，连续厚度值由目标构件自行读取 */
    phase(): 'idle' | 'invalid' | 'dragging' {
      if (!active) return 'idle'
      return store.getState().reason ? 'invalid' : 'dragging'
    },
    /** 冲突对象改变时才更新另一构件的高亮 */
    blocker() {
      return store.getState().conflictId
    },
  }
}

export type FaceResize = ReturnType<typeof createFaceResize>

/** 无侧面编辑时不订阅预览 */
function idle() {
  return 'idle' as const
}

/** 空闲时没有需要释放的监听 */
function subscribeIdle() {
  return /** 空订阅无需释放资源 */ () => {}
}

/** 当前没有需要标记的冲突对象 */
function noBlocker() {
  return undefined
}

/** source 更换、卸载或布局 revision 变化时，终止旧手势 */
export function useFaceResize(source: FaceResize | undefined, revision: number) {
  useLayoutEffect(
    /** 清理当前范围的捕获与待处理的帧 */
    () => source?.cancel,
    [source, revision],
  )
  const subscribe = source?.subscribe ?? subscribeIdle
  const phase = useSyncExternalStore(subscribe, source?.phase ?? idle, idle)
  const conflictId = useSyncExternalStore(subscribe, source?.blocker ?? noBlocker, noBlocker)
  return { resizing: phase !== 'idle', invalid: phase === 'invalid', conflictId }
}
