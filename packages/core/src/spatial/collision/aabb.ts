/** 计算楼层占用体的轴对齐包围盒，并按米制接触容差判断区间重叠 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon } from './polygon.js'

export const CONTACT_TOLERANCE = 1e-6

type Interval = readonly [min: number, max: number]

/* position 为底面中心，size 按 X、Y、Z 排列，rotation 为绕 Y 轴的弧度 */
export interface FloorBox {
  readonly position: readonly [x: number, y: number, z: number]
  readonly size: readonly [width: number, height: number, depth: number]
  readonly rotation: number
}

/* footprint 已包含楼层局部平移和旋转，minY、maxY 是同一坐标系的下界和上界 */
export interface FloorPrism {
  readonly footprint: FloorPlanPolygon
  readonly minY: number
  readonly maxY: number
}

/* 从 volume 的实际外环或长方体尺寸计算楼层局部轴对齐包围盒 */
export function getAxisAlignedBounds(volume: FloorBox | FloorPrism) {
  if ('footprint' in volume) {
    let minX = Infinity
    let minZ = Infinity
    let maxX = -Infinity
    let maxZ = -Infinity
    for (const [x, z] of volume.footprint.outer) {
      minX = Math.min(minX, x)
      minZ = Math.min(minZ, z)
      maxX = Math.max(maxX, x)
      maxZ = Math.max(maxZ, z)
    }
    return {
      x: [minX, maxX] as const,
      y: [volume.minY, volume.maxY] as const,
      z: [minZ, maxZ] as const,
      footprint: volume.footprint,
    }
  }
  const [x, y, z] = volume.position
  const [width, height, depth] = volume.size
  const cos = Math.cos(volume.rotation)
  const sin = Math.sin(volume.rotation)
  const halfX = (width / 2) * Math.abs(cos) + (depth / 2) * Math.abs(sin)
  const halfZ = (width / 2) * Math.abs(sin) + (depth / 2) * Math.abs(cos)

  return {
    x: [x - halfX, x + halfX] as const,
    y: [y, y + height] as const,
    z: [z - halfZ, z + halfZ] as const,
    volume,
    cos,
    sin,
  }
}

/* first 和 second 的交叠长度超过米制接触容差时才算重叠 */
export function overlaps(first: Interval, second: Interval) {
  return Math.min(first[1], second[1]) - Math.max(first[0], second[0]) > CONTACT_TOLERANCE
}

export type FloorBounds = ReturnType<typeof getAxisAlignedBounds>
export type BoxBounds = Extract<FloorBounds, { volume: FloorBox }>

/* 读取占地外环，长方体复用 bounds 的朝向按环绕顺序计算四角，供吸附和精判共用 */
export function getVolumeCorners(bounds: FloorBounds): readonly FloorPlanPoint[] {
  if (bounds.footprint) return bounds.footprint.outer
  const { volume, cos, sin } = bounds
  const [x, , z] = volume.position
  const [width, , depth] = volume.size
  const halfX = width / 2
  const halfZ = depth / 2
  const offsets: FloorPlanPoint[] = [
    [-halfX, -halfZ],
    [halfX, -halfZ],
    [halfX, halfZ],
    [-halfX, halfZ],
  ]
  return offsets.map(
    /* dx、dz 为构件局部偏移，转换到楼层 XZ 坐标 */
    ([dx, dz]) => [x + dx * cos + dz * sin, z - dx * sin + dz * cos] as const,
  )
}
