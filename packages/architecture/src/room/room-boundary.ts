/** 从墙网有界面提取有向区间，区分房间边界和伸入房内的支墙 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, getSimpleRingWinding } from '@gl/core'
import { getWallGeometry } from '../wall/geometry.js'
import type { WallNode } from '../wall/schema.js'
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

/** 把接点 point 投到正式墙 wall 的有向轴上，原始两端直接取零和全长 */
function station(wall: WallNode, point: FloorPlanPoint) {
  const { start, end } = wall
  if (point[0] === start[0] && point[1] === start[1]) return 0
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
      if (peer.curveOffset) return false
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

/** walls 为正式墙。沿有界面读取有向区间，支墙只参与占地，弧墙不得按弦围合 */
export function getRoomBoundaries(walls: readonly WallNode[]): RoomBoundary[] {
  let index: ReturnType<typeof indexWallChain> | undefined
  const boundaries: RoomBoundary[] = []
  const inspect = buildWallNetwork(
    walls,
    /** ring 和 referenceArea 来自墙网，isolated 跳过额外路径，isSpur 识别同面的往返臂 */
    (ring, referenceArea, isolated, isSpur) => {
      if (!Number.isFinite(referenceArea) || ring.some(/** 弧身留待弧长映射 */ (arm) => arm.curved))
        return
      index ??= indexWallChain(walls, new Map())
      const points: FloorPlanPoint[] = []
      const spans: RoomSpan[] = []
      const walk = []
      for (const [i, arm] of ring.entries()) {
        const { wallId, toward, partIndex } = arm
        const wall = index.byId.get(wallId)!
        const from = station(wall, ring.at(i - 1)!.toward)
        const to = station(wall, toward)
        if (Math.abs(to - from) <= wallJunctionTolerance) return
        const span = { wallId, from, to }
        const spur = !isolated && isSpur(arm)
        if (!isolated) walk.push({ span, partIndex, spur })
        if (spur) continue
        points.push(toward)
        spans.push(span)
      }
      if (getSimpleRingWinding(points) !== 1) return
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
      return true
    },
  )
}
