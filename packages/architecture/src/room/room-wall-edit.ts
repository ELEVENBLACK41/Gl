/** 协调已认领房间与墙体编辑，按原墙身份迁移站距，预览和确认共用同一候选 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  createSegmentRangeQuery,
  type FloorPlanPoint,
  type FloorPlanPolygon,
  getAxisAlignedBounds,
} from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { wallDefinition } from '../wall/definition.js'
import type { WallSegment } from '../wall/geometry.js'
import { getWallCurveFootprint } from '../wall/wall-curve.js'
import { type WallNode, WallNodeSchema } from '../wall/schema.js'
import {
  wallJunctionTolerance,
  wallOutlinesTouch,
  wallRangesOverlap,
} from '../wall/wall-junctions.js'
import { pointAt } from './room-creation.js'
import { appendRoomArc, type RoomBoundary, roomWallLength } from './room-boundary.js'
import { containsPoint, getRoomInteriors } from './room-interior.js'
import { type RoomNode, RoomNodeSchema } from './schema.js'
import { getRoomMeasurements, normalizedRing, type RoomMeasurement, sameRing, validateEdges } from './validate-room-document.js'

type Floor = readonly Readonly<BaseNode>[]
type Span = RoomNode['edges'][number]['spans'][number]
const indexes = new WeakMap<Floor, ReturnType<typeof indexRoomWalls>>()

/** walls 为本层正式墙，footprints 复用快照接角。索引同时覆盖墙轴和真实墙带，避免漏查孤墙与弧带 */
function indexRanges(walls: Iterable<WallNode>, footprints: ReadonlyMap<string, FloorPlanPolygon>) {
  const ranges = []
  for (const wall of walls) {
    const { id, start, end } = wall
    const volume = wallDefinition.getFloorPlacementVolume(wall, footprints.get(id))
    if (!volume) {
      ranges.push({ id, start, end })
      continue
    }
    const { x, z } = getAxisAlignedBounds(volume)
    ranges.push({
      id,
      start: [Math.min(start[0], end[0], x[0]), Math.min(start[1], end[1], z[0])] as const,
      end: [Math.max(start[0], end[0], x[1]), Math.max(start[1], end[1], z[1])] as const,
    })
  }
  return createSegmentRangeQuery(ranges)
}

/** span 属于原墙 source，移动端跟随新墙 target，段内标记相对固定端保持原距离 */
function resizeSpan(span: Span, source: WallNode, target: WallNode) {
  const before = roomWallLength(source)
  const after = roomWallLength(target)
  if (before === after) return span
  const fixedEnd = source.end[0] === target.end[0] && source.end[1] === target.end[1]
  /** distance 从原墙起点计量，反向引用保留原序 */
  function station(distance: number) {
    if (distance === 0) return 0
    if (distance === before) return after
    if (source.curveOffset || target.curveOffset) return after * (distance / before)
    return fixedEnd ? after - (before - distance) : distance
  }
  const from = station(span.from)
  const to = station(span.to)
  if (
    Math.min(from, to) < 0 ||
    Math.max(from, to) > after ||
    Math.sign(to - from) !== Math.sign(span.to - span.from)
  )
    return
  return { ...span, from, to }
}

/** floor 只含同层节点，失围记录只占号。drawing 允许旧档无房间时用隔墙认领新子区 */
export function indexRoomWalls(floor: Floor, drawing = false) {
  const rooms = floor.filter(
    /** node 已通过文档校验 */ (node): node is RoomNode =>
      node.type === RoomNodeSchema.shape.type.value &&
      (node as RoomNode).enclosureStatus === 'enclosed',
  )
  if (!rooms.length && !drawing) return null
  const numbers = new Set<number>()
  const walls = new Map<string, WallNode>()
  for (const node of floor) {
    if (node.type === WallNodeSchema.shape.type.value) walls.set(node.id, node as WallNode)
    if (node.type === RoomNodeSchema.shape.type.value) numbers.add((node as RoomNode).number)
  }
  const owners = new Map<string, Set<RoomNode>>()
  const outlines = new Map<RoomNode, FloorPlanPoint[]>()
  for (const room of rooms) {
    const outline: FloorPlanPoint[] = []
    for (const edge of room.edges) {
      for (const span of edge.spans) {
        const group = owners.get(span.wallId) ?? new Set<RoomNode>()
        group.add(room)
        owners.set(span.wallId, group)
        const wall = walls.get(span.wallId)!
        outline.push(pointAt(wall, span.from))
        if (wall.curveOffset) appendRoomArc(outline, wall, span)
      }
    }
    outlines.set(room, outline)
  }

  /** segment 是待接入的新墙或自由墙，接触已有围护或完全落入室内时不能沿用自由绘墙规则 */
  function intrusion(segment: WallSegment) {
    for (const [room, outline] of outlines) {
      if (
        containsPoint(outline, segment.start) ||
        wallOutlinesTouch(outline, [segment.start, segment.end])
      )
        return `暂不支持接入房间 ${room.number} 或在室内分隔`
    }
  }

  let nearby: ReturnType<typeof indexRanges> | undefined
  /** 在 candidates 的新旧范围内检查 known 之外的墙带，footprints 来自原快照 */
  function hasOtherWalls(
    candidates: Iterable<WallNode>,
    known: ReadonlyMap<string, WallNode>,
    footprints: ReadonlyMap<string, FloorPlanPolygon>,
  ) {
    if (walls.size === known.size) return false
    nearby ??= indexRanges(walls.values(), footprints)
    const points: FloorPlanPoint[] = []
    for (const wall of candidates) {
      points.push(wall.start, wall.end)
      if (wall.curveOffset) {
        const plan = getWallCurveFootprint(wall)
        if (!plan) return true
        const { x, z } = getAxisAlignedBounds({ footprint: plan, minY: 0, maxY: 1 })
        points.push([x[0], z[0]], [x[1], z[1]])
      }
    }
    const { x, z } = getAxisAlignedBounds({ footprint: { outer: points }, minY: 0, maxY: 1 })
    const range = { start: [x[0], z[0]], end: [x[1], z[1]] } as const
    return nearby(range, wallJunctionTolerance).some(
      /** other 按另一轴进一步排除无关墙带 */ (other) =>
        !known.has(other.id) && wallRangesOverlap(range, other),
    )
  }

  let holeParents: Map<string, RoomNode> | undefined

  /** replacements 已通过接角与碰撞复核，footprints 为原快照墙带。新增 additions 或收掉 deletionIds 需另行迁移引用 */
  function update(
    replacements: readonly WallNode[],
    footprints: ReadonlyMap<string, FloorPlanPolygon>,
    additions: readonly WallNode[] = [],
    deletionIds: readonly string[] = [],
  ) {
    /* 只在第一次预览时查正式净区。外间仅依赖孔壁，不占用内室的逻辑边和共墙编辑身份 */
    if (!holeParents) {
      holeParents = new Map()
      const measurements = getRoomMeasurements(floor)
      for (const room of rooms) {
        for (const hole of measurements.get(room.id)?.holeBoundaries ?? []) {
          for (const edge of hole.walk ?? hole.spans)
            holeParents.set('span' in edge ? edge.span.wallId : edge.wallId, room)
        }
      }
    }
    const affected = new Set<RoomNode>()
    for (const wall of replacements) {
      for (const room of owners.get(wall.id) ?? []) affected.add(room)
      const parent = holeParents.get(wall.id)
      if (parent) affected.add(parent)
    }
    if (!affected.size) return
    const reason = '编辑墙体须保留原有房间边界'
    if (additions.length || deletionIds.length) return { reason }
    const next = new Map<string, WallNode>()
    for (const wall of replacements) next.set(wall.id, wall)
    const roomReplacements: RoomNode[] = []
    const rings: { id: string; ring: RoomBoundary['spans'] }[] = []
    for (const room of affected) {
      const edges = []
      let changed = false
      for (const edge of room.edges) {
        const spans = []
        for (const span of edge.spans) {
          const source = walls.get(span.wallId)!
          const target = next.get(span.wallId) ?? source
          next.set(span.wallId, target)
          const mapped = source === target ? span : resizeSpan(span, source, target)
          if (!mapped) return { reason: `推墙会越过房间 ${room.number} 的逻辑边端点` }
          changed ||= mapped !== span
          spans.push(mapped)
        }
        edges.push({ ...edge, spans })
      }
      const candidate = changed ? { ...room, edges } : room
      if (changed) roomReplacements.push(candidate)
      let message = reason
      const ring = validateEdges(candidate, next, {
        /** issue 与正式文档校验共用，避免只改一段时把折线误认成同一逻辑边 */
        addIssue(issue) {
          message = typeof issue === 'string' ? issue : (issue.message ?? reason)
        },
      })
      if (!ring) return { reason: message }
      rings.push({ id: room.id, ring })
    }
    /* 共墙两侧只追一次候选墙网，原环和目标轮廓之间出现其他墙体时复核整层 */
    let candidates = [...next.values()]
    if (hasOtherWalls([...candidates, ...replacements.map(/** 补齐移动前的墙轴范围 */ (wall) => walls.get(wall.id)!)], next, footprints))
      candidates = Array.from(
        walls.values(),
        /** wall 仅按本次变更覆盖 */ (wall) => next.get(wall.id) ?? wall,
      )
    const ownersByBoundary = new Map<RoomBoundary, string>()
    const interiors = getRoomInteriors(
      candidates,
      undefined,
      /** boundary 必须仍由同一组有向墙覆盖，不能用最近的面代替 */
      (boundary) => {
        const actual = normalizedRing(boundary.spans)
        const owner = rings.find(/** ring 保留本次候选的有向区间 */ ({ ring }) => sameRing(actual, ring))
        if (!owner) return false
        ownersByBoundary.set(boundary, owner.id)
        return true
      },
    )
    const roomMeasurements = new Map<string, RoomMeasurement>()
    for (const interior of interiors) {
      if (interior.status === 'invalid') return { reason: interior.reason }
      roomMeasurements.set(ownersByBoundary.get(interior.boundary)!, interior)
    }
    if (roomMeasurements.size !== affected.size || interiors.length !== affected.size) return { reason }
    const single = interiors.length === 1 ? interiors[0] : undefined
    return { roomArea: single?.status === 'ready' ? single.area : undefined, roomMeasurements, roomReplacements }
  }
  return { owners, intrusion, update, rooms, walls, hasOtherWalls, numbers }
}

/** floor 来自 getFloorContext 的同层分组，换快照后重建，避免手柄逐帧收集房间 */
export function getRoomWallEdit(floor: Floor) {
  const cached = indexes.get(floor)
  if (cached !== undefined) return cached
  const index = indexRoomWalls(floor)
  indexes.set(floor, index)
  return index
}
