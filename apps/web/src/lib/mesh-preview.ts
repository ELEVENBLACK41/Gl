/** 为双视口和操作提示共享本次网格手势的显示结果 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import type { useToolSession } from '@gl/editor-web'

type MeshSource = ReturnType<typeof useToolSession>['meshPreview']
export type MeshState = NonNullable<ReturnType<MeshSource['getState']>>

/** 比较同一手柄的最终参数 a 和 b，原始投影仍由工具保存，供静止切档和松手复算 */
function sameDelta(a: MeshState['delta'], b: MeshState['delta']) {
  if (a === b) return true
  if (!a || !b) return false
  if ('angle' in a) return 'angle' in b && a.axis === b.axis && a.angle === b.angle
  if ('factor' in a) return 'factor' in b && a.factor === b.factor
  return (
    'local' in b && a.local.every(/** value 为第 i 轴的位移 */ (value, i) => value === b.local[i])
  )
}

/** source 持有唯一草稿，display 把当前测量解析为候选、手柄和提示，多个订阅读取同一引用 */
export function createMeshPreviewSource<T>(
  source: Pick<MeshSource, 'subscribe' | 'getState'>,
  display: (current: MeshState) => T,
) {
  const initial = source.getState()
  if (!initial) return
  const { drag, extrusion } = initial
  let previous = initial
  let snapshot = display(initial)

  const listeners = new Set<() => void>()
  let unsubscribe: (() => void) | undefined
  let frame: number | undefined

  /** 原始输入仍由工具同步保存，只合并预览通知。确认和松手独立读取最终位置 */
  function schedulePreview() {
    if (frame !== undefined) return
    frame = requestAnimationFrame(
      /** 先释放帧标记，所有订阅者再读取同一份最新候选 */ () => {
        frame = undefined
        for (const notify of listeners) notify()
      },
    )
  }

  /** notify 属于一个视口或提示，最后一个订阅退出时一并取消尚未执行的帧 */
  function subscribe(notify: () => void) {
    /** 每次订阅单独包装，重复注册同一个回调也能独立释放 */
    const listener = () => notify()
    listeners.add(listener)
    unsubscribe ??= source.subscribe(schedulePreview)
    /** 单独释放当前订阅，其他视口仍可消费已排队的帧 */
    return () => {
      listeners.delete(listener)
      if (listeners.size) return
      unsubscribe?.()
      unsubscribe = undefined
      if (frame !== undefined) cancelAnimationFrame(frame)
      frame = undefined
    }
  }

  return {
    subscribe: drag || extrusion ? subscribe : source.subscribe,
    /** 换手势或结束时由宿主切换订阅，旧订阅不能把新测量应用到旧构件 */
    getSnapshot() {
      if (frame !== undefined) return snapshot
      const current = source.getState()
      if (!current || current === previous) return snapshot
      if (!(drag && current.drag === drag) && !(extrusion && current.extrusion === extrusion))
        return snapshot
      if (
        current.distance !== previous.distance ||
        current.free !== previous.free ||
        !sameDelta(current.delta, previous.delta)
      ) {
        snapshot = display(current)
      }
      previous = current
      return snapshot
    },
  }
}
