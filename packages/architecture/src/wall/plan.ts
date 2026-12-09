/** 根据直墙几何生成楼层平面占地 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import type { FloorPlanGeometryBuilder, FloorPlanPoint } from '@gl/core'
import { getWallGeometry } from './geometry.js'
import { WallNodeSchema } from './schema.js'

/* 将 start、end 沿 geometry 的法向各偏移半墙厚，依次得到起点右、终点右、终点左、起点左 */
export function buildWallRing(
  start: FloorPlanPoint,
  end: FloorPlanPoint,
  geometry: NonNullable<ReturnType<typeof getWallGeometry>>,
): FloorPlanPoint[] {
  const { normal, halfThickness } = geometry
  const offsetX = normal[0] * halfThickness
  const offsetZ = normal[1] * halfThickness

  return [
    [start[0] - offsetX, start[1] - offsetZ],
    [end[0] - offsetX, end[1] - offsetZ],
    [end[0] + offsetX, end[1] + offsetZ],
    [start[0] + offsetX, start[1] + offsetZ],
  ]
}

/* 单墙 node 缺少楼层邻接信息时使用平端轮廓 */
export const buildWallPlanGeometry: FloorPlanGeometryBuilder = (node) => {
  const wall = WallNodeSchema.parse(node)
  const geometry = getWallGeometry(wall)
  return geometry ? [{ outer: buildWallRing(wall.start, wall.end, geometry) }] : []
}
