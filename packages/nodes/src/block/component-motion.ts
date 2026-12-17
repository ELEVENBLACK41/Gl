/** 用组件的局部变换检查邻面共面性，向手柄和旋转命令提供同一份方向约束 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import type { BlockTopology } from './topology.js'
import { blockFacePlane, scaledPositions } from './validate-block-orientation.js'

export type Point = [number, number, number]
export const planes = { x: [1, 2], y: [2, 0], z: [0, 1] } as const
export type Axis = keyof typeof planes
export interface Pivot {
  ids: ReadonlySet<string>
  anchor: Point
}

/* point 绕 anchor 的局部 axis 旋转，cos 和 sin 由同一次角度计算提供 */
export function rotatePoint(
  point: readonly [number, number, number],
  anchor: Point,
  axis: Axis,
  cos: number,
  sin: number,
): Point {
  const [u, v] = planes[axis]
  const a = point[u] - anchor[u],
    b = point[v] - anchor[v]
  const result: Point = [...point]
  result[u] = anchor[u] + (a * cos - b * sin)
  result[v] = anchor[v] + (a * sin + b * cos)
  return result
}

/* topology 中仅旋转或缩放 pivot 所选点。axis 指定局部轴，scale 表示按单轴缩放检查 */
export function componentFreedom(topology: BlockTopology, pivot: Pivot, axis: Axis, scale = false) {
  const { ids, anchor } = pivot
  const [u, v] = planes[axis]
  const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
  const affected = topology.faces.filter(
    /* 只检查部分顶点改变的多边形 */ ({ vertexIds: ring }) =>
      ring.length > 3 &&
      ring.some(/* id 属于变换组 */ (id) => ids.has(id)) &&
      ring.some(/* id 属于固定组 */ (id) => !ids.has(id)),
  )
  let changed = false
  /* 四点有向体积对单轴倍率是一次式。刚性旋转同组点时只含常数、正弦和余弦项，
   初始值已为零，再核对四分之一圈和半圈即可判断是否恒为零 */
  for (const [cos, sin] of scale ? [[1, 0] as const] : [[0, 1] as const, [-1, 0] as const]) {
    const vertices = topology.vertices.map(
      /* vertex 只在选择范围内做代数探测 */ (vertex) => {
        if (!ids.has(vertex.id)) return vertex
        const p = vertex.position
        changed ||= scale ? p[index] !== anchor[index] : p[u] !== anchor[u] || p[v] !== anchor[v]
        const position: Point = scale ? [...p] : rotatePoint(p, anchor, axis, cos, sin)
        if (scale) position[index] += p[index] - anchor[index]
        return { id: vertex.id, position }
      },
    )
    if (!changed) return 'fixed'
    if (!affected.length) break
    const positions = scaledPositions(vertices)
    for (const { vertexIds } of affected) {
      const { points, side, normal } = blockFacePlane(vertexIds, positions)
      if (!normal.every(Number.isFinite)) continue
      if (points.some(/* point 只要有一点离开面就没有连续自由度 */ (point) => side(point) !== 0))
        return 'warped'
    }
  }
  return 'free'
}
