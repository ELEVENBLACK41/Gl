/** 派生直墙在楼层平面的共享几何 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { WallNode } from './schema.js'

/* 从已校验的直墙 node 派生两侧视图共用的几何，rotation 为局部 X 轴对准中心线所需的绕 Y 轴弧度 */
export function getWallGeometry(node: Readonly<WallNode>) {
  const { start, end, thickness } = node
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)
  const halfThickness = thickness / 2
  /* 极端数值可能使长度溢出或半厚度下溢，此时没有可绘制的占地 */
  if (!Number.isFinite(length) || halfThickness === 0) return null

  return {
    length,
    center: [start[0] + dx / 2, start[1] + dz / 2] as const,
    normal: [-dz / length, dx / length] as const,
    halfThickness,
    rotation: -Math.atan2(dz, dx),
  }
}
