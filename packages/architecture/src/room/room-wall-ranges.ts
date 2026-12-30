/** 将直墙分合的有向区间映射到原房间逻辑边，复核候选墙网，确认时只替换临时身份 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon } from '@gl/core'
import { getWallGeometry } from '../wall/geometry.js'
import type { WallNode } from '../wall/schema.js'
import { wallJunctionTolerance } from '../wall/wall-junctions.js'
import { getRoomInteriors } from './room-interior.js'
import { planRoomPartitions } from './room-partition.js'
import type { indexRoomWalls } from './room-wall-edit.js'
import type { RoomNode } from './schema.js'
import { continuous, validateEnclosures } from './validate-room-document.js'

type Span = RoomNode['edges'][number]['spans'][number]
type WallRange = Span & { sourceId: string }
type Mapping = { start: number; end: number; target: Span }
type RoomIndex = NonNullable<ReturnType<typeof indexRoomWalls>>

/** span 按环序行进，parts 按原墙起距递增。仅映射正长度交集，端点沿用目标墙实际长度 */
export function mapRoomSpan(span: Span, parts: readonly Mapping[]): Span[] | undefined {
  const reverse = span.from > span.to
  const limit = Math.max(span.from, span.to)
  const first = Math.min(span.from, span.to)
  let cursor = first
  const result: Span[] = []
  for (const { start, end, target } of parts) {
    const lo = Math.max(start, first)
    const hi = Math.min(end, limit)
    if (lo >= hi) continue
    if (lo !== cursor) return
    /** distance 从原墙起点量取，反向合并时目标区间递减 */
    function station(distance: number) {
      if (distance === start) return target.from
      if (distance === end) return target.to
      /* 等长直段只换原点和方向，避免反复分合时先除再乘积累舍入误差 */
      if (Math.abs(target.to - target.from) === end - start)
        return target.from + Math.sign(target.to - target.from) * (distance - start)
      return target.from + (target.to - target.from) * ((distance - start) / (end - start))
    }
    const from = station(reverse ? hi : lo)
    const to = station(reverse ? lo : hi)
    if (from === to) return
    result.push({ wallId: target.wallId, from, to })
    cursor = hi
  }
  if (cursor !== limit) return
  return reverse ? result.reverse() : result
}

/** room 为原房间，mappings 仅含本次改动的墙。只在同一逻辑边内合并连续区间 */
function remapRoom(room: RoomNode, mappings: ReadonlyMap<string, Mapping[]>) {
  const edges = []
  let changed = false
  for (const edge of room.edges) {
    const spans: Span[] = []
    for (const span of edge.spans) {
      const parts = mappings.get(span.wallId)
      if (!parts) {
        spans.push(span)
        continue
      }
      const mapped = mapRoomSpan(span, parts)
      if (!mapped) return
      const first = mapped[0]!
      changed ||= mapped.length !== 1 || first.wallId !== span.wallId ||
        first.from !== span.from || first.to !== span.to
      for (const part of mapped) {
        const last = spans.at(-1)
        if (last && continuous(last, part)) spans[spans.length - 1] = { ...last, to: part.to }
        else spans.push(part)
      }
    }
    edges.push({ ...edge, spans })
  }
  return changed ? { ...room, edges } : room
}

/**
 * index 由原楼层快照建立。切割的 ranges 标注子墙在原轴上的范围，合并则标注原墙在新轴上的范围
 * additions、replacements、deletionIds 一起构成完整候选，footprints 供独立房间复用原墙带范围，drawing 区分真正新画的墙
 */
export function planRoomWallRanges(
  index: RoomIndex,
  {
    additions,
    replacements,
    ranges,
    deletionIds,
  }: {
    additions: readonly WallNode[]
    replacements: readonly WallNode[]
    ranges: readonly WallRange[]
    deletionIds?: readonly string[]
  },
  footprints?: ReadonlyMap<string, FloorPlanPolygon>,
  drawing?: { inserted: ReadonlySet<string>; height: number },
):
  | { rooms: Map<string, RoomNode>; created: RoomNode[]; newEdges?: Set<RoomNode['edges'][number]> }
  | { rooms?: never; reason: string } {
  const affected = new Set<RoomNode>()
  const changedIds = replacements.map(/** wall 包含继承原 ID 的首段 */ (wall) => wall.id)
  const sources = [...changedIds, ...(deletionIds ?? [])]
  for (const id of sources) {
    for (const room of index.owners.get(id) ?? []) affected.add(room)
  }
  /* 共墙两侧使用同一个局部墙网，只有其他墙带进入候选范围才回退到整层 */
  let candidates = index.rooms
  let walls: Map<string, WallNode> | undefined
  if (affected.size && footprints) {
    const local = new Map<string, WallNode>()
    for (const room of affected) {
      for (const edge of room.edges) {
        for (const { wallId } of edge.spans) local.set(wallId, index.walls.get(wallId)!)
      }
    }
    if (!index.hasOtherWalls([...local.values(), ...additions, ...replacements], local, footprints)) {
      candidates = [...affected]
      walls = local
    }
  }
  const original = walls ?? index.walls
  walls = new Map(original)
  for (const wall of replacements) walls.set(wall.id, wall)
  for (const wall of additions) walls.set(wall.id, wall)
  for (const id of deletionIds ?? []) walls.delete(id)
  const mappings = new Map<string, Mapping[]>()
  const invalid = { reason: '无法完整映射房间边界，请检查墙段范围' } as const
  for (const { sourceId, wallId, from, to } of ranges) {
    if (!index.owners.has(sourceId)) continue
    const original = index.walls.get(sourceId)!
    const target = walls.get(wallId)!
    const sourceLength = getWallGeometry(original)!.length
    const length = getWallGeometry(target)?.length
    if (!length || target.curveOffset) return invalid
    const parts = mappings.get(sourceId) ?? []
    if (deletionIds) {
      parts.push({ start: 0, end: sourceLength, target: { wallId, from, to } })
    } else {
      if (
        from !== (parts.at(-1)?.end ?? 0) ||
        to <= from ||
        Math.abs(to - from - length) > wallJunctionTolerance
      )
        return invalid
      parts.push({ start: from, end: to, target: { wallId, from: 0, to: length } })
    }
    mappings.set(sourceId, parts)
  }
  for (const id of sources) {
    if (!index.owners.has(id)) continue
    if (mappings.get(id)?.at(-1)?.end !== getWallGeometry(index.walls.get(id)!)!.length)
      return invalid
  }
  const rooms = new Map<string, RoomNode>()
  for (const room of affected) {
    const mapped = remapRoom(room, mappings)
    if (!mapped) return invalid
    if (mapped !== room) rooms.set(room.id, mapped)
  }
  const current = candidates.map(
    /** 切开的原墙先完整迁移，再比较新旧围合 */ (room) => rooms.get(room.id) ?? room,
  )
  let interiors: ReturnType<typeof getRoomInteriors> | undefined
  let created: RoomNode[] = []
  let newEdges: Set<RoomNode['edges'][number]> | undefined
  if (drawing) {
    interiors = getRoomInteriors([...walls.values()])
    const divided = planRoomPartitions(
      interiors,
      walls,
      drawing.inserted,
      original,
      current,
      candidates,
      index.numbers,
      drawing.height,
    )
    if (!divided.additions) return { reason: divided.reason }
    for (const [id, room] of divided.replacements) rooms.set(id, room)
    created = divided.additions
    newEdges = divided.newEdges
  }
  let reason: string | undefined
  const updated = candidates.map(
    /** 其余房间也可能被新墙贯穿 */ (room) => rooms.get(room.id) ?? room,
  )
  validateEnclosures(
    [...updated, ...created],
    walls,
    {
      /** issue 来自正式存档和提交共用的边界校验 */
      addIssue(issue) {
        reason ??= typeof issue === 'string' ? issue : (issue.message ?? '房间边界无效')
      },
    },
    interiors,
  )
  if (reason) return { reason }
  return { rooms, created, newEdges }
}

/** rooms 是旧房替换，created 是新子室，newEdges 指向新增隔边，drafts 与正式新增墙按构造顺序对应 */
export function bindRoomWalls(
  rooms: ReadonlyMap<string, RoomNode>,
  drafts: readonly WallNode[],
  created: RoomNode[] = [],
  newEdges?: ReadonlySet<RoomNode['edges'][number]>,
) {
  const positions = new Map(drafts.map(/** 仅后续子段需要换 ID */ (wall, i) => [wall.id, i]))
  /** additions 是本次确认生成的正式新增墙，临时 ID 不能写入历史 */
  return function resolveRooms(additions: readonly WallNode[]) {
    /** room 保留原编号、饰面和扩展字段，只在确认时分配缺少的正式身份 */
    function resolve(room: RoomNode): RoomNode {
      return {
        ...room,
        id: room.id || `room_${globalThis.crypto.randomUUID()}`,
        edges: room.edges.map(
          /** edge 仍按原环序排列 */ (edge) => ({
            edgeId:
              room.id && !newEdges?.has(edge)
                ? edge.edgeId
                : `edge_${globalThis.crypto.randomUUID()}`,
            spans: edge.spans.map(
              /** span 只替换正式引用 */ (span) => {
                const position = positions.get(span.wallId)
                return position === undefined ? span : { ...span, wallId: additions[position]!.id }
              },
            ),
          }),
        ),
      }
    }
    return {
      roomReplacements: Array.from(rooms.values(), resolve),
      roomAdditions: created.map(resolve),
    }
  }
}
