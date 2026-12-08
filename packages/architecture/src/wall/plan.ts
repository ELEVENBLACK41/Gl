/** 根据直墙几何生成楼层平面占地 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { FloorPlanGeometryBuilder } from '@gl/core'
import { getWallGeometry } from './geometry.js'
import { WallNodeSchema } from './schema.js'

/* 将直墙 node 的中心线沿楼层 XZ 平面的法向各偏移半个墙厚，生成平面占地外环 */
export const buildWallPlanGeometry: FloorPlanGeometryBuilder = (node) => {
  const wall = WallNodeSchema.parse(node)
  const geometry = getWallGeometry(wall)
  if (!geometry) return []

  const { start, end } = wall
  const { normal, halfThickness } = geometry
  const offsetX = normal[0] * halfThickness
  const offsetZ = normal[1] * halfThickness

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
