/** 显式拆墙的领域变更，合室须指定保留者，复闭须持有对应的失围操作映射 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, SceneSnapshot } from '@gl/core'
import { type WallNode, WallNodeSchema } from '../wall/schema.js'
import { wallJunctionTolerance } from '../wall/wall-junctions.js'
import { referencesSegment } from '../wall/wall-shared-move.js'
import { roomWallLength } from './room-boundary.js'
import { roomSides } from './room-creation.js'
import { containsPoint, getRoomInteriors } from './room-interior.js'
import { inheritEdges, referenceArea } from './room-partition.js'
import { indexRoomWalls } from './room-wall-edit.js'
import { bindRoomWalls } from './room-wall-ranges.js'
import { type RoomNode, RoomNodeSchema } from './schema.js'
import { getRoomMeasurements, validateEnclosures } from './validate-room-document.js'

/** reason 定位当前无法安全确认的操作，失败时不提供部分提交 */
function invalid(reason: string) {
  return { status: 'invalid' as const, reason }
}

/** snapshot 是已校验的正式快照，roomId 指定要保留身份的闭合房间 */
function enclosure(snapshot: SceneSnapshot, roomId: string) {
  const node = snapshot.nodes[roomId]
  if (node?.type !== RoomNodeSchema.shape.type.value || node.enclosureStatus !== 'enclosed') return
  const floor = Object.values(snapshot.nodes).filter(
    /** 仅使用原楼层的正式围护 */ (item) => item.parentId === node.parentId,
  )
  return { ...indexRoomWalls(floor)!, room: node as RoomNode, floor }
}

/** snapshot 中待删节点由 ids 明确指定。已知围护由完整房间校验复核，未知扩展和挂载不猜测迁移方式 */
function removalIssue(snapshot: SceneSnapshot, ids: Set<string>) {
  for (const node of Object.values(snapshot.nodes)) {
    const room = node.type === RoomNodeSchema.shape.type.value
    if (ids.has(node.id)) {
      const fields = room ? RoomNodeSchema.shape : WallNodeSchema.shape
      if (
        Object.keys(node).some(
          /** 独立属性不能随合室静默丢弃 */ (key) => !Object.hasOwn(fields, key),
        )
      )
        return `节点「${node.id}」有独立属性，不能退役`
      continue
    }
    for (const [key, value] of Object.entries(node)) {
      if (room && Object.hasOwn(RoomNodeSchema.shape, key)) continue
      for (const id of ids)
        if (key === id || referencesSegment(value, id)) return `节点「${node.id}」仍引用「${id}」`
    }
  }
}

/** rooms 与 walls 组成变更后的同层候选，interiors 可复用合室时已追出的全部面 */
function enclosureIssue(
  rooms: RoomNode[],
  walls: Map<string, WallNode>,
  interiors?: ReturnType<typeof getRoomInteriors>,
) {
  let reason: string | undefined
  validateEnclosures(
    rooms,
    walls,
    {
      /** issue 与加载和提交入口共用 */ addIssue(issue) {
        reason ??= typeof issue === 'string' ? issue : (issue.message ?? '房间边界无效')
      },
    },
    interiors,
  )
  return reason
}

/** adjacent 是实际认领 wall 的房间，sides 为本次允许拆除的面数。已验证墙侧互斥，累加区间即可检查覆盖 */
function fullyClaimed(wall: WallNode, adjacent: Set<RoomNode>, sides: 1 | 2) {
  let length = 0
  for (const neighbor of adjacent)
    for (const edge of neighbor.edges)
      for (const span of edge.spans)
        if (span.wallId === wall.id) length += Math.abs(span.to - span.from)
  return Math.abs(length - sides * roomWallLength(wall)) <= wallJunctionTolerance
}

/** snapshot 锁定合室来源，keepId 由操作方指定，wallIds 只含被完整移除的共墙 */
export function prepareRoomMerge(
  snapshot: SceneSnapshot,
  keepId: string,
  wallIds: readonly string[],
) {
  const source = enclosure(snapshot, keepId)
  const removed = new Set(wallIds)
  if (!source || !removed.size || removed.size !== wallIds.length)
    return invalid('请选择保留房间和待移除的共墙')
  const { walls, owners, rooms, room, floor } = source
  const merging = new Set<RoomNode>()
  for (const id of removed) {
    const adjacent = owners.get(id)
    const wall = walls.get(id)
    if (!wall || !adjacent || adjacent.size < 2) return invalid('合室只能移除共墙')
    if (!fullyClaimed(wall, adjacent, 2))
      return invalid('共墙包含未参与合室的区间，请先切割')
    for (const neighbor of adjacent) merging.add(neighbor)
    walls.delete(id)
  }
  if (!merging.has(room)) return invalid('保留房间不在本次合室范围内')
  const retired = []
  const conflicts = []
  const measurements = getRoomMeasurements(floor)
  const origins: FloorPlanPoint[] = []
  let area = 0
  for (const other of merging) {
    const measured = measurements.get(other.id)!
    area += referenceArea(measured)
    origins.push(measured.anchor)
    if (other === room) continue
    retired.push({ id: other.id, number: other.number, name: other.name })
    removed.add(other.id)
    if (other.floor.finish !== room.floor.finish || other.ceiling.finish !== room.ceiling.finish)
      conflicts.push({ id: other.id, floor: other.floor.finish, ceiling: other.ceiling.finish })
  }
  if (conflicts.length)
    return { ...invalid('房间饰面冲突，请先统一地板和天花饰面'), retired, conflicts }
  const issue = removalIssue(snapshot, removed)
  if (issue) return invalid(issue)
  const interiors = getRoomInteriors([...walls.values()])
  const matches = interiors.filter(
    /** 旧室的实际内部点须全部落在同一新面，且旧有向围护仍能追溯 */
    (face) =>
      face.status === 'ready' &&
      Math.abs(referenceArea(face) - area) <= wallJunctionTolerance * Math.max(1, area) &&
      origins.every(
        /** 旧内点不得落入新孔洞 */ (point) =>
          containsPoint(face.footprint.outer, point) &&
          !face.footprint.holes?.some(/** 直接内孔 */ (hole) => containsPoint(hole, point)),
      ) &&
      face.boundary.spans.every(
        /** 不允许吞并无关的旧环 */ (span) =>
          [...(owners.get(span.wallId) ?? [])].some(
            /** 围护须来自参与合室的房间 */ (owner) => merging.has(owner),
          ),
      ),
  )
  const interior = matches[0]
  if (matches.length !== 1 || interior?.status !== 'ready')
    return invalid('移除共墙后无法唯一确定合室边界')
  const sides = roomSides(interior.boundary, walls)
  if (!sides) return invalid('合室后的逻辑边不完整')
  const newEdges = new Set<RoomNode['edges'][number]>()
  const merged = { ...room, edges: inheritEdges(room, { interior, sides }, newEdges) }
  const remaining = rooms.filter(/** 保留其他独立房间 */ (other) => !merging.has(other))
  const reason = enclosureIssue([...remaining, merged], walls, interiors)
  if (reason) return invalid(reason)
  const bind = bindRoomWalls(new Map([[keepId, merged]]), [], [], newEdges)
  return {
    status: 'ready' as const,
    retired,
    conflicts,
    /** current 必须仍是预览来源，确认时才给新增逻辑边分配 ID */
    resolve(current: SceneSnapshot) {
      if (current !== snapshot) return
      return { replacements: bind([]).roomReplacements, deletionIds: [...removed] }
    },
  }
}

/** snapshot 为拆开前快照，roomId 是明确允许失围的房间，wallId 是要拆开的独占围护 */
export function prepareRoomOpening(snapshot: SceneSnapshot, roomId: string, wallId: string) {
  const source = enclosure(snapshot, roomId)
  const owners = source?.owners.get(wallId)
  if (!source || owners?.size !== 1 || !owners.has(source.room))
    return invalid('失围须指定房间的独占围护')
  const issue = removalIssue(snapshot, new Set([wallId]))
  if (issue) return invalid(issue)
  const { room, walls, rooms } = source
  const wall = walls.get(wallId)!
  if (!fullyClaimed(wall, owners, 1)) return invalid('围护只占用部分墙段，请先切割')
  walls.delete(wallId)
  const others = rooms.filter(/** 失围记录不参与有效环认领 */ (item) => item !== room)
  const reason = enclosureIssue(others, walls)
  if (reason) return invalid(reason)
  const opened: RoomNode = { ...room, enclosureStatus: 'open', edges: [] }
  return {
    status: 'ready' as const,
    /** current 与原快照一致才交付本次拆墙变更及其专属复闭映射 */
    resolve(current: SceneSnapshot) {
      if (current !== snapshot) return
      return { replacements: [opened], deletionIds: [wallId], reclose }
    },
  }

  /** current 必须沿用同一会话的剩余墙，replacement 只替换本次缺口，外部同名同号文件不继承操作映射 */
  function reclose(current: SceneSnapshot, replacement: WallNode) {
    const open = current.nodes[roomId]
    if (
      open?.type !== room.type ||
      open.enclosureStatus !== 'open' ||
      open.parentId !== room.parentId ||
      open.number !== room.number ||
      Object.hasOwn(current.nodes, wallId) ||
      Object.hasOwn(current.nodes, replacement.id)
    )
      return invalid('原失围记录已变化或墙身份被占用')
    for (const edge of room.edges)
      for (const span of edge.spans)
        if (span.wallId !== wallId && current.nodes[span.wallId] !== snapshot.nodes[span.wallId])
          return invalid('原围护已变化，无法追溯本次失围')
    if (!WallNodeSchema.safeParse(replacement).success) return invalid('替代墙字段无效')
    const reverse = replacement.start[0] === wall.end[0] && replacement.start[1] === wall.end[1]
    const start = reverse ? wall.end : wall.start
    const end = reverse ? wall.start : wall.end
    if (
      replacement.parentId !== room.parentId ||
      replacement.start[0] !== start[0] ||
      replacement.start[1] !== start[1] ||
      replacement.end[0] !== end[0] ||
      replacement.end[1] !== end[1] ||
      (replacement.curveOffset ?? 0) !== (reverse ? -1 : 1) * (wall.curveOffset ?? 0)
    )
      return invalid('替代墙无法唯一对应原缺口')
    const length = roomWallLength(wall)
    const restored: RoomNode = {
      ...(open as RoomNode),
      enclosureStatus: 'enclosed',
      edges: room.edges.map(
        /** 原逻辑边身份只属于本次失围映射 */ (edge) => ({
          ...edge,
          spans: edge.spans.map(
            /** 仅换算被拆开墙段的有向区间 */ (span) =>
              span.wallId !== wallId
                ? span
                : {
                    wallId: replacement.id,
                    from: reverse ? length - span.from : span.from,
                    to: reverse ? length - span.to : span.to,
                  },
          ),
        }),
      ),
    }
    const floor = Object.values(current.nodes).filter(
      /** 包括失围期间新增的其他房间 */ (node) => node.parentId === room.parentId,
    )
    const index = indexRoomWalls(floor, true)!
    index.walls.set(replacement.id, replacement)
    const reason = enclosureIssue([...index.rooms, restored], index.walls)
    if (reason) return invalid(reason)
    return {
      status: 'ready' as const,
      /** latest 必须与缺口复核使用的快照相同 */
      resolve(latest: SceneSnapshot) {
        if (latest !== current) return
        return { additions: [replacement], replacements: [restored] }
      },
    }
  }
}
