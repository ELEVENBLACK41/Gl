/** 从正式墙中心线派生同层端点斜接轮廓，保持每面墙独立拾取
 *  墙体的斜相交的算法
 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { getWallGeometry } from './geometry.js'
import { buildWallRing } from './plan.js'
import { WallNodeSchema } from './schema.js'

interface WallEnd {
  id: string
  point: FloorPlanPoint
  opposite: FloorPlanPoint
  levelId: string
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

/* 按 nodes 中的楼层和精确端点分组，为同端点墙体派生共用分界 */
export function buildJoinedWallPlans(nodes: readonly Readonly<BaseNode>[]) {
  const ends = new Map<string, WallEnd[]>()
  const joined = new Map<string, WallEnd>()
  for (const node of nodes) {
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = WallNodeSchema.parse(node)
    const geometry = getWallGeometry(wall)
    if (!geometry) continue
    const { normal, length, halfThickness } = geometry
    const ring = buildWallRing(wall.start, wall.end, geometry)
    const bevels = new Map<number, FloorPlanPoint>()
    for (const atStart of [true, false]) {
      const point = atStart ? wall.start : wall.end
      const direction: FloorPlanPoint = atStart ? [normal[1], -normal[0]] : [-normal[1], normal[0]]
      const key = endKey(wall.parentId, point)
      const group = ends.get(key) ?? []
      group.push({
        id: wall.id,
        point,
        opposite: atStart ? wall.end : wall.start,
        levelId: wall.parentId,
        direction,
        length,
        halfThickness,
        ring,
        bevels,
        atStart,
      })
      ends.set(key, group)
    }
  }

  for (const group of ends.values()) {
    if (group.length > 2) {
      if (joinWallJunction(group, ends)) {
        for (const end of group) joined.set(end.id, end)
      }
      continue
    }
    const [a, b] = group
    if (group.length !== 2 || !a || !b) continue
    if (!joinRightAngle(a, b) && !joinObliqueWalls(a, b, ends)) continue
    joined.set(a.id, a)
    joined.set(b.id, b)
  }
  const plans = new Map<string, FloorPlanPolygon>()
  for (const { id, ring, bevels } of joined.values()) {
    plans.set(id, {
      outer: ring.flatMap(
        /* 在原端面边的 point 后插入削角分界顶点 */
        (point, index) => {
          const bevel = bevels.get(index)
          return bevel ? [point, bevel] : [point]
        },
      ),
    })
  }
  return plans
}
