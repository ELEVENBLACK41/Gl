/** 管理同一视口手势的独占指针捕获、释放与取消，不参与坐标计算 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { useLayoutEffect, useRef } from 'react'

interface PointerDragOptions {
  onStart?: (cancel: () => void) => boolean | void
  onMove?: (event: PointerEvent) => void
  onEnd: (event: PointerEvent | null) => void
  pauseControls?: () => (() => void) | undefined
  sessionHandlesEscape?: boolean
}

/* scope 改变或视口卸载时结束上一范围的捕获 */
export function usePointerDrag(scope?: unknown) {
  const cancelDrag = useRef<(() => void) | null>(null)

  useLayoutEffect(
    /* 卸载或离开当前范围时取消手势并释放指针 */
    () => {
      /* 清理尚未结束的拖动 */
      return () => cancelDrag.current?.()
    },
    [scope],
  )

  /* event 指定主指针，handle 持有原生捕获，options 提供生命周期和快捷键归属 */
  return function startPointerDrag(
    event: Pick<PointerEvent, 'pointerId' | 'button' | 'isPrimary'>,
    handle: Element & GlobalEventHandlers,
    options: PointerDragOptions,
  ) {
    const { onStart, onMove, onEnd, pauseControls } = options
    if (event.button !== 0 || !event.isPrimary || cancelDrag.current) return false
    const pointerId = event.pointerId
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

    /* 只向手势所有者转交当前指针 event */
    function move(event: PointerEvent) {
      if (event.pointerId !== pointerId) return
      event.stopPropagation()
      onMove?.(event)
    }

    /* 释放后交付最终 event，取消时传空 */
    function finish(event: PointerEvent) {
      if (event.pointerId !== pointerId) return
      event.stopPropagation()
      release()
      onEnd(event)
    }

    /* 取消手势，通知编辑层清除草稿 */
    function cancel() {
      if (cancelDrag.current !== cancel) return
      release()
      onEnd(null)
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

    /* 指针可能已由系统取消，确认原生捕获成功后再进入编辑会话 */
    try {
      handle.setPointerCapture(pointerId)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') return false
      throw error
    }
    if (!handle.hasPointerCapture(pointerId)) return false
    if (onStart?.(cancel) === false) {
      release()
      return false
    }
    resumeControls = pauseControls?.()
    cancelDrag.current = cancel
    handle.addEventListener('pointermove', move, { signal })
    handle.addEventListener('pointerup', finish, { signal })
    handle.addEventListener('pointercancel', cancelPointer, { signal })
    handle.addEventListener('lostpointercapture', cancelPointer, { signal })
    if (!options.sessionHandlesEscape)
      window.addEventListener('keydown', cancelOnEscape, { signal })
    window.addEventListener('blur', cancel, { signal })
    return true
  }
}
