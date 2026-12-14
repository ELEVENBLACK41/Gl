/** 从正式墙中心线派生同层端点和墙身接角轮廓，保持每面墙独立拾取
 *  墙体的斜相交的算法
 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { getWallGeometry } from './geometry.js'
import { buildWallRing } from './plan.js'
import { wallJunctionSegments } from './wall-junctions.js'

interface WallEnd {
  id: string
  point: FloorPlanPoint
  opposite: FloorPlanPoint
  levelId: string
  height: number
  direction: FloorPlanPoint
  length: number
  halfThickness: number
  ring: FloorPlanPoint[]
  bevels: Map<number, FloorPlanPoint>
  atStart: boolean
}

/* 沿端点 a、b 各自指向墙内的单位方向求两侧边线的交点，内侧最多收至墙段中点 */
function joinRightAngle(a: WallEnd, b: WallEnd) {
  const [ax, az] = a.direction
  const [bx, bz] = b.direction
  if (Math.abs(ax * bx + az * bz) > 1e-10) return false

  const [x, z] = a.point
  const alongA = Math.min(b.halfThickness, a.length / 2)
  const alongB = Math.min(a.halfThickness, b.length / 2)
  const inner: FloorPlanPoint = [x + ax * alongA + bx * alongB, z + az * alongA + bz * alongB]
  const outer: FloorPlanPoint = [
    x - ax * b.halfThickness - bx * a.halfThickness,
    z - az * b.halfThickness - bz * a.halfThickness,
  ]

  const left = ax * bz - az * bx > 0
  setCorner(a, left, inner, outer)
  setCorner(b, !left, inner, outer)
  return true
}

const miterLimit = 10

/* left 指相邻墙所在侧，inner 与 outer 对应内外角，bevel 为削角时两墙共用的分界点 */
function setCorner(
  end: WallEnd,
  left: boolean,
  inner: FloorPlanPoint,
  outer: FloorPlanPoint,
  bevel?: FloorPlanPoint,
) {
  const leftIndex = end.atStart ? 3 : 1
  const rightIndex = end.atStart ? 0 : 2
  end.ring[leftIndex] = left ? inner : outer
  end.ring[rightIndex] = left ? outer : inner
  if (bevel) end.bevels.set(end.atStart ? 3 : 1, bevel)
}

/* endKey 用 levelId 和 point 精确定位同层接点 */
function endKey(levelId: string, point: FloorPlanPoint) {
  return JSON.stringify([levelId, ...point])
}

/* group 中同向重叠的墙无法各自分配接角扇区 */
function hasOverlappingDirections(group: readonly WallEnd[]) {
  return group.some(
    /* 只比较 index 之前的方向，避免重复检查同一对端点 */
    ({ direction: [ax, az] }, index) => group.slice(0, index).some(
      /* b 与当前方向同向共线时，两个墙身重叠 */
      ({ direction: [bx, bz] }) => Math.abs(ax * bz - az * bx) <= 1e-10 && ax * bx + az * bz > 0,
    ),
  )
}

/* end 的另一端也参与斜接时各用半段，自由端和共线续墙留出少量防重合间距 */
function getInsetLimit(end: WallEnd, ends: ReadonlyMap<string, WallEnd[]>) {
  const group = ends.get(endKey(end.levelId, end.opposite))
  if (group && group.length > 2 && !hasOverlappingDirections(group)) return end.length / 2
  if (group?.length === 2) {
    const [a, b] = group
    if (a && b && Math.abs(a.direction[0] * b.direction[1] - a.direction[1] * b.direction[0]) > 1e-10) {
      return end.length / 2
    }
  }
  return end.length * 0.99
}

/* 求端点 a、b 的内外偏移线交点，ends 用于给另一端接缝预留长度 */
function joinObliqueWalls(a: WallEnd, b: WallEnd, ends: ReadonlyMap<string, WallEnd[]>) {
  const [ax, az] = a.direction
  const [bx, bz] = b.direction
  const cross = ax * bz - az * bx
  const sine = Math.abs(cross)
  if (sine <= 1e-10) return false

  const [x, z] = a.point
  const dx = (ax * b.halfThickness + bx * a.halfThickness) / sine
  const dz = (az * b.halfThickness + bz * a.halfThickness) / sine
  const limit = miterLimit * Math.max(a.halfThickness, b.halfThickness)
  const distance = Math.hypot(dx, dz)
  if (!Number.isFinite(distance)) return false
  const travelA = dx * ax + dz * az
  const travelB = dx * bx + dz * bz
  const scale = Math.min(
    1,
    getInsetLimit(a, ends) / Math.max(0, travelA),
    getInsetLimit(b, ends) / Math.max(0, travelB),
  )
  const inner: FloorPlanPoint = [x + dx * scale, z + dz * scale]
  const left = cross > 0
  /* 异厚钝角的外角也可能朝墙内推进，最多到墙段中点 */
  const outerScale = Math.min(
    1,
    limit / distance,
    a.length / (2 * Math.max(0, -travelA)),
    b.length / (2 * Math.max(0, -travelB)),
  )
  const outer: FloorPlanPoint = [x - dx * outerScale, z - dz * outerScale]
  if (distance <= limit || travelA < 0 || travelB < 0) {
    setCorner(a, left, inner, outer)
    setCorner(b, !left, inner, outer)
    return true
  }

  /* 保持每面墙外边沿原偏移线，按夹角方向截去超限尖端 */
  const sign = Math.sign(cross)
  const alongA = travelA * outerScale
  const alongB = travelB * outerScale
  const capA: FloorPlanPoint = [
    x + sign * az * a.halfThickness - ax * alongA,
    z - sign * ax * a.halfThickness - az * alongA,
  ]
  const capB: FloorPlanPoint = [
    x - sign * bz * b.halfThickness - bx * alongB,
    z + sign * bx * b.halfThickness - bz * alongB,
  ]
  const bevel: FloorPlanPoint = [(capA[0] + capB[0]) / 2, (capA[1] + capB[1]) / 2]
  setCorner(a, left, inner, capA, bevel)
  setCorner(b, !left, inner, capB, bevel)
  return true
}

/* group 内的墙按方向排序，ends 提供另一端的接角范围，相邻两墙共享扇区角点 */
function joinWallJunction(group: readonly WallEnd[], ends: ReadonlyMap<string, WallEnd[]>) {
  /* 同一中心线的两侧方向相反，正式拆分后与临时接点沿用相同的高度和限长保护 */
  const crossesBody = group.some(
    /* 检查当前方向与其他墙端方向是否反向共线 */
    ({ direction: [ax, az] }) => group.some(
      /* 两个单位方向叉积接近零，点积为负时方向相反 */
      ({ direction: [bx, bz] }) => Math.abs(ax * bz - az * bx) <= 1e-10 && ax * bx + az * bz < 0,
    ),
  )
  if (crossesBody && group.some(/* 对照同一接点首墙高度 */ (end) => end.height !== group[0]!.height))
    return false
  if (hasOverlappingDirections(group)) return false
  const directions = group.map(
    /* end.direction 指向墙身，angle 是楼层 XZ 平面的方向角 */
    (end) => ({ end, angle: Math.atan2(end.direction[1], end.direction[0]) }),
  ).sort(
    /* 归并绕接点逆时针相邻的方向 */
    (a, b) => a.angle - b.angle,
  )
  const corners: FloorPlanPoint[] = []
  for (const [i, current] of directions.entries()) {
    const next = directions[(i + 1) % directions.length]!
    const a = current.end
    const b = next.end
    const [ax, az] = a.direction
    const [bx, bz] = b.direction
    const cross = ax * bz - az * bx
    const [x, z] = a.point
    if (Math.abs(cross) <= 1e-10) {
      /* 反向共线采用同侧墙厚的中线 */
      const thickness = (a.halfThickness + b.halfThickness) / 2
      corners.push([x - az * thickness, z + ax * thickness])
      continue
    }
    /* 相邻墙边线交点，外侧扇区使用负向交点 */
    const dx = (ax * b.halfThickness + bx * a.halfThickness) / cross
    const dz = (az * b.halfThickness + bz * a.halfThickness) / cross
    const distance = Math.hypot(dx, dz)
    if (!Number.isFinite(distance)) return false
    const scale = Math.min(
      1,
      cross < 0 ? miterLimit * Math.max(a.halfThickness, b.halfThickness) / distance : 1,
      getInsetLimit(a, ends) / Math.max(0, dx * ax + dz * az),
      getInsetLimit(b, ends) / Math.max(0, dx * bx + dz * bz),
    )
    /* 墙身两侧必须保持原宽，短余段无法容纳交点时保留整组原墙带 */
    if (crossesBody && scale < 1) return false
    corners.push([x + dx * scale, z + dz * scale])
  }

  for (const [i, { end }] of directions.entries()) {
    const left = corners[i]!
    const right = corners[(i + corners.length - 1) % corners.length]!
    /* 每面墙分到两条扇区边，分界经过共同端点，墙体轮廓可独立拾取 */
    setCorner(end, true, left, right, end.point)
  }
  return true
}

/* parts 沿原墙有序，依次走右侧和反向左侧，T 接贯通侧省去往返接点的内部线 */
function joinWallSides(parts: WallEnd[]) {
  const outer: FloorPlanPoint[] = []
  for (const forward of [true, false]) {
    for (let i = 0; i < parts.length; i++) {
      const part = parts[forward ? i : parts.length - 1 - i]!
      const from = part.ring[forward ? 0 : 2]!
      const to = part.ring[forward ? 1 : 3]!
      if (i === 0) outer.push(from)
      else if (part.bevels.has(forward ? 3 : 1) && outer.at(-1) !== from) {
        /* 两侧扇区分界在交点相遇，保留交点两边各自的墙角 */
        outer.push(forward ? part.point : part.opposite, from)
      }
      outer.push(to)
      if (i === parts.length - 1) {
        const bevel = part.bevels.get(forward ? 1 : 3)
        if (bevel) outer.push(bevel)
      }
    }
  }
  return outer
}

/* 按 nodes 中的楼层和临时分段端点求接角，向视口和摆放查询返回原墙 ID */
export function buildJoinedWallPlans(nodes: readonly Readonly<BaseNode>[]) {
  const ends = new Map<string, WallEnd[]>()
  const parts = new Map<string, WallEnd[]>()
  const joined = new Set<string>()
  for (const { wall, start, end } of wallJunctionSegments(nodes)) {
    const geometry = getWallGeometry({ start, end, thickness: wall.thickness })
    if (!geometry) continue
    const { normal, length, halfThickness } = geometry
    const ring = buildWallRing(start, end, geometry)
    const bevels = new Map<number, FloorPlanPoint>()
    for (const atStart of [true, false]) {
      const point = atStart ? start : end
      const direction: FloorPlanPoint = atStart ? [normal[1], -normal[0]] : [-normal[1], normal[0]]
      const key = endKey(wall.parentId, point)
      const group = ends.get(key) ?? []
      const entry: WallEnd = {
        id: wall.id,
        point,
        opposite: atStart ? end : start,
        levelId: wall.parentId,
        height: wall.height,
        direction,
        length,
        halfThickness,
        ring,
        bevels,
        atStart,
      }
      if (atStart) {
        const segments = parts.get(wall.id) ?? []
        segments.push(entry)
        parts.set(wall.id, segments)
      }
      group.push(entry)
      ends.set(key, group)
    }
  }

  for (const group of ends.values()) {
    if (group.length > 2) {
      if (joinWallJunction(group, ends)) {
        for (const end of group) joined.add(end.id)
      }
      continue
    }
    const [a, b] = group
    if (group.length !== 2 || !a || !b) continue
    if (!joinRightAngle(a, b) && !joinObliqueWalls(a, b, ends)) continue
    joined.add(a.id)
    joined.add(b.id)
  }
  const plans = new Map<string, FloorPlanPolygon>()
  for (const id of joined) plans.set(id, { outer: joinWallSides(parts.get(id)!) })
  return plans
}
