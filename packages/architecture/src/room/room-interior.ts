/** 从直弧围护与支墙的实际内侧墙面派生净轮廓、净面积和室内显示锚点 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  cornerTurn,
  createSegmentRangeQuery,
  type FloorPlanPoint,
  type FloorPlanPolygon,
  type FloorPlanRing,
  getAxisAlignedBounds,
  getSimpleRingWinding,
  overlapsFloorVolumes,
} from '@gl/core'
import { getWallGeometry } from '../wall/geometry.js'
import { buildJoinedWallPlans, type WallFootprint } from '../wall/joins.js'
import { buildWallPlanGeometry } from '../wall/plan.js'
import type { WallNode } from '../wall/schema.js'
import { wallJunctionTolerance, wallOutlinesTouch } from '../wall/wall-junctions.js'
import { measureWallFaces } from '../wall/wall-measurements.js'
import { getRoomBoundaries, type RoomBoundary } from './room-boundary.js'

type RoomInterior =
  | {
      readonly status: 'ready'
      readonly boundary: RoomBoundary
      /** 净轮廓还包括支墙两侧、端盖和异厚台阶，不按点序反查墙身份 */
      readonly footprint: FloorPlanPolygon
      readonly area: number
      readonly anchor: FloorPlanPoint
    }
  | { readonly status: 'invalid'; readonly boundary: RoomBoundary; readonly reason: string }

/** wall 为正式墙，plan 为同批接角结果。按原墙分段 partIndex 取纵边，forward 正向取左面，反向取右面 */
function interiorFace(wall: WallNode, plan: WallFootprint, forward: boolean, partIndex: number) {
  if (wall.curveOffset) {
    /* 墙带先走右面正序再走左面逆序。按房间在左取出整侧，保留实际斜接和中间采样 */
    if (!plan.arcBand || partIndex !== 0 || !plan.joinedWallIds?.size) return
    const half = plan.outer.length / 2
    const points = (forward ? plan.outer.slice(half) : plan.outer.slice(0, half)).reverse()
    return { start: points[0]!, end: points.at(-1)!, middle: points.slice(1, -1) }
  }
  const { normal, halfThickness } = getWallGeometry(wall)!
  /* 接角按 B 面正序、A 面逆序写入，必须先定位分段，再量测，避免贯通侧共线边被提前合并 */
  const edges = plan.sideEdges
  if (!edges || partIndex >= edges.length / 2) return
  const { sideA, sideB } = measureWallFaces(normal, {
    outer: plan.outer,
    sideEdges: [edges[partIndex]!, edges[edges.length - 1 - partIndex]!],
  })
  const sides = forward ? sideA : sideB
  if (sides.length !== 1) return
  const { start, end, length } = sides[0]!
  if (length <= wallJunctionTolerance) return
  /* 短墙接角会限制内缩距离，不能把墙厚已挤尽的空间当作可用净区 */
  for (const point of [start, end]) {
    const offset = (point[0] - wall.start[0]) * normal[0] + (point[1] - wall.start[1]) * normal[1]
    if ((forward ? offset : -offset) < halfThickness - wallJunctionTolerance) return
  }
  return forward ? { start, end } : { start: end, end: start }
}

/** a、b 为已接角的相邻纵面。只允许沿两侧公共端盖补齐半墙厚之差，不能跨越真实缺口 */
function hasThicknessStep(
  a: { wall: WallNode; end: FloorPlanPoint },
  b: { wall: WallNode; start: FloorPlanPoint },
) {
  const dx = b.start[0] - a.end[0]
  const dz = b.start[1] - a.end[1]
  const step = Math.abs(a.wall.thickness - b.wall.thickness) / 2
  if (!step || Math.abs(Math.hypot(dx, dz) - step) > wallJunctionTolerance) return false
  for (const wall of [a.wall, b.wall]) {
    const { normal } = getWallGeometry(wall)!
    if (Math.abs(dx * normal[1] - dz * normal[0]) > wallJunctionTolerance) return false
  }
  return true
}

/** outer 保留全部墙段。只在识别凸角时忽略共线接点，按到相邻两点连线的米制偏差吸收旋转舍入 */
function convexCorners(outer: FloorPlanRing) {
  const corners: FloorPlanPoint[] = []
  for (const [i, point] of outer.entries()) {
    const a = outer.at(i - 1)!
    const b = outer[(i + 1) % outer.length]!
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const cross = (point[0] - a[0]) * dz - (point[1] - a[1]) * dx
    if (Math.abs(cross) <= wallJunctionTolerance * Math.hypot(dx, dz)) continue
    if (cross < 0) return
    corners.push(point)
  }
  return corners.length >= 3 ? corners : undefined
}

/** outer 提供实际净区的全部边，corners 只包含凸环转角。三角形取内心，凹环取室内截线中点 */
function measureInterior(outer: FloorPlanRing, corners: FloorPlanRing | undefined) {
  const [x, z] = (corners ?? outer)[0]!
  let doubleArea = 0
  let dx = 0
  let dz = 0
  /* 以第一个转角为局部原点，避免远离楼层原点时出现大数相减 */
  for (const [i, [bx, bz]] of outer.entries()) {
    const [ax, az] = outer.at(i - 1)!
    const cross = (ax - x) * (bz - z) - (az - z) * (bx - x)
    doubleArea += cross
    dx += (ax - x + (bx - x)) * cross
    dz += (az - z + (bz - z)) * cross
  }
  const area = doubleArea / 2
  if (!(area > 0 && Number.isFinite(area))) return
  if (!corners) {
    const anchor = branchAnchor(outer)
    return anchor && containsPoint(outer, anchor) ? { area, anchor } : undefined
  }
  if (corners.length === 3) {
    const [ax, az] = corners[1]!
    const [bx, bz] = corners[2]!
    const a = Math.hypot(bx - x, bz - z)
    const b = Math.hypot(ax - x, az - z)
    const perimeter = a + b + Math.hypot(ax - bx, az - bz)
    dx = ((ax - x) * a + (bx - x) * b) / perimeter
    dz = ((az - z) * a + (bz - z) * b) / perimeter
  } else {
    dx /= 3 * doubleArea
    dz /= 3 * doubleArea
  }
  const anchor: FloorPlanPoint = [x + dx, z + dz]
  if (
    !outer.every(
      /** 锚点必须严格在每条有向边左侧 */ (p, i) =>
        cornerTurn(p, outer[(i + 1) % outer.length]!, anchor) === 1,
    )
  )
    return
  return { area, anchor }
}

/** 两条轮廓已排除边界接触，沿 point 的正 X 射线数 ring 的跨越次数，识别整面包入的孤墙或净区 */
export function containsPoint(ring: FloorPlanRing, point: FloorPlanPoint) {
  let inside = false
  let a = ring.at(-1)!
  for (const b of ring) {
    const aboveStart = a[1] > point[1]
    const aboveEnd = b[1] > point[1]
    if (aboveStart !== aboveEnd && cornerTurn(a, b, point) === Math.sign(b[1] - a[1]))
      inside = !inside
    a = b
  }
  return inside
}

/** outer 是简单凹环。沿最宽的无顶点高度带取横截线，在最长的室内区间中点放置锚点 */
function branchAnchor(outer: FloorPlanRing): FloorPlanPoint | undefined {
  const heights = outer
    .map(/** 取楼层局部 Z */ (point) => point[1])
    .sort(/** 低到高 */ (a, b) => a - b)
  let gap = 0
  let z = 0
  for (let i = 1; i < heights.length; i++) {
    const delta = heights[i]! - heights[i - 1]!
    if (delta > gap) {
      gap = delta
      z = heights[i - 1]! + delta / 2
    }
  }
  const cuts: number[] = []
  for (const [i, b] of outer.entries()) {
    const a = outer.at(i - 1)!
    if (Math.min(a[1], b[1]) < z && z < Math.max(a[1], b[1]))
      cuts.push(a[0] + (b[0] - a[0]) * ((z - a[1]) / (b[1] - a[1])))
  }
  cuts.sort(/** 按交点的 X 从小到大配对 */ (a, b) => a - b)
  let width = 0
  let anchor: FloorPlanPoint | undefined
  for (let i = 1; i < cuts.length; i += 2) {
    const span = cuts[i]! - cuts[i - 1]!
    if (span > width) {
      width = span
      anchor = [cuts[i - 1]! + span / 2, z]
    }
  }
  return anchor
}

/** footprint 为楼层局部占地，统一用单位高度复用平面碰撞查询，不推断房间净高 */
function planarRange(footprint: FloorPlanPolygon) {
  const bounds = getAxisAlignedBounds({ footprint, minY: 0, maxY: 1 })
  return {
    footprint,
    bounds,
    start: [bounds.x[0], bounds.z[0]] as const,
    end: [bounds.x[1], bounds.z[1]] as const,
  }
}

/** room 为净区，wall 为额外墙带。直边按接点精度复核，弧墙还要检查采样折线与真弧之间的范围 */
function interferesWithRoom(
  room: ReturnType<typeof planarRange>,
  wall: ReturnType<typeof planarRange>,
) {
  const a = room.bounds
  const b = wall.bounds
  if (a.x[1] < b.x[0] || a.x[0] > b.x[1] || a.z[1] < b.z[0] || a.z[0] > b.z[1]) return false
  if (wall.footprint.arcBand && overlapsFloorVolumes(a, b)) return true
  const outer = room.footprint.outer
  const outline = wall.footprint.outer
  return (
    wallOutlinesTouch(outer, outline) ||
    containsPoint(outer, outline[0]!) ||
    containsPoint(outline, outer[0]!)
  )
}

/** walls 来自同一快照，plans 可复用该快照的接角墙带。include 只筛选待量测的环，不裁剪参与净区扣减的墙 */
export function getRoomInteriors(
  walls: readonly WallNode[],
  plans?: ReadonlyMap<string, WallFootprint>,
  include?: (boundary: RoomBoundary) => boolean,
): RoomInterior[] {
  const rings = getRoomBoundaries(walls)
  const boundaries = include ? rings.filter(include) : rings
  if (!boundaries.length) return []
  const joined = plans ?? buildJoinedWallPlans(walls)
  const byId = new Map<string, WallNode>()
  const ranges = []
  const unresolved: WallNode[] = []
  for (const wall of walls) {
    byId.set(wall.id, wall)
    /* 孤立内墙没有接角记录，按其正式平端墙带复核 */
    const footprint = joined.get(wall.id) ?? buildWallPlanGeometry(wall)[0]
    if (footprint) ranges.push({ wall, ...planarRange(footprint) })
    else unresolved.push(wall)
  }
  const query = createSegmentRangeQuery(ranges)
  return boundaries.map(
    /** boundary 按有向区间走内侧，支墙回程经过同一正式墙的另一侧 */ (boundary): RoomInterior => {
      const faces = []
      const ids = new Set<string>()
      for (const edge of boundary.walk ?? boundary.spans) {
        const { wallId, from, to } = 'span' in edge ? edge.span : edge
        const part = 'span' in edge ? edge.partIndex : 0
        const spur = 'span' in edge && edge.spur
        const plan = joined.get(wallId)
        const wall = byId.get(wallId)!
        const face = plan && interiorFace(wall, plan, from < to, part)
        if (!face) return { status: 'invalid', boundary, reason: '墙面未完整收口或净空已耗尽' }
        faces.push({ ...face, wall, part, spur })
        ids.add(wallId)
      }
      const outer: FloorPlanPoint[] = []
      for (const [i, face] of faces.entries()) {
        const { start, wall, part, spur } = face
        const previous = faces.at(i - 1)!
        if (
          Math.hypot(previous.end[0] - start[0], previous.end[1] - start[1]) > wallJunctionTolerance
        ) {
          const tip = spur && previous.wall === wall && previous.part === part
          if (
            !tip &&
            !(
              joined.get(wall.id)?.joinedWallIds?.has(previous.wall.id) &&
              hasThicknessStep(previous, face)
            )
          )
            return { status: 'invalid', boundary, reason: '相邻墙面未连续收口' }
          /* 原路折返和异厚台阶均沿实际端盖闭合，墙带只扣一次 */
          outer.push(previous.end)
        }
        outer.push(start)
        if (face.middle) outer.push(...face.middle)
      }
      if (getSimpleRingWinding(outer) !== 1)
        return { status: 'invalid', boundary, reason: '净轮廓退化、自交或方向错误' }

      const footprint = { outer }
      const room = planarRange(footprint)
      /* 旧直墙半厚下溢时仅用中心线定位。弧带超出采样预算时按弓高覆盖可能范围，不能用空弦放行 */
      for (const wall of unresolved) {
        if (wall.parentId !== boundary.levelId) continue
        if (wall.curveOffset) {
          const reach = Math.abs(wall.curveOffset) + wall.thickness / 2
          const { x, z } = room.bounds
          if (Math.max(wall.start[0], wall.end[0]) + reach < x[0] ||
              Math.min(wall.start[0], wall.end[0]) - reach > x[1] ||
              Math.max(wall.start[1], wall.end[1]) + reach < z[0] ||
              Math.min(wall.start[1], wall.end[1]) - reach > z[1]) continue
          return { status: 'invalid', boundary, reason: '邻近弧墙无法生成有效墙带' }
        }
        if (wallOutlinesTouch(outer, [wall.start, wall.end]) || containsPoint(outer, wall.start))
          return { status: 'invalid', boundary, reason: `净区内墙「${wall.id}」无法生成有效墙带` }
      }
      for (const other of query(room)) {
        if (other.wall.parentId !== boundary.levelId || ids.has(other.wall.id)) continue
        /* 弧外支墙的端盖止于两段内弧的公共背角。只对两侧均已收口的直臂放行零面积接触 */
        const arm = joined.get(other.wall.id)
        if (arm?.curveWallId && !other.wall.curveOffset && arm.joinedWallIds) {
          let arcs = 0
          for (const id of arm.joinedWallIds)
            if (ids.has(id) && joined.get(id)?.arcBand) arcs++
          if (arcs >= 2 && !overlapsFloorVolumes(room.bounds, other.bounds)) continue
        }
        if (interferesWithRoom(room, other))
          return { status: 'invalid', boundary, reason: '净区内还有墙体，暂不支持内孔或多片净区' }
      }
      const measurement = measureInterior(outer, convexCorners(outer))
      return measurement
        ? { status: 'ready', boundary, footprint, ...measurement }
        : { status: 'invalid', boundary, reason: '净区无法容纳有效内部点' }
    },
  )
}
