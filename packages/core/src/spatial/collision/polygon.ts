/** 用凸多边形分离轴判定楼层占地相交，支持凹形和内孔 */
/* 最后修改时间：2026-12-28；Edit By 性感蟑螂-Sliye */

import earcut, { flatten } from 'earcut'
import { cornerTurn } from '../geometry/simple-ring.js'
import { CONTACT_TOLERANCE, overlaps } from './aabb.js'

/* 楼层局部 XZ 米制顶点，轮廓以点序闭合，首点只记录一次 */
export type FloorPlanPoint = readonly [x: number, z: number]
export type FloorPlanRing = readonly FloorPlanPoint[]

/* outer 与每个 holes 环各有至少三个顶点，内孔归属于当前外环 */
export interface FloorPlanPolygon {
  readonly outer: FloorPlanRing
  readonly holes?: readonly FloorPlanRing[]
  /** 同心弧带，首侧正序、另一侧逆序，sagitta 为外弧单段最大弦高 */
  readonly arcBand?: {
    readonly midpoint: FloorPlanPoint
    readonly tangent: FloorPlanPoint
    readonly radius: number
    readonly halfWidth: number
    readonly sweep: number
    readonly sagitta: number
    /** 斜端盖从弧中点分别量向起端和末端的内外弧角度，平端默认取半圆心角 */
    readonly ends?: readonly [
      { readonly inner: number; readonly outer: number },
      { readonly inner: number; readonly outer: number },
    ]
  }
}

/* 简单环 ring 的非共线拐角同向时，直接用原环进行凸多边形判定 */
function isConvex(ring: FloorPlanRing) {
  let direction = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!
    const b = ring[(i + 1) % ring.length]!
    const c = ring[(i + 2) % ring.length]!
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (!turn) continue
    if (direction * turn < 0) return false
    direction = Math.sign(turn)
  }
  return direction !== 0
}

interface ConvexPart {
  ring: FloorPlanRing
  /* 剖分后的各片共享原始环的相邻点表，未剖分时所有边都是真实边界 */
  boundary?: ReadonlyMap<FloorPlanPoint, FloorPlanPoint>
}

/* 将外环 outer 中仅在一个顶点相接的区域分开，避免跨越接点剖分并误判真实边界 */
function splitTouchingRings(outer: FloorPlanRing) {
  const rings: FloorPlanRing[] = []
  const path: FloorPlanPoint[] = []
  const positions = new Map<string, number>()
  for (const point of outer) {
    const key = String(point)
    const index = positions.get(key)
    if (index !== undefined) {
      const ring = path.splice(index)
      for (const vertex of ring) positions.delete(String(vertex))
      if (ring.length >= 3) rings.push(ring)
    }
    positions.set(key, path.length)
    path.push(point)
  }
  if (path.length >= 3) rings.push(path)
  return rings
}

/* 仅分解带孔或凹形占地，outer 和 holes 共享同一套顶点索引 */
export function convexParts({ outer, holes }: FloorPlanPolygon): ConvexPart[] {
  if (!holes?.length) {
    if (isConvex(outer)) return [{ ring: outer }]
    const regions = splitTouchingRings(outer)
    if (regions.length > 1) {
      return regions.flatMap(/* ring 为一个独立的简单区域 */ (ring) => convexParts({ outer: ring }))
    }
  }
  const rings = [outer, ...(holes ?? [])]
  const boundary = new Map<FloorPlanPoint, FloorPlanPoint>()
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) boundary.set(ring[i]!, ring[(i + 1) % ring.length]!)
  }
  const data = flatten(rings)
  const indices = earcut(data.vertices, data.holes)
  const points = rings.flat()
  const parts: ConvexPart[] = []
  const unmatched = new Set<number>()
  for (let i = 0; i < indices.length; i += 3) {
    const ring = [points[indices[i]!]!, points[indices[i + 1]!]!, points[indices[i + 2]!]!]
    const part = { ring, boundary }
    parts.push(part)
    /* 反向成对的剖分边是完整接缝，只有未配对的长边可能跨过被略去的原环顶点 */
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j]!
      const b = indices[i + ((j + 1) % 3)]!
      if (isBoundary(part, points[a]!, points[b]!)) continue
      if (!unmatched.delete(b * points.length + a)) unmatched.add(a * points.length + b)
    }
  }
  if (unmatched.size) restoreBoundaryVertices(parts)
  return parts
}

/* 直接读取当前凸片 ring 在坐标轴 axis 上的区间，避免减去极远端点后丢失小构件的跨度 */
function axisRange(ring: FloorPlanRing, axis: 0 | 1) {
  let min = Infinity
  let max = -Infinity
  for (const point of ring) {
    min = Math.min(min, point[axis])
    max = Math.max(max, point[axis])
  }
  return [min, max] as const
}

/** 将 ring 投影到边 origin → end 的单位法线 (nx, nz)，区间沿用米制接触容差 */
function project(ring: FloorPlanRing, origin: FloorPlanPoint, end: FloorPlanPoint, nx: number, nz: number) {
  let min = Infinity
  let max = -Infinity
  for (const [x, z] of ring) {
    /* 边的两个端点投影均为零，归一化舍入不能把剖分片的共顶点变成穿透 */
    const value = x === end[0] && z === end[1] ? 0 : (x - origin[0]) * nx + (z - origin[1]) * nz
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return [min, max] as const
}

/* 只对原始轮廓边 a、b 应用接触容差，boundary 没有记录的对角线属于剖分内部 */
export function isBoundary({ boundary }: ConvexPart, a: FloorPlanPoint, b: FloorPlanPoint) {
  return !boundary || boundary.get(a) === b || boundary.get(b) === a
}

/* 恢复 parts 剖分时被略去的共线顶点，避免一条边同时跨过孔壁和内部接缝 */
function restoreBoundaryVertices(parts: ConvexPart[]) {
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!
    const { ring, boundary } = part
    if (!boundary) continue
    /* 只有剖分三角形携带边界表，沿边内的原环顶点劈开后继续检查两个子片 */
    for (let i = 0; i < 3; i++) {
      const a = ring[i]!
      const b = ring[(i + 1) % 3]!
      if (isBoundary(part, a, b)) continue
      const axis = a[0] === b[0] ? 1 : 0
      const low = Math.min(a[axis], b[axis])
      const high = Math.max(a[axis], b[axis])
      for (const point of boundary.keys()) {
        if (point[axis] <= low || point[axis] >= high || cornerTurn(a, b, point) !== 0) continue
        const c = ring[(i + 2) % 3]!
        parts[index] = { ring: [a, point, c], boundary }
        parts.push({ ring: [point, b, c], boundary })
        break
      }
      if (parts[index] !== part) {
        index--
        break
      }
    }
  }
}

/* 以 origin 为边上原点，沿法线 (nx, nz) 检查 other 的内部剖分边是否也在接触容差内 */
function reachesSeam(other: ConvexPart, origin: FloorPlanPoint, nx: number, nz: number) {
  if (!other.boundary) return false
  let a = other.ring[other.ring.length - 1]!
  for (const b of other.ring) {
    if (
      !isBoundary(other, a, b) &&
      Math.abs((a[0] - origin[0]) * nx + (a[1] - origin[1]) * nz) <= CONTACT_TOLERANCE &&
      Math.abs((b[0] - origin[0]) * nx + (b[1] - origin[1]) * nz) <= CONTACT_TOLERANCE
    ) {
      return true
    }
    a = b
  }
  return false
}

/* 逐条检查 base 的边法线，任一轴能分离 base 与 other 即可排除这对凸片 */
function separated(base: ConvexPart, other: ConvexPart) {
  const { ring, boundary } = base
  let a = ring[ring.length - 1]!
  for (const b of ring) {
    /* 轴向边直接比较法线方向的坐标范围，角点相接拆出的子环也要独立判断 */
    if (!boundary && !other.boundary && (a[0] === b[0] || a[1] === b[1])) {
      const axis = a[0] === b[0] ? 0 : 1
      if (!overlaps(axisRange(ring, axis), axisRange(other.ring, axis))) return true
      a = b
      continue
    }
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const length = Math.hypot(dx, dz)
    if (length > 0) {
      const nx = -dz / length
      const nz = dx / length
      const first = project(ring, a, b, nx, nz)
      const second = project(other.ring, a, b, nx, nz)
      if (!boundary && !other.boundary) {
        if (!overlaps(first, second)) return true
      } else {
        /* 内部剖分线只判断是否分离，不能从两侧三角片各扣一次接触容差 */
        if (first[1] <= second[0] || second[1] <= first[0]) return true
        /* 未剖分的凸体在自身法线上的宽度就是实际厚度，旋转后的包围盒可能高估它 */
        if (!boundary && first[1] - first[0] <= CONTACT_TOLERANCE) return true
        if (isBoundary(base, a, b)) {
          /* 当前真实边在投影原点，按本片向内的一侧量取另一片穿过此边的深度 */
          const penetration = first[1] > -first[0] ? second[1] : -second[0]
          if (penetration <= CONTACT_TOLERANCE && !reachesSeam(other, a, nx, nz)) return true
        }
      }
    }
    a = b
  }
  return false
}

/* first 和 second 已通过高度与包围盒粗筛，任一对凸片内部重叠即为冲突 */
export function overlapsPolygons(first: FloorPlanPolygon, second: FloorPlanPolygon) {
  const a = convexParts(first)
  const b = convexParts(second)
  for (const left of a) {
    for (const right of b) {
      if (!separated(left, right) && !separated(right, left)) return true
    }
  }
  return false
}
