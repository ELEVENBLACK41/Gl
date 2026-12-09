/** 从正式墙中心线派生同层直角斜接轮廓，保持每面墙独立拾取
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
  direction: FloorPlanPoint
  length: number
  halfThickness: number
  ring: FloorPlanPoint[]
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

  /* left 表示相邻墙位于从端点向墙内看时的左侧，终点方向与存储方向相反 */
  function setCorner(end: WallEnd, left: boolean) {
    const leftIndex = end.atStart ? 3 : 1
    const rightIndex = end.atStart ? 0 : 2
    end.ring[leftIndex] = left ? inner : outer
    end.ring[rightIndex] = left ? outer : inner
  }

  const left = ax * bz - az * bx > 0
  setCorner(a, left)
  setCorner(b, !left)
  return true
}

/* 按 nodes 中的楼层和精确端点分组，仅覆盖恰有两面正交墙相接的轮廓 */
export function buildJoinedWallPlans(nodes: readonly Readonly<BaseNode>[]) {
  const ends = new Map<string, WallEnd[]>()
  const plans = new Map<string, FloorPlanPolygon>()
  for (const node of nodes) {
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = WallNodeSchema.parse(node)
    const geometry = getWallGeometry(wall)
    if (!geometry) continue
    const { normal, length, halfThickness } = geometry
    const ring = buildWallRing(wall.start, wall.end, geometry)
    for (const atStart of [true, false]) {
      const point = atStart ? wall.start : wall.end
      const direction: FloorPlanPoint = atStart ? [normal[1], -normal[0]] : [-normal[1], normal[0]]
      const key = JSON.stringify([wall.parentId, ...point])
      const group = ends.get(key) ?? []
      group.push({ id: wall.id, point, direction, length, halfThickness, ring, atStart })
      ends.set(key, group)
    }
  }

  for (const group of ends.values()) {
    const [a, b] = group
    if (group.length !== 2 || !a || !b || !joinRightAngle(a, b)) continue
    plans.set(a.id, { outer: a.ring })
    plans.set(b.id, { outer: b.ring })
  }
  return plans
}
