/** 将通用指针手势投影到工作平面，并保留按下时的抓取偏移 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import type { PlanPoint } from '../canvas/plan-reference'
import { usePointerDrag } from './use-pointer-drag'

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
  const startPointerDrag = usePointerDrag(scopeId)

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
    const start = projectPointer(event)
    if (!start) return false
    const [startX, startZ] = start

    const startClientX = event.clientX
    const startClientY = event.clientY
    let movedEnough = minMovePixels === 0

    /* 根据当前 event 和按下点之间的位移计算手柄位置，保留抓取偏移 */
    function candidateAt(event: PointerEvent): PlanPoint | null {
      movedEnough ||=
        Math.hypot(event.clientX - startClientX, event.clientY - startClientY) >= minMovePixels
      if (!movedEnough) return null
      const hit = projectPointer(event)
      return hit && [point[0] + (hit[0] - startX), point[1] + (hit[1] - startZ)]
    }

    return startPointerDrag(event, handle, {
      onStart,
      pauseControls,
      /* 只将当前指针 event 对应的有效平面坐标送给预览 */
      onMove(event) {
        const candidate = candidateAt(event)
        if (candidate) onMove(candidate)
      },
      /* event 为空表示取消，正常释放时按最终位置重新投影 */
      onEnd(event) {
        onEnd(event && candidateAt(event), event)
      },
    })
  }

  return startPlanDrag
}
