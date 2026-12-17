/** 为双视口和操作提示共享本次网格手势的显示结果 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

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

  return {
    subscribe: source.subscribe,
    /** 换手势或结束时由宿主切换订阅，旧订阅不能把新测量应用到旧构件 */
    getSnapshot() {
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
