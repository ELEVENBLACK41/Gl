/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import type { FloorPlanGeometryBuilder } from '@gl/core'
import { WallNodeSchema } from '../schema/index.js'

/* 将直墙 node 的中心线沿楼层 XZ 平面的法向各偏移半个墙厚，生成平面占地外环 */
export const buildWallPlanGeometry: FloorPlanGeometryBuilder = (node) => {
  const { start, end, thickness } = WallNodeSchema.parse(node)
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)
  const halfThickness = thickness / 2
  /* 极端数值可能使长度溢出或半厚度下溢，此时没有可绘制的占地 */
  if (!Number.isFinite(length) || halfThickness === 0) return []
  const offsetX = (-dz / length) * halfThickness
  const offsetZ = (dx / length) * halfThickness

  return [
    {
      outer: [
        [start[0] - offsetX, start[1] - offsetZ],
        [end[0] - offsetX, end[1] - offsetZ],
        [end[0] + offsetX, end[1] + offsetZ],
        [start[0] + offsetX, start[1] + offsetZ],
      ],
    },
  ]
}
