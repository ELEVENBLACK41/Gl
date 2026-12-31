/** 在同一份文档候选上复核房间编号、围护引用、实际围合和净区，不修改节点 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon, NodeRegistry, SceneSnapshot } from '@gl/core'
import { LevelNodeSchema } from '@gl/nodes'
import type { z } from 'zod'
import { getWallGeometry } from '../wall/geometry.js'
import { type WallNode, WallNodeSchema } from '../wall/schema.js'
import { wallJunctionTolerance } from '../wall/wall-junctions.js'
import { getRoomAdjacencies } from './room-adjacency.js'
import { continuesRoomArc, type RoomBoundary, roomWallLength } from './room-boundary.js'
import { getGroupedInteriors } from './room-face-groups.js'
import type { getRoomInteriors } from './room-interior.js'
import { type RoomNode, RoomNodeSchema } from './schema.js'

type Span = RoomBoundary['spans'][number]
type FaceIndex = Map<string, { ring: Span[]; interior: ReturnType<typeof getRoomInteriors>[number] }[]>

/* 只有同层全部正式墙引用均未变化时才能复用。编号、边和认领检查不进缓存 */
const faceCache = new WeakMap<WallNode, { walls: WallNode[]; faces: FaceIndex }>()

/** a、b 是同一有向环上的相邻区间，只有同墙、同向且接续的区间才可在比较时合并 */
export function continuous(a: Span, b: Span) {
  return (
    a.wallId === b.wallId &&
    a.to === b.from &&
    Math.sign(a.to - a.from) === Math.sign(b.to - b.from)
  )
}

/** spans 仅用于几何比较。忽略临时切点和环首位置，保留所有实际转向，绝不改写持久逻辑边 */
export function normalizedRing(spans: readonly Span[]): Span[] {
  const runs: Span[] = []
  for (const span of spans) {
    const last = runs.at(-1)
    if (last && continuous(last, span)) runs[runs.length - 1] = { ...last, to: span.to }
    else runs.push(span)
  }
  if (runs.length > 1 && continuous(runs.at(-1)!, runs[0]!)) {
    runs[0] = { ...runs[0]!, from: runs.pop()!.from }
  }
  let first = 0
  for (const [i, span] of runs.entries()) {
    const head = runs[first]!
    if (span.wallId < head.wallId || (span.wallId === head.wallId && span.from < head.from))
      first = i
  }
  return [...runs.slice(first), ...runs.slice(0, first)]
}

/** a、b 都按原墙坐标排列，容差只吸收投影舍入，不允许反向认领 */
export function sameRing(a: readonly Span[], b: readonly Span[]) {
  return (
    a.length === b.length &&
    a.every(
      /** span 与 b 的第 i 个区间逐端核对 */ (span, i) => {
        const other = b[i]!
        return (
          span.wallId === other.wallId &&
          Math.sign(span.to - span.from) === Math.sign(other.to - other.from) &&
          Math.abs(span.from - other.from) <= wallJunctionTolerance &&
          Math.abs(span.to - other.to) <= wallJunctionTolerance
        )
      },
    )
  )
}

/** room 已通过字段校验，walls 只含本层正式墙。context 按存档中的边和区间下标定位错误 */
export function validateEdges(
  room: RoomNode,
  walls: ReadonlyMap<string, WallNode>,
  context: Pick<z.RefinementCtx, 'addIssue'>,
): Span[] | undefined {
  const ids = new Set<string>()
  const spans: Span[] = []
  for (const [i, edge] of room.edges.entries()) {
    const path = ['nodes', room.id, 'edges', i]
    if (ids.has(edge.edgeId)) {
      context.addIssue({
        code: 'custom',
        path: [...path, 'edgeId'],
        message: '同一房间的逻辑边 ID 重复',
      })
      return
    }
    ids.add(edge.edgeId)
    let direction: readonly [number, number] | undefined
    for (const [j, span] of edge.spans.entries()) {
      const field = [...path, 'spans', j]
      const wall = walls.get(span.wallId)
      if (!wall) {
        context.addIssue({
          code: 'custom',
          path: [...field, 'wallId'],
          message: '房间边界必须引用本层已有的墙',
        })
        return
      }
      if (wall.height !== room.ceiling.height) {
        context.addIssue({
          code: 'custom',
          path: ['nodes', room.id, 'ceiling', 'height'],
          message: `顶棚下表面与围护墙「${wall.id}」的墙顶不齐`,
        })
        return
      }
      const axis = getWallGeometry(wall)
      if (!axis || Math.max(span.from, span.to) > (wall.curveOffset ? roomWallLength(wall) : axis.length)) {
        context.addIssue({
          code: 'custom',
          path: [...field, span.from > span.to ? 'from' : 'to'],
          message: '房间区间超出原墙长度',
        })
        return
      }
      const [nx, nz] = axis.normal
      const sign = span.from < span.to ? 1 : -1
      const previous = edge.spans[j - 1]
      if (previous && direction && (
        wall.curveOffset || walls.get(previous.wallId)!.curveOffset
          ? !continuesRoomArc(previous, span, walls)
          : Math.abs(direction[0] * nz - direction[1] * nx) > 1e-10 ||
            sign * (direction[0] * nx + direction[1] * nz) <= 0
      )) {
        context.addIssue({
          code: 'custom',
          path: field,
          message: '同一条逻辑边只能沿同向直墙或同圆弧连续延伸',
        })
        return
      }
      direction ??= [sign * nx, sign * nz]
      spans.push(span)
    }
  }
  return normalizedRing(spans)
}

/** walls 是同层候选墙，分室时复用已求得的 interiors，正式校验仍按冻结墙身份复用结果 */
function indexFaces(walls: WallNode[], interiors?: ReturnType<typeof getRoomInteriors>) {
  const first = walls[0]
  const cached = first && faceCache.get(first)
  if (
    cached &&
    cached.walls.length === walls.length &&
    walls.every(/** wall 为第 i 面冻结墙 */ (wall, i) => cached.walls[i] === wall)
  )
    return cached.faces

  const faces: FaceIndex = new Map()
  for (const interior of interiors ?? getGroupedInteriors(walls)) {
    const ring = normalizedRing(interior.boundary.spans)
    const key = ring[0]!.wallId
    const candidates = faces.get(key) ?? []
    candidates.push({ ring, interior })
    faces.set(key, candidates)
  }
  if (first && !interiors) faceCache.set(first, { walls, faces })
  return faces
}

/** faces 按首墙分桶，ring 必须与实际有界面的完整有向区间匹配，校验和显示共用 */
function findInterior(faces: FaceIndex, ring: Span[]) {
  return faces.get(ring[0]!.wallId)?.find(
    /** candidate 可能是共享同一面长墙的另一间房 */ (candidate) => sameRing(candidate.ring, ring),
  )?.interior
}

/** 正式房间与墙体候选共用楼层局部净区，面积单位为平方米 */
export interface RoomMeasurement {
  readonly footprint: FloorPlanPolygon
  readonly holeBoundaries?: readonly RoomBoundary[]
  readonly area: number
  readonly anchor: FloorPlanPoint
}

/** nodes 为同一正式楼层的冻结节点，按房间身份读取已认领的有效净区 */
export function getRoomMeasurements(nodes: readonly SceneSnapshot['nodes'][string][]) {
  /** 正式量测保留已求解的有向分段，供墙侧显示复用，不再从净区坐标反查墙 */
  const plans = new Map<string, RoomMeasurement & { readonly boundary: RoomBoundary }>()
  const rooms: RoomNode[] = []
  const walls: WallNode[] = []
  for (const node of nodes) {
    if (node.type === RoomNodeSchema.shape.type.value && node.enclosureStatus === 'enclosed')
      rooms.push(node as RoomNode)
    else if (node.type === WallNodeSchema.shape.type.value) walls.push(node as WallNode)
  }
  if (!rooms.length) return plans
  const faces = indexFaces(walls)
  for (const room of rooms) {
    const ring = normalizedRing(room.edges.flatMap(/** edge 保留正式环序 */ (edge) => edge.spans))
    const interior = findInterior(faces, ring)
    if (interior?.status === 'ready') plans.set(room.id, interior)
  }
  return plans
}

/** nodes 为只需绘制地板的楼层，复用净区索引，不为未认领旧环或失围房间铺地 */
export function getRoomFloorPlans(nodes: readonly SceneSnapshot['nodes'][string][]) {
  const plans = new Map<string, FloorPlanPolygon>()
  for (const [id, room] of getRoomMeasurements(nodes)) plans.set(id, room.footprint)
  return plans
}

/** rooms 是同层闭合房间，walls 提供候选墙，context 收集错误，interiors 可复用同一次分室的净区 */
export function validateEnclosures(
  rooms: RoomNode[],
  walls: Map<string, WallNode>,
  context: Pick<z.RefinementCtx, 'addIssue'>,
  interiors?: ReturnType<typeof getRoomInteriors>,
) {
  const faces = indexFaces([...walls.values()], interiors)
  const claimed = new Map<RoomBoundary, RoomNode>()
  for (const room of rooms) {
    const ring = validateEdges(room, walls, context)
    if (!ring) continue
    const match = findInterior(faces, ring)
    const path = ['nodes', room.id, 'edges']
    if (!match) {
      context.addIssue({ code: 'custom', path, message: '边界未按顺序围成一个完整的同层房间' })
    } else if (match.status === 'invalid') {
      context.addIssue({ code: 'custom', path, message: match.reason })
    } else {
      claimed.set({ levelId: room.parentId, spans: ring, referenceArea: match.boundary.referenceArea }, room)
      /** 直接孔壁也参与墙侧互斥，内间可以认领反侧，同侧冲突仍定位到对应房间 */
      for (const hole of match.holeBoundaries ?? []) claimed.set({ ...hole }, room)
    }
  }
  /* 只在匹配几何时吸收投影误差，实际认领区间必须严格互斥 */
  const result = getRoomAdjacencies([...claimed.keys()])
  if (result.status === 'invalid') {
    const room = claimed.get(result.room)!
    context.addIssue({ code: 'custom', path: ['nodes', room.id, 'edges'], message: result.reason })
  }
}

/** document 已完成通用关系校验。按层检查编号，只有存在闭合房间的楼层才解析一次墙网，context 汇总错误 */
export const validateRoomDocument: NonNullable<NodeRegistry['validateDocument']> = (
  document,
  context,
) => {
  const floors = new Map<
    string,
    { numbers: Set<number>; rooms: RoomNode[]; walls: Map<string, WallNode> }
  >()
  const nodes = Object.values(document.nodes)
  for (const node of nodes) {
    if (node.type !== RoomNodeSchema.shape.type.value) continue
    const room = node as RoomNode
    /* 非楼层父级由节点的 validateRelations 报告，避免先给出误导性的缺墙错误 */
    if (document.nodes[room.parentId]?.type !== LevelNodeSchema.shape.type.value) continue
    let floor = floors.get(room.parentId)
    if (!floor) {
      floor = { numbers: new Set(), rooms: [], walls: new Map() }
      floors.set(room.parentId, floor)
    }
    if (floor.numbers.has(room.number)) {
      context.addIssue({
        code: 'custom',
        path: ['nodes', room.id, 'number'],
        message: '房间编号在同一楼层内必须唯一',
      })
    }
    floor.numbers.add(room.number)
    if (room.enclosureStatus === 'enclosed') floor.rooms.push(room)
  }
  if (!floors.size) return
  for (const node of nodes) {
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = node as WallNode
    floors.get(wall.parentId)?.walls.set(wall.id, wall)
  }
  for (const { rooms, walls } of floors.values()) {
    if (rooms.length) validateEnclosures(rooms, walls, context)
  }
}
