/* 最后修改时间：2026-12-01；Edit By 性感蟑螂-Sliye */

import {
  events as createPointerEvents,
  type EventManager,
  type RootStore,
} from '@react-three/fiber'
import { createPlanPointerProjection } from './plan-pointer-projection'
import type { PlanPoint, PlanReference } from './plan-reference'

interface PlanPointerHandlers {
  onMove: (point: PlanPoint | null) => void
  onClick?: (point: PlanPoint) => void
}

export interface ScenePointerOptions {
  reference: PlanReference
  planPointer?: PlanPointerHandlers
  onPointerMissed?: (event: MouseEvent) => void
}

/* 为 store 适配命中和投影，readOptions 提供参考面，acceptClick 提供视口手势的判定结果 */
export function createScenePointerEvents(
  store: RootStore,
  readOptions: () => ScenePointerOptions,
  acceptClick: (event: MouseEvent) => boolean,
) {
  const manager = createPointerEvents(store)
  const handlers = manager.handlers!
  const projectToPlan = createPlanPointerProjection()
  let hoverPointer: PointerEvent | null = null
  let hasHit = false

  /* 用 event 的位置读取当前画布范围与相机，捕获期间移出视口时返回空值 */
  function pointerFrame({ clientX, clientY }: MouseEvent) {
    const { gl, camera } = store.getState()
    const bounds = gl.domElement.getBoundingClientRect()
    if (
      clientX < bounds.left ||
      clientX >= bounds.right ||
      clientY < bounds.top ||
      clientY >= bounds.bottom
    ) {
      return null
    }
    return { bounds, camera }
  }

  /* 将通过手势判定的 event 交给当前平面工具或 R3F 命中分发 */
  function click(event: Event) {
    if (!(event instanceof MouseEvent) || !acceptClick(event)) return
    const frame = pointerFrame(event)
    if (!frame) return

    const { planPointer, reference, onPointerMissed } = readOptions()
    if (planPointer) {
      if (!planPointer.onClick) return
      const point = projectToPlan(event, frame.bounds, frame.camera, reference)
      if (point) planPointer.onClick(point)
      return
    }

    hasHit = false
    handlers.onClick(event)
    if (!hasHit) onPointerMissed?.(event)
  }

  /* 保留 R3F 悬停，并将主指针 event 的平面落点交给预览 */
  function move(event: Event) {
    handlers.onPointerMove(event)
    const { planPointer, reference } = readOptions()
    if (!planPointer || !(event instanceof PointerEvent) || !event.isPrimary) return
    hoverPointer = planPointer.onClick ? null : event
    const frame = pointerFrame(event)
    planPointer.onMove(frame && projectToPlan(event, frame.bounds, frame.camera, reference))
  }

  const events: EventManager<HTMLElement> = {
    ...manager,
    /* 复用同一次 R3F 查询的 hits 判断点击是否落在可交互对象上 */
    filter(hits) {
      hasHit = hits.length > 0
      return hits
    },
    handlers: {
      ...handlers,
      onClick: click,
      onPointerMove: move,
    },
  }

  return {
    events,
    /* 工具或工作范围变化后释放旧指针 */
    forgetHover() {
      hoverPointer = null
    },
    /* 相机变化后重新投影仍在视口内的悬停位置 */
    refreshHover() {
      const { planPointer, reference } = readOptions()
      if (!hoverPointer || !planPointer || planPointer.onClick) return
      const frame = pointerFrame(hoverPointer)
      frame?.camera.updateMatrixWorld()
      planPointer.onMove(frame && projectToPlan(hoverPointer, frame.bounds, frame.camera, reference))
    },
  }
}
