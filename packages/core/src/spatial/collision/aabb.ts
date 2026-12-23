/** 计算楼层占用体的轴对齐包围盒，并按米制接触容差判断区间重叠 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon } from './polygon.js'

export const CONTACT_TOLERANCE = 1e-6

type Interval = readonly [min: number, max: number]

/* 已通过领域校验的闭合凸体，面环按顶点下标排列，相邻下标含末首对定义边 */
export interface ConvexPolyhedron {
  readonly vertices: readonly (readonly [x: number, y: number, z: number])[]
  readonly faces: readonly (readonly number[])[]
}

/* 从 convex 的全部楼层局部顶点计算范围，包含超出底面的斜面与悬挑 */
export function getConvexBounds(convex: ConvexPolyhedron) {
  /* axis 指定米制坐标分量 */
  function range(axis: number): Interval {
    let min = Infinity
    let max = -Infinity
    for (const point of convex.vertices) {
      min = Math.min(min, point[axis]!)
      max = Math.max(max, point[axis]!)
    }
    return [min, max]
  }
  return { convex, x: range(0), y: range(1), z: range(2) }
}

export type ConvexBounds = ReturnType<typeof getConvexBounds>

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

/* footprint 是凸体的俯视投影，仅供平面显示、对齐和轮廓查询 */
export interface FloorConvex {
  readonly convex: ConvexPolyhedron
  readonly footprint: FloorPlanPolygon
}

/* 一般实体保留独立凸片，投影只参与显示和对齐 */
export interface FloorCompound {
  readonly boundary: Pick<ConvexPolyhedron, 'vertices' | 'faces'>
  readonly parts: readonly ConvexPolyhedron[]
  readonly footprint: FloorPlanPolygon
}

/* 从 volume 的实际顶点、外环或长方体尺寸计算楼层局部轴对齐包围盒 */
export function getAxisAlignedBounds(volume: FloorBox | FloorPrism | FloorConvex | FloorCompound) {
  if ('parts' in volume) {
    const parts = volume.parts.map(getConvexBounds)
    /* axis 指向各凸片共用的楼层坐标轴 */
    function span(axis: 'x' | 'y' | 'z'): Interval {
      let low = Infinity,
        high = -Infinity
      for (const part of parts) {
        low = Math.min(low, part[axis][0])
        high = Math.max(high, part[axis][1])
      }
      return [low, high]
    }
    return { parts, footprint: volume.footprint, x: span('x'), y: span('y'), z: span('z') }
  }
  if ('convex' in volume) return { ...getConvexBounds(volume.convex), footprint: volume.footprint }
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
    /* 弧极值可能在两个样点之间，外弧弦高同时包住两侧的偏差 */
    const padding = volume.footprint.arcBand?.sagitta ?? 0
    return {
      x: [minX - padding, maxX + padding] as const,
      y: [volume.minY, volume.maxY] as const,
      z: [minZ - padding, maxZ + padding] as const,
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
