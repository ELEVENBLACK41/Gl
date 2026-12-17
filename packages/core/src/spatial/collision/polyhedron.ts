/** 用双方面法线与边叉积判断凸多面体和楼层占用体的三维相交 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import {
  CONTACT_TOLERANCE,
  type ConvexBounds,
  type ConvexPolyhedron,
  type FloorBounds,
  getVolumeCorners,
} from './aabb.js'
import { convexParts, isBoundary } from './polygon.js'

/* 三项投影相加前将单位轴和米制容差同步缩至四分之一，避免有限坐标的点积上溢 */
const projectionScale = 0.25
const tolerance = CONTACT_TOLERANCE * projectionScale

type Vector = ConvexPolyhedron['vertices'][number]

interface Solid {
  points: readonly Vector[]
  normals: Vector[]
  edges: Vector[]
  /* 凸片内部对角线在底面和顶面的端点，真实外边界不能豁免接触容差 */
  seams: [Vector, Vector][]
}

/* 将向量 v 缩放到最大分量为 1，避免后续叉积因边长量级溢出或下溢 */
function direction(v: Vector): Vector {
  const scale = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]))
  return [v[0] / scale, v[1] / scale, v[2] / scale]
}

/* 已校验的边从 a 指向 b，异号大坐标相减溢出时先将两端同时折半 */
function edge(a: Vector, b: Vector): Vector {
  const delta: Vector = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  if (delta.every(Number.isFinite)) return direction(delta)
  return direction([b[0] / 2 - a[0] / 2, b[1] / 2 - a[1] / 2, b[2] / 2 - a[2] / 2])
}

/* a、b 为已缩放的边方向，平行时叉积为零 */
function cross(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/* convex 的每条共边只收集一次，每个平面选叉积最大的转角避免连续共线点 */
function solid({ vertices, faces }: ConvexPolyhedron): Solid {
  const edges: Vector[] = []
  const normals: Vector[] = []
  for (const face of faces) {
    let previous = edge(vertices[face[face.length - 1]!]!, vertices[face[0]!]!)
    let best = 0
    let normal: Vector = [0, 0, 0]
    for (const [i, a] of face.entries()) {
      const b = face[(i + 1) % face.length]!
      const current = edge(vertices[a]!, vertices[b]!)
      if (a < b) edges.push(current)
      const candidate = cross(previous, current)
      const length = Math.hypot(...candidate)
      if (length > best) {
        normal = candidate
        best = length
      }
      previous = current
    }
    normals.push(normal)
  }
  return { points: vertices, normals, edges, seams: [] }
}

/* bounds 为竖直占用范围，沿高度拉伸已有二维凸片，保留剖分接缝来源 */
function prisms(bounds: FloorBounds) {
  const parts: Solid[] = []
  const up: Vector = [0, 1, 0]
  for (const part of convexParts(bounds.footprint ?? { outer: getVolumeCorners(bounds) })) {
    const { ring } = part
    const bottom = ring.map(/* x、z 已在楼层坐标系 */ ([x, z]): Vector => [x, bounds.y[0], z])
    const top = ring.map(/* 顶点与底面同序 */ ([x, z]): Vector => [x, bounds.y[1], z])
    const prism: Solid = { points: [...bottom, ...top], normals: [up], edges: [up], seams: [] }
    for (const [i, a] of ring.entries()) {
      const j = (i + 1) % ring.length
      const horizontal = edge(bottom[i]!, bottom[j]!)
      prism.edges.push(horizontal)
      prism.normals.push(cross(horizontal, up))
      if (!isBoundary(part, a, ring[j]!))
        prism.seams.push([bottom[i]!, bottom[j]!], [top[i]!, top[j]!])
    }
    parts.push(prism)
  }
  return parts
}

/* point 相对公共原点 origin 沿缩放轴 axis 投影，减少远离原点时的抵消 */
function project(point: Vector, origin: Vector, axis: Vector) {
  return (
    (point[0] - origin[0]) * axis[0] +
    (point[1] - origin[1]) * axis[1] +
    (point[2] - origin[2]) * axis[2]
  )
}

/* body 的所有顶点共用投影原点 origin 和缩放轴 axis */
function interval(body: Solid, origin: Vector, axis: Vector) {
  let min = Infinity
  let max = -Infinity
  for (const point of body.points) {
    const value = project(point, origin, axis)
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return { min, max }
}

/* 仅当 body 的整条内部接缝沿 axis 位于支撑端 limit 附近才豁免该端的容差，origin 为投影原点 */
function atSeam(body: Solid, limit: number, origin: Vector, axis: Vector) {
  if (axis[0] === 0 && axis[2] === 0) return false
  for (const [a, b] of body.seams) {
    if (
      Math.abs(project(a, origin, axis) - limit) <= tolerance &&
      Math.abs(project(b, origin, axis) - limit) <= tolerance
    )
      return true
  }
  return false
}

/* a、b 共享 origin。narrow 收集容差内的水平轴，adjacent 用于复核凸片是否共用竖向接缝 */
function intersects(a: Solid, b: Solid, origin: Vector, narrow?: Vector[], adjacent = false) {
  let seam: Vector | undefined
  /* candidate 是面法线或边叉积，按相同尺度比较投影和接触容差 */
  function separated(candidate: Vector) {
    const length = Math.hypot(...candidate)
    if (length === 0) return false
    const axis: Vector = [
      (candidate[0] / length) * projectionScale,
      (candidate[1] / length) * projectionScale,
      (candidate[2] / length) * projectionScale,
    ]
    const left = interval(a, origin, axis)
    const right = interval(b, origin, axis)
    if (adjacent) {
      const overlap = Math.min(left.max, right.max) - Math.max(left.min, right.min)
      const error =
        64 *
        Number.EPSILON *
        Math.max(Math.abs(left.min), Math.abs(left.max), Math.abs(right.min), Math.abs(right.max))
      if (overlap > error) return false
      /* 分离、上下贴合或沿两条独立轴同时接触，都不共享有面积的竖向界面 */
      if (
        overlap < -error ||
        axis[1] !== 0 ||
        (seam && Math.hypot(...cross(axis, seam)) > 64 * Number.EPSILON)
      )
        return true
      seam = axis
      return false
    }
    if (left.max <= right.min || right.max <= left.min) return true
    /* 竖向切分只能在水平轴割裂穿入量，先记录窄交集，所有轴均有正交叠后才可合并 */
    if (narrow && axis[1] === 0) {
      if (Math.min(left.max, right.max) - Math.max(left.min, right.min) <= tolerance)
        narrow.push(axis)
      return false
    }
    if (left.max - left.min <= tolerance) return true
    if (!b.seams.length && right.max - right.min <= tolerance) return true
    if (left.max - right.min <= tolerance && !atSeam(b, right.min, origin, axis)) return true
    return right.max - left.min <= tolerance && !atSeam(b, right.max, origin, axis)
  }
  if (a.normals.some(separated) || b.normals.some(separated)) return false
  for (const first of a.edges) {
    for (const second of b.edges) if (separated(cross(first, second))) return false
  }
  return !adjacent || !!seam
}

/* a、b 的交集下端靠近小实体，若最远端相减会溢出则该轴直接使用原始坐标 */
function projectionOrigin(a: ConvexBounds['x'], b: ConvexBounds['x']) {
  const start = Math.max(a[0], b[0])
  return Number.isFinite(Math.max(a[1], b[1]) - start) &&
    Number.isFinite(start - Math.min(a[0], b[0]))
    ? start
    : 0
}

/* first 为凸体，second 为已通过 AABB 粗筛的另一实体，任一凸片相交即冲突 */
export function overlapsPolyhedra(first: ConvexBounds, second: ConvexBounds | FloorBounds) {
  const origin: Vector = [
    projectionOrigin(first.x, second.x),
    projectionOrigin(first.y, second.y),
    projectionOrigin(first.z, second.z),
  ]
  const a = solid(first.convex)
  if ('convex' in second) return intersects(a, solid(second.convex), origin)
  return prisms(second).some(/* part 已在同一楼层坐标系 */ (part) => intersects(a, part, origin))
}

/* bounds 为同层粗筛结果，整件只构建一次凸片和分离轴 */
function pieces(bounds: FloorBounds | ConvexBounds) {
  if ('parts' in bounds && bounds.parts)
    return bounds.parts.map(/* part 为分区包围盒 */ (part) => solid(part.convex))
  return 'convex' in bounds ? [solid(bounds.convex)] : prisms(bounds)
}

/* first、second 至少一方由多个凸片组成。只有实际穿入的相邻凸片才能跨接缝累加宽度 */
export function overlapsCompound(
  first: FloorBounds | ConvexBounds,
  second: FloorBounds | ConvexBounds,
) {
  const origin: Vector = [
    projectionOrigin(first.x, second.x),
    projectionOrigin(first.y, second.y),
    projectionOrigin(first.z, second.z),
  ]
  const left = pieces(first),
    right = pieces(second)
  const hits: { a: Solid; b: Solid; narrow: Vector[] }[] = []
  for (const a of left)
    for (const b of right) {
      const narrow: Vector[] = []
      if (!intersects(a, b, origin, narrow)) continue
      if (!narrow.length) return true
      hits.push({ a, b, narrow })
    }
  if (hits.length < 2) return false
  /* hit 在水平轴 axis 上的共同覆盖区间，外边界之外不计入深度 */
  function span(hit: (typeof hits)[number], axis: Vector) {
    const a = interval(hit.a, origin, axis),
      b = interval(hit.b, origin, axis)
    return { min: Math.max(a.min, b.min), max: Math.min(a.max, b.max) }
  }
  /* 从一个交叠区出发，只沿两侧共同的接缝扩展，不能把空间分离的浅接触相加 */
  const remaining = new Set(hits)
  for (const start of hits) {
    if (!remaining.delete(start)) continue
    const group = [start]
    for (const current of group) {
      for (const candidate of remaining) {
        if (
          current.a !== candidate.a &&
          !intersects(current.a, candidate.a, origin, undefined, true)
        )
          continue
        if (
          current.b !== candidate.b &&
          !intersects(current.b, candidate.b, origin, undefined, true)
        )
          continue
        group.push(candidate)
        remaining.delete(candidate)
      }
    }
    if (group.length < 2) continue
    if (
      group.some(
        /* hit 的每条临界轴都必须跨过接缝 */ (hit) =>
          hit.narrow.every(
            /* axis 为临界轴 */ (axis) => {
              const range = span(hit, axis)
              const intervals = group.map(
                /* other 为通过所有分离轴的候选 */ (other) => span(other, axis),
              )
              let changed = true
              while (changed) {
                changed = false
                for (const { min, max } of intervals) {
                  if (min > range.max || max < range.min) continue
                  if (min < range.min || max > range.max) {
                    range.min = Math.min(range.min, min)
                    range.max = Math.max(range.max, max)
                    changed = true
                  }
                }
              }
              return range.max - range.min > tolerance
            },
          ),
      )
    )
      return true
  }
  return false
}
