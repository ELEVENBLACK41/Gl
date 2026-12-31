/** 按净区不可能跨越的空带划分独立墙组，复用未变化组的追面与量测结果 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { createSegmentRangeQuery, type FloorPlanPoint } from '@gl/core'
import type { WallNode } from '../wall/schema.js'
import { wallJunctionTolerance, wallRangesOverlap } from '../wall/wall-junctions.js'
import { getRoomInteriors } from './room-interior.js'

type Interiors = ReturnType<typeof getRoomInteriors>
/** 按整组冻结墙的原序逐级弱引用，失败候选和撤销分支不会覆盖仍在使用的量测 */
interface GroupCache {
  next: WeakMap<WallNode, GroupCache>
  interiors?: Interiors
}
const groups: GroupCache = { next: new WeakMap() }

/** walls 在 axis 轴上按各自半厚向外扩张，再按投影间隙分开。围合投影连续，孤墙和嵌套环不会被切到圈外 */
function splitBands(walls: WallNode[], axis: 0 | 1) {
  const bands: WallNode[][] = []
  let high = -Infinity
  let band: WallNode[] = []
  /** wall 的投影起点与存储方向无关 */
  function low(wall: WallNode) {
    return Math.min(wall.start[axis], wall.end[axis]) - wall.thickness / 2
  }
  for (const wall of walls.sort(/** 按投影起点扫描 */ (a, b) => low(a) - low(b))) {
    if (!band.length || low(wall) > high + wallJunctionTolerance) {
      band = []
      bands.push(band)
    }
    band.push(wall)
    high = Math.max(high, Math.max(wall.start[axis], wall.end[axis]) + wall.thickness / 2)
  }
  return bands
}

/** point 是邻墙端点。精确落在正交墙 wall 上时，T 接和共端接角都沿用原端点 */
function onAxis(point: FloorPlanPoint, wall: WallNode) {
  const fixed = wall.start[0] === wall.end[0] ? 0 : 1
  const along = fixed === 0 ? 1 : 0
  return (
    point[fixed] === wall.start[fixed] &&
    point[along] >= Math.min(wall.start[along], wall.end[along]) &&
    point[along] <= Math.max(wall.start[along], wall.end[along])
  )
}

/** walls 已按空间隔离。需要推算交点的 X 接和容差内近接仍沿用原楼层的完整扫描顺序 */
function needsFullNetwork(walls: WallNode[]) {
  const query = createSegmentRangeQuery(walls)
  for (const a of walls) {
    for (const b of query(a, wallJunctionTolerance)) {
      if (a.id >= b.id || !wallRangesOverlap(a, b)) continue
      if (!onAxis(a.start, b) && !onAxis(a.end, b) && !onAxis(b.start, a) && !onAxis(b.end, a))
        return true
    }
  }
  return false
}

/** walls 为同一楼层的正式候选，每次按当前范围重分组，只有组内全部墙引用与原序一致才可复用 */
export function getGroupedInteriors(walls: WallNode[]): Interiors {
  const order = new Map<WallNode, number>()
  for (const [i, wall] of walls.entries()) {
    const { start, end } = wall
    if (
      !Object.isFrozen(wall) ||
      !Object.isFrozen(start) ||
      !Object.isFrozen(end) ||
      wall.curveOffset ||
      (start[0] !== end[0] && start[1] !== end[1])
    )
      return getRoomInteriors(walls)
    order.set(wall, i)
  }
  const parts = splitBands([...walls], 0).flatMap(
    /** 同一列内再沿 Z 切开独立墙组 */ (column) => splitBands(column, 1),
  )
  if (parts.length < 2) return getRoomInteriors(walls)
  const result: Interiors = []
  for (const part of parts) {
    /** 独立单墙既不能围合也不能侵入另一组，两墙仍要排查近接和未切交点 */
    if (part.length === 1) continue
    part.sort(/** 恢复完整追面时的环首与端点处理顺序 */ (a, b) => order.get(a)! - order.get(b)!)
    let cached = groups
    for (const wall of part) {
      let child = cached.next.get(wall)
      if (!child) {
        child = { next: new WeakMap() }
        cached.next.set(wall, child)
      }
      cached = child
    }
    if (!cached.interiors) {
      if (needsFullNetwork(part)) return getRoomInteriors(walls)
      cached.interiors = getRoomInteriors(part)
    }
    for (const interior of cached.interiors) result.push(interior)
  }
  return result
}
