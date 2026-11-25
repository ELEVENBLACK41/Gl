/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */

import type { PointerEvent } from 'react'

const SHORT_CLICK_MAX_MOVE_PIXELS = 4

/* 用 start 和 event 的屏幕位移判断指针是否仍在短点击范围内 */
function withinClickDistance(start: PointerEvent, event: PointerEvent) {
  return (
    Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) <=
    SHORT_CLICK_MAX_MOVE_PIXELS
  )
}

/* 跟踪同一视口的完整手势，onPointerExit 在主指针离开或取消时通知调用方 */
export function trackShortClicks(onPointerExit: () => void) {
  let press: PointerEvent | null = null
  let released = false

  /* 用 event 记录主指针的左键按下，并清除上次释放结果 */
  function start(event: PointerEvent) {
    if (!event.isPrimary) return
    press = event.button === 0 ? event : null
    released = false
  }

  /* 任一次 event 超过阈值便取消点击资格，回到按下位置也算拖动 */
  function move(event: PointerEvent) {
    if (press?.pointerId === event.pointerId && !withinClickDistance(press, event)) {
      press = null
    }
  }

  /* 用主指针的释放 event 完成判定，结果交给紧随其后的原生点击 */
  function finish(event: PointerEvent) {
    if (!event.isPrimary) return
    released =
      press?.pointerId === event.pointerId &&
      event.button === 0 &&
      withinClickDistance(press, event)
    press = null
  }

  /* event 离开视口或失去捕获时结束尚未释放的手势 */
  function clearPress(event: PointerEvent) {
    if (press?.pointerId === event.pointerId) press = null
  }

  /* 在主指针的 event 离开或取消时结束手势并通知视口 */
  function leave(event: PointerEvent) {
    clearPress(event)
    if (event.isPrimary) onPointerExit()
  }

  /* 每个通过手势检查的原生 event 只由视口分发一次 */
  function acceptClick(event: MouseEvent) {
    const accepted = released && event.button === 0 && event.detail > 0
    released = false
    return accepted
  }

  /* 工具或工作范围改变时丢弃上一范围尚未完成的点击 */
  function reset() {
    press = null
    released = false
  }

  return {
    acceptClick,
    reset,
    handlers: {
      onPointerDownCapture: start,
      onPointerMoveCapture: move,
      onPointerUpCapture: finish,
      onPointerCancelCapture: leave,
      onLostPointerCaptureCapture: clearPress,
      onPointerLeave: leave,
    },
  }
}
