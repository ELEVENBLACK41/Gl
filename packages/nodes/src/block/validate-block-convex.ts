/** 独立验证每个支撑平面由一个完整逻辑面覆盖的凸 Block */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { getSimpleRingWinding } from '@gl/core'
import { z } from 'zod'
import type { BlockTopology } from './topology.js'
import {
  blockFacePlane,
  scaledPositions,
  validateBlockOrientation,
} from './validate-block-orientation.js'

/* index 指向原始面环，message 说明该面无法作为凸体边界的原因 */
function rejectFace(index: number, message: string) {
  const path = ['faces', index, 'vertexIds']
  return { success: false as const, error: new z.ZodError([{ code: 'custom', path, message }]) }
}

/* input 为待验证拓扑，先复用闭合、共面和朝向检查，再验证各面均为朝外支撑面 */
export function validateBlockConvex(input: unknown) {
  const result = validateBlockOrientation(input)
  if (!result.success) return result

  return checkConvexFaces(result.data, scaledPositions(result.data.vertices))
}

/* topology 已验证共面与朝向，positions 为同一拓扑缩放后的顶点表 */
export function checkConvexFaces(
  topology: BlockTopology,
  positions: ReturnType<typeof scaledPositions>,
) {
  for (const [index, { vertexIds }] of topology.faces.entries()) {
    const { points, normal, side } = blockFacePlane(vertexIds, positions)
    /* 沿法线主轴投影，在面积最大的坐标平面检查回折、重合与自交 */
    const magnitude = normal.map(Math.abs)
    const axis = magnitude.indexOf(Math.max(...magnitude))
    const ring = points.map(
      /* point 为缩放后的面顶点，按循环轴序保留其余两个分量 */
      (point): [number, number] => [point[(axis + 1) % 3]!, point[(axis + 2) % 3]!],
    )
    if (!getSimpleRingWinding(ring)) return rejectFace(index, '面环自交、回折或重合')

    /* 面外顶点必须严格位于内侧，避免把分片或重叠的共面面组当成单个完整面 */
    const members = new Set(vertexIds)
    for (const [id, point] of positions) {
      if (members.has(id)) continue
      const direction = side(point)
      if (direction > 0) return rejectFace(index, `顶点「${id}」位于面外侧，无法围成凸体`)
      if (direction === 0) return rejectFace(index, `凸体面所在平面还包含面环外顶点「${id}」`)
    }
  }
  return { success: true as const, data: topology }
}
