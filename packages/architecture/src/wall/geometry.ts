/** 派生直墙在楼层平面的共享几何 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, measurePlanSegment } from '@gl/core'

/* 正式墙和绘制草稿都用有向中心线表达墙段 */
export interface WallSegment {
  readonly start: FloorPlanPoint
  readonly end: FloorPlanPoint
}

/* 从 node 的中心线与墙厚派生共享几何，rotation 为局部 X 轴对准中心线所需的绕 Y 轴弧度 */
export function getWallGeometry(node: WallSegment & { readonly thickness: number }) {
  const { start, end, thickness } = node
  const segment = measurePlanSegment(start, end)
  const halfThickness = thickness / 2
  /* 极端数值可能使长度溢出或半厚度下溢，此时没有可绘制的占地 */
  if (!segment || halfThickness === 0) return null

  return {
    ...segment,
    halfThickness,
    rotation: -Math.atan2(end[1] - start[1], end[0] - start[0]),
  }
}

/** 将 start、end 沿 geometry 的法向各偏移半墙厚，依次得到起点右、终点右、终点左、起点左 */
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
