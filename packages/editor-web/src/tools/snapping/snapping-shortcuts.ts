/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */
/** 为工作面工具提供网格档位轮换和吸附快捷键识别 */

/* 两种工具沿用相同的米制网格档位 */
const gridSteps = [0.5, 0.25, 0.1, 0.05] as const

export type GridStep = (typeof gridSteps)[number]

/* 整件和组件相对旋转共用 15° 档，angle 是未经取整的累计弧度，free 表示按住 Alt */
export function snapRotationAngle(angle: number, free: boolean) {
  if (free) return angle
  const step = Math.PI / 12
  return Math.round(angle / step) * step
}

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
      pendingTap = null
      if (event.repeat || event.defaultPrevented) return
      event.preventDefault()
      onEscape()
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
