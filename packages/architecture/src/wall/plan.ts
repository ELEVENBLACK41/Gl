/** 从单墙节点派生直墙或独立弧墙的楼层平面占地 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import type { FloorPlanGeometryBuilder } from '@gl/core'
import { buildWallRing, getWallGeometry } from './geometry.js'
import { WallNodeSchema } from './schema.js'
import { getWallCurveFootprint } from './wall-curve.js'

export { buildWallRing }

/** 单墙 node 缺少楼层邻接信息时使用平端轮廓 */
export const buildWallPlanGeometry: FloorPlanGeometryBuilder = (node) => {
  const wall = WallNodeSchema.parse(node)
  if (wall.curveOffset) {
    const footprint = getWallCurveFootprint(wall)
    return footprint ? [footprint] : []
  }
  const geometry = getWallGeometry(wall)
  return geometry ? [{ outer: buildWallRing(wall.start, wall.end, geometry) }] : []
}
