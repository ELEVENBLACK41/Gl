/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */

import { useLayoutEffect, useRef } from 'react'
import type { PlanPoint } from '../canvas/plan-reference'

type PointerPosition = Pick<PointerEvent, 'clientX' | 'clientY'>
type DragPointer = Pick<PointerEvent, 'button' | 'isPrimary' | 'pointerId' | 'clientX' | 'clientY'>

interface PlanPointerDragOptions {
  point: PlanPoint
  minMovePixels?: number
  projectPointer: (event: PointerPosition) => PlanPoint | null
  onStart?: (cancel: () => void) => boolean | void
  onMove: (point: PlanPoint) => void
  onEnd: (point: PlanPoint | null, pointer: PointerPosition | null) => void
  pauseControls?: () => (() => void) | undefined
}

/* 为视口复用指针捕获与取消，scopeId 改变时释放上一编辑范围的捕获 */
export function usePlanPointerDrag(scopeId?: string | null) {
  const cancelDrag = useRef<(() => void) | null>(null)

  useLayoutEffect(
    /* 卸载或离开当前范围时取消手势并释放指针 */
    () => {
      /* 清理尚未结束的拖动 */
      return () => cancelDrag.current?.()
    },
    [scopeId],
  )

  /*
   * 在 handle 捕获 event 对应的指针，point 是拖动起点，projectPointer 提供平面坐标
   * minMovePixels 区分短按与拖动，达到后持续更新候选直到释放
   * onStart 可拒绝手势或保存取消回调，onMove 接收预览，onEnd 接收最终落点与释放指针
   * pauseControls 可暂停当前视口的导航并返回恢复方法
   */
  function startPlanDrag(
    event: DragPointer,
    handle: Element & GlobalEventHandlers,
    {
      point,
      minMovePixels = 0,
      projectPointer,
      onStart,
      onMove,
      onEnd,
      pauseControls,
    }: PlanPointerDragOptions,
  ) {
    if (event.button !== 0 || !event.isPrimary || cancelDrag.current) return false
    const start = projectPointer(event)
    if (!start) return false
    const [startX, startZ] = start

    const pointerId = event.pointerId
    const startClientX = event.clientX
    const startClientY = event.clientY
    let movedEnough = minMovePixels === 0
    let resumeControls: (() => void) | undefined
    const listeners = new AbortController()
    const { signal } = listeners

    /* 释放手势监听与指针，恢复视口导航 */
    function release() {
      listeners.abort()
      cancelDrag.current = null
      if (handle.hasPointerCapture(pointerId)) {
        handle.releasePointerCapture(pointerId)
      }
      resumeControls?.()
    }

    /* 根据当前 event 和按下点之间的位移计算手柄位置，保留抓取偏移 */
    function candidateAt(event: PointerEvent): PlanPoint | null {
      movedEnough ||=
        Math.hypot(event.clientX - startClientX, event.clientY - startClientY) >= minMovePixels
      if (!movedEnough) return null
      const hit = projectPointer(event)
      return hit && [point[0] + (hit[0] - startX), point[1] + (hit[1] - startZ)]
    }

    /* 只将当前指针 event 对应的有效平面坐标送给预览 */
    function move(event: PointerEvent) {
      if (event.pointerId !== pointerId) return
      event.stopPropagation()
      const candidate = candidateAt(event)
      if (candidate) onMove(candidate)
    }

    /* 用释放 event 的位置结束手势，避免采用尚未渲染的上一帧坐标 */
    function finish(event: PointerEvent) {
      if (event.pointerId !== pointerId) return
      event.stopPropagation()
      const candidate = candidateAt(event)
      release()
      onEnd(candidate, event)
    }

    /* 取消手势，通知编辑层清除草稿 */
    function cancel() {
      if (cancelDrag.current !== cancel) return
      release()
      onEnd(null, null)
    }

    /* 仅在本手势的指针 event 被系统取消或丢失捕获时清理 */
    function cancelPointer(event: PointerEvent) {
      if (event.pointerId === pointerId) cancel()
    }

    /* 在拖动期间消费 event 中的 Esc，允许用户撤回本次操作 */
    function cancelOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      cancel()
    }

    if (onStart?.(cancel) === false) return false
    handle.setPointerCapture(pointerId)
    resumeControls = pauseControls?.()
    cancelDrag.current = cancel
    handle.addEventListener('pointermove', move, { signal })
    handle.addEventListener('pointerup', finish, { signal })
    handle.addEventListener('pointercancel', cancelPointer, { signal })
    handle.addEventListener('lostpointercapture', cancelPointer, { signal })
    window.addEventListener('keydown', cancelOnEscape, { signal })
    window.addEventListener('blur', cancel, { signal })
    return true
  }

  return startPlanDrag
}
