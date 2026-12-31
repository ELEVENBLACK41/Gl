/** 从墙网有界面提取有向区间，区分房间边界和伸入房内的支墙 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, getSimpleRingWinding } from '@gl/core'
import { getWallGeometry } from '../wall/geometry.js'
import { isWallCurveContinuation } from '../wall/joins.js'
import type { WallNode } from '../wall/schema.js'
import { getWallCurveFootprint, getWallCurveFrame, getWallCurveGeometry } from '../wall/wall-curve.js'
import {
  getWallIndependence,
  indexWallChain,
  wallJunctionTolerance,
} from '../wall/wall-junctions.js'
import { buildWallNetwork } from '../wall/wall-network.js'

interface RoomSpan {
  readonly wallId: string
  readonly from: number
  readonly to: number
}

export interface RoomBoundary {
  readonly levelId: string
  /** 中心线参考面积，未扣除墙厚 */
  readonly referenceArea: number
  /** 沿环行进，from 和 to 均从对应正式墙的起点量取，单位为米 */
  readonly spans: readonly RoomSpan[]
  /** 仅分支墙网需要，含原路折返的支墙和临时分段序号，不作为持久身份 */
  readonly walk?: readonly { span: RoomSpan; partIndex: number; spur: boolean }[]
}

/** wall 的引用区间按有向中心线量米，弧墙无法求解时禁止回退到弦长 */
export function roomWallLength(wall: WallNode) {
  return wall.curveOffset
    ? getWallCurveGeometry(wall, wall.curveOffset)!.length
    : getWallGeometry(wall)!.length
}

/** a、b 是环上相邻有向区间，walls 提供原墙。分段沿用接角与合并的同圆判定 */
export function continuesRoomArc(a: RoomSpan, b: RoomSpan, walls: ReadonlyMap<string, WallNode>) {
  if (a.wallId === b.wallId) return a.to === b.from && (a.to - a.from) * (b.to - b.from) > 0
  return isWallCurveContinuation(
    walls.get(a.wallId)!, a.from < a.to ? 'end' : 'start',
    walls.get(b.wallId)!, b.from < b.to ? 'start' : 'end',
  )
}

/** 将 wall 上 span 的内部采样点按行进方向写入 points，端点由调用方提供，分辨率沿用正式弧带 */
export function appendRoomArc(points: FloorPlanPoint[], wall: WallNode, span: RoomSpan) {
  const plan = getWallCurveFootprint(wall)
  if (!plan) return false
  const count = plan.outer.length / 2 - 1
  const from = span.from / plan.curve.length
  const to = span.to / plan.curve.length
  for (let i = 1; i < count; i++)
    points.push(getWallCurveFrame(plan.curve, from + (to - from) * (i / count))!.point)
  return true
}

/** 把接点 point 投到正式墙 wall 的有向轴上，弧身接点已拆为正式子弧，只能使用两个原端点 */
function station(wall: WallNode, point: FloorPlanPoint) {
  const { start, end } = wall
  if (point[0] === start[0] && point[1] === start[1]) return 0
  if (wall.curveOffset)
    return point[0] === end[0] && point[1] === end[1] ? roomWallLength(wall) : Number.NaN
  const { length, normal } = getWallGeometry(wall)!
  if (point[0] === end[0] && point[1] === end[1]) return length
  return (point[0] - start[0]) * normal[1] - (point[1] - start[1]) * normal[0]
}

/** index 按范围筛出邻墙。只放行墙网识别的连接 known，仍拦截 wall 上未切出的短臂、异高相交和共线重叠 */
function hasOutsideConnection(
  wall: WallNode,
  known: ReadonlySet<string>,
  index: ReturnType<typeof indexWallChain>,
) {
  const { normal, length } = getWallGeometry(wall)!
  const nearby = index.candidates(wall).filter(
    /** other 与本墙共端且同向时，接点本身不能证明两墙仅贴合 */
    (other) => {
      if (other.parentId !== wall.parentId || other.id === wall.id) return false
      if (!known.has(other.id)) return true
      const peer = index.byId.get(other.id)!
      if (wall.curveOffset || peer.curveOffset) return false
      for (const p of [peer.start, peer.end]) {
        const distance = (p[0] - wall.start[0]) * normal[0] + (p[1] - wall.start[1]) * normal[1]
        if (Math.abs(distance) > wallJunctionTolerance) return false
      }
      const a = station(wall, peer.start)
      const b = station(wall, peer.end)
      return Math.min(length, Math.max(a, b)) - Math.max(0, Math.min(a, b)) > wallJunctionTolerance
    },
  )
  return (
    nearby.length > 0 && getWallIndependence(wall, new Map([[wall.parentId, nearby]])).connected
  )
}

/** walls 为正式墙。返回有界面，exteriors 按原墙索引整组反向环，供外层房间按需量测孔壁 */
export function getRoomBoundaries(walls: readonly WallNode[], exteriors?: Map<string, RoomBoundary>): RoomBoundary[] {
  let index: ReturnType<typeof indexWallChain> | undefined
  const boundaries: RoomBoundary[] = []
  const inspect = buildWallNetwork(
    walls,
    /** ring 和 referenceArea 来自墙网，isolated 跳过额外路径，isSpur 识别同面的往返臂 */
    (ring, referenceArea, isolated, isSpur) => {
      if (!Number.isFinite(referenceArea) || (referenceArea < 0 && !exteriors)) return
      index ??= indexWallChain(walls, new Map())
      const points: FloorPlanPoint[] = []
      const spans: RoomSpan[] = []
      const walk = []
      for (const [i, arm] of ring.entries()) {
        const { wallId, toward, partIndex } = arm
        const wall = index.byId.get(wallId)!
        const from = station(wall, ring.at(i - 1)!.toward)
        const to = station(wall, toward)
        if (!(Math.abs(to - from) > wallJunctionTolerance)) return
        const span = { wallId, from, to }
        const spur = !isolated && isSpur(arm)
        if (!isolated) walk.push({ span, partIndex, spur })
        if (spur) continue
        if (referenceArea > 0) {
          if (arm.curved && !appendRoomArc(points, wall, span)) return
          points.push(toward)
        }
        spans.push(span)
      }
      if (!spans.length || (referenceArea > 0 && getSimpleRingWinding(points) !== 1)) return
      const levelId = index.byId.get(ring[0]!.wallId)!.parentId
      boundaries.push({ levelId, referenceArea, spans, ...(!isolated && { walk }) })
    },
  )

  /* 每面墙只查询一次 S3 接点。未能切出的交叉只影响实际接触的区间，不能锁住整条长墙 */
  const unsafe = new Map<string, Set<number>>()
  return boundaries.filter(
    /** boundary 的围护与支墙均须来自同一套接点 */ (boundary) => {
      for (const edge of boundary.walk ?? boundary.spans) {
        const { wallId } = 'span' in edge ? edge.span : edge
        let blocked = unsafe.get(wallId)
        if (!blocked) {
          const { parts, affectedIds } = inspect(wallId)!
          const wall = index!.byId.get(wallId)!
          const known = new Set(affectedIds)
          blocked = new Set<number>()
          for (const [i, part] of parts.entries()) {
            const segment: WallNode =
              parts.length === 1
                ? wall
                : {
                    ...wall,
                    start: [...part.start.point],
                    end: [...part.end.point],
                  }
            if (hasOutsideConnection(segment, known, index!)) blocked.add(i)
          }
          unsafe.set(wallId, blocked)
        }
        if (blocked.has('partIndex' in edge ? edge.partIndex : 0)) return false
      }
      if (boundary.referenceArea < 0) {
        for (const { span } of boundary.walk!) exteriors!.set(span.wallId, boundary)
        return false
      }
      return true
    },
  )
}
