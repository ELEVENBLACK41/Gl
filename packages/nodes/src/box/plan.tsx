/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */
/**
 * Box 单独构建得2D俯视效果  
 * 
 */
import type { FloorPlanGeometryBuilder, FloorPlanRing } from '@gl/core'
import { BoxNodeSchema } from './schema.js'

/* 由 node 的底面中心、宽深与绕 Y 朝向生成楼层局部的四个角点 */
export const buildBoxPlanGeometry: FloorPlanGeometryBuilder = (node) => {
  const {
    position: [x, , z],
    size: [width, , depth],
    rotation,
  } = BoxNodeSchema.parse(node)
  const halfWidth = width / 2
  const halfDepth = depth / 2
  const corners: FloorPlanRing = [
    [-halfWidth, -halfDepth],
    [halfWidth, -halfDepth],
    [halfWidth, halfDepth],
    [-halfWidth, halfDepth],
  ]
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)

  const outer = corners.map(
    /* 将底面偏移 dx、dz 按三维绕 Y 的同一方向转到楼层 XZ */
    ([dx, dz]) => [x + dx * cos + dz * sin, z - dx * sin + dz * cos] as const,
  )
  return [{ outer }]
}
