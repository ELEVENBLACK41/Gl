/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */
/**
 * Box 单独构建得2D俯视效果
 *
 */
import { type FloorPlanGeometryBuilder, getAxisAlignedBounds, getVolumeCorners } from '@gl/core'
import { BoxNodeSchema } from './schema.js'

/* 由 node 的底面中心、宽深与绕 Y 朝向生成楼层局部的四个角点 */
export const buildBoxPlanGeometry: FloorPlanGeometryBuilder = (node) => {
  const bounds = getAxisAlignedBounds(BoxNodeSchema.parse(node))
  return [{ outer: getVolumeCorners(bounds) }]
}
