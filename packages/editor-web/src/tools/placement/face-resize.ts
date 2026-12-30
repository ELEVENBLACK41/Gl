/** 管理选中构件的侧面数值输入、手柄和端点拖动，向两侧和属性面板发布同一份预览 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, resolveFloorAlignment, type SceneSnapshot, snapPointToGrid } from '@gl/core'
import type { PlanScreenDistance } from '@gl/viewer-web'
import { useEffectEvent, useLayoutEffect, useSyncExternalStore } from 'react'
import { createStore } from 'zustand/vanilla'
import { listenForSnappingShortcuts } from '../snapping/snapping-shortcuts'
import { parsePlacementNumber, type PlacementSnapping, type useNodePlacement } from './use-node-placement'

/** 先按同一套吸附规则确定落点，再按手势阶段生成预览或复核提交 */
type EndpointDistance = () => PlanScreenDistance | undefined
type EndpointPreview<T> = (
  point: FloorPlanPoint,
  snapping: PlacementSnapping,
  free: boolean,
  distance?: PlanScreenDistance,
) => {
  preview: () => T
  confirm: () => void
}

export type ResizeFace = 'A' | 'B'
type Endpoint = 'start' | 'end'
type Action = 'resize' | 'move'
type Display = { node: SceneSnapshot['nodes'][string]; reason?: string; conflictId?: string }

/** initial 为正式显示，prepare 和 confirm 负责侧面编辑，prepareEndpoint 和 prepareCurve 准备端点与弯曲，snapMove 控制平移吸附，numeric 直接接收目标尺寸 */
export function createFaceResize<T extends Display>(
  initial: T,
  prepare: (face: ResizeFace, action: Action) => (distance: number) => T,
  confirm: (face: ResizeFace, distance: number, action: Action) => void,
  prepareEndpoint?: (endpoint: Endpoint) => EndpointPreview<T>,
  prepareCurve?: () => {
    evaluate: (distance: number) => T
    confirm: (distance: number) => void
  },
  snapMove: boolean | { alignment: number } = false,
  numeric?: {
    initial: number
    evaluate: (value: number) => T
    commit: (value: number) => boolean
  },
) {
  const store = createStore<
    T & { face?: ResizeFace; action?: Action | 'endpoint' | 'curve' | 'number'; endpoint?: Endpoint; numericText?: string }
  >(/** 初始不占用手势 */ () => initial)
  let active:
    | { action: 'number'; release: () => void }
    | { face: ResizeFace; action: Action; release: () => void; evaluate: (distance: number) => T }
    | {
        action: 'curve'
        release: () => void
        evaluate: (distance: number) => T
        confirm: (distance: number) => void
      }
    | {
        endpoint: Endpoint
        action: 'endpoint'
        release: () => void
        evaluate: EndpointPreview<T>
      }
    | undefined
  let snapping: PlacementSnapping = { mode: 'grid', step: 0.5 }
  let lastMove: { measure: () => number | null; free: boolean } | undefined
  let lastInput:
    | { measure: () => FloorPlanPoint | null; free: boolean; distance?: EndpointDistance }
    | undefined
  let frame: number | undefined
  let latest: (() => T | null) | undefined

  /** face、release 和 action 分别锁定抓取侧、指针释放入口和操作，另一视口不能抢占 */
  function start(face: ResizeFace, release: () => void, action: Action = 'resize') {
    if (active) return false
    active = { face, action, release, evaluate: prepare(face, action) }
    store.setState({ ...initial, face, action }, true)
    return true
  }

  /** 从原始尺寸开始输入，和拖动互斥，取消时共用 end 清理整组预览 */
  function startNumber() {
    if (active || !numeric) return
    active = { action: 'number', release: end }
    store.setState({ ...initial, action: 'number', numericText: String(numeric.initial) }, true)
  }

  /** text 保留输入原文，confirm 只在确认时复核并提交，非法输入保留在原位供修改 */
  function updateNumber(text: string, confirm = false) {
    if (active?.action !== 'number' || !numeric) return
    const value = parsePlacementNumber(text)
    const next = value === undefined ? { ...initial, reason: '请输入有效数值' } : numeric.evaluate(value)
    if (confirm && value !== undefined && !next.reason) {
      if (value === numeric.initial || numeric.commit(value)) return end()
      store.setState({ ...initial, action: 'number', numericText: text, reason: '构件或楼层已变化，请重新选择' }, true)
      return
    }
    store.setState({ ...next, action: 'number', numericText: text }, true)
  }

  /** release 归还中点手柄的指针捕获，预览和确认共用按下时的投影基准 */
  function startCurve(release: () => void) {
    if (active || !prepareCurve) return false
    active = { action: 'curve', release, ...prepareCurve() }
    store.setState({ ...initial, action: 'curve' }, true)
    return true
  }

  /** endpoint 和 release 锁定本轮活动端与捕获取消入口 */
  function startEndpoint(endpoint: Endpoint, release: () => void) {
    if (active || !prepareEndpoint) return false
    active = { endpoint, action: 'endpoint', release, evaluate: prepareEndpoint(endpoint) }
    store.setState({ ...initial, endpoint, action: 'endpoint' }, true)
    return true
  }

  /** measure 提供楼层落点，free 临时关闭吸附，distance 提供视口命中 */
  function moveEndpoint(
    measure: () => FloorPlanPoint | null,
    free: boolean,
    distance?: EndpointDistance,
  ) {
    if (active?.action !== 'endpoint') return
    lastInput = { measure, free, distance }
    const { evaluate } = active
    schedule(
      /** 每帧只投影最新一次指针 */ () => {
        const point = measure()
        return point && evaluate(point, snapping, free, distance?.()).preview()
      },
    )
  }

  /** point 为松手时同步测得的楼层落点，free 和 distance 取释放时的吸附状态和视口命中，取消不复用旧帧 */
  function endEndpoint(point: FloorPlanPoint | null, free: boolean, distance?: EndpointDistance) {
    if (active?.action !== 'endpoint') return
    const { evaluate } = active
    const settings = snapping
    end()
    if (point) evaluate(point, settings, free, distance?.()).confirm()
  }

  /** distance 为法向总位移，free 临时关闭吸附，alignment 是从按下位置到固定邻段的有向距离 */
  function moveDistance(distance: number, free: boolean) {
    if (!snapMove || free || snapping.mode === 'off') return distance
    if (snapping.mode === 'lines') {
      const alignment = typeof snapMove === 'object' ? snapMove.alignment : 0
      const { offset } = resolveFloorAlignment([[distance, 0]], [[alignment, 0]], 'snap')
      return offset[0] ? alignment : distance
    }
    return Math.sign(distance) * snapPointToGrid([Math.abs(distance), 0], snapping.step)[0]
  }

  /** measure 使用冻结的视口投影，free 指定是否临时关闭吸附 */
  function move(measure: () => number | null, free = false) {
    if (!active || active.action === 'endpoint' || active.action === 'number') return
    const { evaluate, action } = active
    if (snapMove && action === 'move') lastMove = { measure, free }
    schedule(
      /** 投影失败时不生成候选 */ () => {
        const distance = measure()
        return distance === null ? null : evaluate(action === 'move' ? moveDistance(distance, free) : distance)
      },
    )
  }

  /** preview 延迟到下一帧生成，侧面和端点共享同一调度入口 */
  function schedule(preview: () => T | null) {
    latest = preview
    if (frame !== undefined) return
    frame = requestAnimationFrame(
      /** 每帧只派生一次候选，连续事件取最后一次 */
      () => {
        frame = undefined
        if (!active || !latest) return
        const next = latest() ?? { ...initial, reason: '当前视角无法测量，请调整视角' }
        latest = undefined
        const handle = active.action === 'endpoint'
          ? { endpoint: active.endpoint }
          : 'face' in active ? { face: active.face } : {}
        store.setState({ ...next, ...handle, action: active.action }, true)
      },
    )
  }

  /** distance 和 free 取松手时的最终测量与吸附开关，取消或无法投影时只清理预览和待执行帧 */
  function end(distance: number | null = null, free = false) {
    if (!active) return
    const gesture = active
    active = undefined
    lastInput = undefined
    lastMove = undefined
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    latest = undefined
    store.setState(initial, true)
    if (distance === null || gesture.action === 'endpoint' || gesture.action === 'number') return
    if (gesture.action === 'curve') gesture.confirm(distance)
    else {
      /* 松手可能早于下一帧，仍须沿同一次手势检查路径，受阻时不能提交指针另一侧的合法落点 */
      const value = gesture.action === 'move' ? moveDistance(distance, free) : distance
      if (!gesture.evaluate(value).reason) confirm(gesture.face, value, gesture.action)
    }
  }

  return {
    start,
    startNumber,
    updateNumber,
    startCurve,
    /** settings 跟随摆放档位，静止切换时从上一原始落点重算 */
    setSnapping(settings: PlacementSnapping) {
      snapping = settings
      if (lastInput) moveEndpoint(lastInput.measure, lastInput.free, lastInput.distance)
      if (lastMove) move(lastMove.measure, lastMove.free)
    },
    /** 只订阅端点手势的进入和退出 */
    editingEndpoint() {
      return active?.action === 'endpoint'
    },
    /** 仅开放网格推移的手势和端点拖动显示吸附工具 */
    usesSnapping() {
      return active?.action === 'endpoint' || (snapMove && active?.action === 'move')
    },
    startEndpoint,
    moveEndpoint,
    endEndpoint,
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

/** source 更换、卸载或布局 revision 变化时终止旧手势，settings 与摆放共用吸附设置 */
export function useFaceResize(
  source: FaceResize | undefined,
  revision: number,
  settings: ReturnType<typeof useNodePlacement>['snapping'],
) {
  useLayoutEffect(
    /** 清理当前范围的捕获与待处理的帧 */
    () => source?.cancel,
    [source, revision],
  )
  const subscribe = source?.subscribe ?? subscribeIdle
  const phase = useSyncExternalStore(subscribe, source?.phase ?? idle, idle)
  const conflictId = useSyncExternalStore(subscribe, source?.blocker ?? noBlocker, noBlocker)
  const editingEndpoint = useSyncExternalStore(
    subscribe,
    source?.editingEndpoint ?? noBlocker,
    noBlocker,
  )
  const snappingMove = !editingEndpoint && phase !== 'idle' && source?.usesSnapping()
  const { mode, step } = settings
  useLayoutEffect(
    /** 同步档位，不重建当前捕获 */ () => {
      source?.setSnapping({ mode, step })
    },
    [source, mode, step],
  )
  const change = useEffectEvent(
    /** key 由工具统一识别为单独轻按 */ (key: 'Shift' | 'Control') => {
      if (key === 'Shift') settings.cycleSnappingMode()
      else settings.cycleGridStep()
    },
  )
  useLayoutEffect(
    /** 仅由当前支持吸附的手势接收快捷键 */ () => {
      if (editingEndpoint || snappingMove) return listenForSnappingShortcuts(change)
    },
    [editingEndpoint, snappingMove],
  )
  return { editingEndpoint, snappingMove, resizing: phase !== 'idle', invalid: phase === 'invalid', conflictId }
}
