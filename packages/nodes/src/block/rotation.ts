/** 从楼层局部指针方向计算 Block 绕自身 Y 轴的整体旋转 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'

/* origin 是节点局部原点在楼层中的 XZ，rotation 是起始弧度，start 为空时由菜单直接指定局部 +X 朝向，point 是当前落点 */
export function getBlockRotation(
  origin: FloorPlanPoint,
  rotation: number,
  start: FloorPlanPoint | null,
  point: FloorPlanPoint,
) {
  const [x, z] = origin
  /* target 是相对同一原点取向的楼层点，统一零的符号，避免负 X 轴两侧出现整圈误差 */
  function direction(target: FloorPlanPoint) {
    const dz = target[1] - z
    return Math.atan2(dz === 0 ? 0 : -dz, target[0] - x)
  }
  if (point[0] === x && point[1] === z) return rotation
  const angle = direction(point)
  if (!start) return angle
  const delta = angle - direction(start)
  return rotation + Math.atan2(Math.sin(delta), Math.cos(delta))
}
