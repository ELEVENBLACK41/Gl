/** 由局部顶点求显示包围盒，统一检查居中后的单精度坐标范围 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import type { BlockTopology } from './topology.js'

type Point = BlockTopology['vertices'][number]['position']
const axes = [0, 1, 2] as const

/* vertices 来自已校验的拓扑，最远的坐标分量必定位于包围盒端点 */
export function getBlockDisplayBounds(vertices: BlockTopology['vertices']) {
  const min: Point = [Infinity, Infinity, Infinity]
  const max: Point = [-Infinity, -Infinity, -Infinity]
  for (const { position } of vertices) {
    for (const axis of axes) {
      min[axis] = Math.min(min[axis], position[axis])
      max[axis] = Math.max(max[axis], position[axis])
    }
  }
  const center: Point = [0, 0, 0]
  for (const axis of axes) {
    const middle = (min[axis] + max[axis]) / 2
    const extent = Math.max(max[axis] - middle, middle - min[axis])
    if (!Number.isFinite(Math.fround(extent))) return null
    center[axis] = middle
  }
  return { min, max, center }
}
