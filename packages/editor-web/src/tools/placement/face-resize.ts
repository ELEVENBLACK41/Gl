/** 管理选中构件的一次侧面拖动，合并指针输入并向两侧和属性面板发布同一份预览 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { createStore } from 'zustand/vanilla'

export type ResizeFace = 'A' | 'B'
type Display = { node: SceneSnapshot['nodes'][string]; reason?: string; conflictId?: string }

/** initial 为正式显示，prepare 在按下时锁定面并准备本次测量，参数为沿局部正法向的总位移 */
export function createFaceResize<T extends Display>(
  initial: T,
  prepare: (face: ResizeFace) => (distance: number) => T,
) {
  const store = createStore<T & { face?: ResizeFace }>(/** 初始不占用手势 */ () => initial)
  let active:
    | { face: ResizeFace; release: () => void; evaluate: (distance: number) => T }
    | undefined
  let frame: number | undefined
  let latest: (() => number | null) | undefined

  /** face 与 release 分别锁定抓取侧和指针释放入口，另一视口不能抢占 */
  function start(face: ResizeFace, release: () => void) {
    if (active) return false
    active = { face, release, evaluate: prepare(face) }
    store.setState({ ...initial, face }, true)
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
        store.setState({ ...next, face: active.face }, true)
      },
    )
  }

  /** S3-2b 只预览，释放或取消均恢复原件，不能让排队的帧重新覆盖正式显示 */
  function end() {
    if (!active) return
    active = undefined
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    latest = undefined
    store.setState(initial, true)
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
