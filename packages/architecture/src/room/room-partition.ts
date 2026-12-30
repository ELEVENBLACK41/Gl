/** 按新增隔墙的双侧邻接识别矩形子室，分配继承关系和编号，预览不生成正式身份 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanRing } from '@gl/core'
import type { WallNode } from '../wall/schema.js'
import { wallJunctionTolerance } from '../wall/wall-junctions.js'
import { getRoomAdjacencies } from './room-adjacency.js'
import type { RoomBoundary } from './room-boundary.js'
import { rectangleSides, roomNumberAllocator } from './room-creation.js'
import { containsPoint, getRoomInteriors } from './room-interior.js'
import { type RoomNode, RoomNodeSchema } from './schema.js'
import { normalizedRing, sameRing } from './validate-room-document.js'

type Interior = Extract<ReturnType<typeof getRoomInteriors>[number], { status: 'ready' }>
type Sides = NonNullable<ReturnType<typeof rectangleSides>>
type Child = { interior: Interior; sides: Sides }

/** a、b 为楼层局部点，等距或等面积时先比较 X 再比较 Z */
function comparePoint(a: FloorPlanPoint, b: FloorPlanPoint) {
  return a[0] - b[0] || a[1] - b[1]
}

/** point 到 ring 各条有限直边的最短距离，环外取负，边界上为零 */
function clearance(ring: FloorPlanRing, point: FloorPlanPoint) {
  const [x, z] = point
  let minimum = Infinity
  let a = ring.at(-1)!
  for (const b of ring) {
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)))
    minimum = Math.min(minimum, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz))
    a = b
  }
  return containsPoint(ring, point) ? minimum : -minimum
}

/** old 是编辑前的真实净区。矩形最大内切圆的圆心在线段上，支墙造成凹口时按毫米精度细分 */
function inheritancePoint(old: Interior): FloorPlanPoint {
  const ring = old.footprint.outer
  const xs = ring.map(/** 取局部横坐标 */ (point) => point[0])
  const zs = ring.map(/** 取局部纵坐标 */ (point) => point[1])
  const x = Math.min(...xs)
  const z = Math.min(...zs)
  const width = Math.max(...xs) - x
  const depth = Math.max(...zs) - z
  const radius = Math.min(width, depth) / 2
  if (Math.abs(width * depth - old.area) <= wallJunctionTolerance * Math.max(width, depth))
    return [x + radius, z + radius]

  const precision = 0.001
  let best = old.anchor
  let distance = Math.round(clearance(ring, best) / precision)
  /** cx、cz 是候选格中心，half 是半边长。距离上界不足时不再展开，先查较小的 X、Z */
  function search(cx: number, cz: number, half: number) {
    const point: FloorPlanPoint = [cx, cz]
    const d = clearance(ring, point)
    const score = Math.round(d / precision)
    if (d > 0 && (score > distance || (score === distance && comparePoint(point, best) < 0))) {
      best = point
      distance = score
    }
    /* 内切圆也不能越出净区包围盒。并列且整格位置靠后的分支不再细分 */
    const bound = Math.min(
      radius,
      d + half * Math.SQRT2,
      cx + half - x,
      x + width - cx + half,
      cz + half - z,
      z + depth - cz + half,
    )
    const upper = Math.round(bound / precision)
    if (
      half <= precision / 2 ||
      upper < distance ||
      (upper === distance && comparePoint([cx - half, cz - half], best) >= 0)
    )
      return
    const h = half / 2
    for (const u of [cx - h, cx + h]) for (const v of [cz - h, cz + h]) search(u, v, h)
  }
  search(x + width / 2, z + depth / 2, Math.max(width, depth) / 2)
  return best
}

/** a、b 依次比较规范环的转角，不用墙 ID、环首或绘制方向决定编号 */
function compareChild(a: Child, b: Child) {
  for (const [i, side] of a.sides.entries()) {
    const difference = comparePoint(side.start, b.sides[i]!.start)
    if (difference) return difference
  }
  return 0
}

/* 只在同一份原墙网内复用旧净区和继承点，任何墙体编辑都会更换索引 */
const originalFaces = new WeakMap<
  ReadonlyMap<string, WallNode>,
  ReturnType<typeof getRoomInteriors>
>()
const seeds = new WeakMap<Interior, FloorPlanPoint>()

/** old 为分室前净区，group 是完全落在其中的矩形子区，新增隔墙只扣减原净区 */
function survivor(old: Interior, group: Child[]) {
  let seed = seeds.get(old)
  if (!seed) {
    seed = inheritancePoint(old)
    seeds.set(old, seed)
  }
  for (const child of group) {
    if (clearance(child.interior.footprint.outer, seed) > wallJunctionTolerance) return child
  }
  return group.sort(
    /** a、b 按净面积降序，并列按规范位置排序 */ (a, b) => {
      const difference = b.interior.area - a.interior.area
      return Math.abs(difference) > wallJunctionTolerance ? difference : compareChild(a, b)
    },
  )[0]!
}

/** room 已完成旧墙分段映射，沿 child 轮廓裁剪原逻辑边，newEdges 标记确认时需要分配身份的隔边 */
function inheritEdges(room: RoomNode, child: Child, newEdges: Set<RoomNode['edges'][number]>) {
  const edges: RoomNode['edges'] = []
  const ids = new Set(room.edges.map(/** 旧档可使用任意非空标识 */ (edge) => edge.edgeId))
  for (const side of child.sides) {
    const count = edges.length
    for (const span of side.spans) {
      const forward = span.from < span.to
      const pieces = []
      for (const edge of room.edges) {
        for (const old of edge.spans) {
          if (old.wallId !== span.wallId || forward !== old.from < old.to) continue
          const from = forward ? Math.max(span.from, old.from) : Math.min(span.from, old.from)
          const to = forward ? Math.min(span.to, old.to) : Math.max(span.to, old.to)
          if (forward ? from < to : from > to)
            pieces.push({ edgeId: edge.edgeId, span: { wallId: span.wallId, from, to } })
        }
      }
      pieces.sort(
        /** a、b 按沿墙行进方向排序 */ (a, b) =>
          forward ? a.span.from - b.span.from : b.span.from - a.span.from,
      )
      for (const piece of pieces) {
        const last = edges.at(-1)
        if (last?.edgeId === piece.edgeId) last.spans.push(piece.span)
        else edges.push({ edgeId: piece.edgeId, spans: [piece.span] })
      }
    }
    if (edges.length === count) {
      let edgeId = `draft:${count}`
      while (ids.has(edgeId)) edgeId += '_'
      const edge = { edgeId, spans: side.spans }
      newEdges.add(edge)
      edges.push(edge)
    }
  }
  return edges
}

/**
 * interiors 来自候选 walls，inserted 只含真正新画的隔墙。先查隔墙双侧，再按旧矩形归组并验证完整覆盖
 * original 为旧墙网，rooms 为映射后的旧房间，before 为其原始记录。numbers 含失围占号，height 是本次层高
 */
export function planRoomPartitions(
  interiors: ReturnType<typeof getRoomInteriors>,
  walls: ReadonlyMap<string, WallNode>,
  inserted: ReadonlySet<string>,
  original: ReadonlyMap<string, WallNode>,
  rooms: readonly RoomNode[],
  before: readonly RoomNode[],
  numbers: ReadonlySet<number>,
  height: number,
) {
  const children = new Map<RoomBoundary, Child>()
  for (const interior of interiors) {
    if (interior.status !== 'ready') continue
    const { boundary } = interior
    if (!boundary.spans.some(/** 旧环和支墙不产生新房 */ (span) => inserted.has(span.wallId)))
      continue
    if (
      boundary.spans.some(
        /** 隔墙与原围护均须齐顶 */ (span) => walls.get(span.wallId)!.height !== height,
      )
    )
      continue
    const sides = rectangleSides(boundary, walls)
    if (sides) children.set(boundary, { interior, sides })
  }
  const replacements = new Map<string, RoomNode>()
  const pending = new Map<Child, RoomNode | undefined>()
  const adjacency = getRoomAdjacencies(
    children.size
      ? interiors.map(/** 实际墙侧同时包括未分割的原房间 */ (face) => face.boundary)
      : [],
  )
  if (adjacency.status === 'invalid') return { reason: adjacency.reason }
  const divided = new Set<Child>()
  for (const { wallId, left, right } of adjacency.adjacencies) {
    const a = children.get(left)
    const b = children.get(right)
    if (inserted.has(wallId)) {
      if (a && b) {
        divided.add(a)
        divided.add(b)
      }
      continue
    }
    /* 外侧借墙只新增贴邻原房间的矩形。反侧必须仍为正式旧环，不能借此补建无关旧档 */
    if (!!a === !!b) continue
    const adjacent = normalizedRing((a ? right : left).spans)
    if (
      rooms.some(
        /** 原环已按本次切点换算 */ (room) =>
          sameRing(
            normalizedRing(room.edges.flatMap(/** 取完整边界 */ (edge) => edge.spans)),
            adjacent,
          ),
      )
    )
      pending.set((a ?? b)!, undefined)
  }
  const newEdges = new Set<RoomNode['edges'][number]>()
  if (divided.size) {
    /* 子室也可能贴邻未参与分割的房间，优先按原房间继承，不能再以借墙身份新建一次 */
    for (const child of divided) pending.delete(child)
    let oldFaces = originalFaces.get(original)
    if (!oldFaces) {
      oldFaces = getRoomInteriors([...original.values()])
      originalFaces.set(original, oldFaces)
    }
    for (const old of oldFaces) {
      if (old.status !== 'ready') continue
      const sides = rectangleSides(old.boundary, original)
      if (!sides) continue
      const outline = sides.map(/** 按原墙轴复核子区全部转角 */ (side) => side.start)
      const group = [...divided].filter(
        /** child 不能越过旧墙或借用相邻房间的面积 */ (child) =>
          child.sides.every(
            /** 允许共用外墙轴 */ (side) =>
              clearance(outline, side.start) >= -wallJunctionTolerance,
          ),
      )
      if (group.length < 2) continue
      const area = group.reduce(
        /** 累加不扣墙厚的中心线面积 */ (sum, child) => sum + child.interior.boundary.referenceArea,
        0,
      )
      if (Math.abs(area - old.boundary.referenceArea) > wallJunctionTolerance * Math.max(1, area))
        return { reason: '隔墙未能将原房间完整划分为矩形' }
      const ring = normalizedRing(old.boundary.spans)
      const parent = before.findIndex(
        /** 原环和旧房间按有向墙段一一匹配 */ (room) =>
          sameRing(
            normalizedRing(room.edges.flatMap(/** 按旧环序取引用 */ (edge) => edge.spans)),
            ring,
          ),
      )
      const room = rooms[parent]
      const keep = room && survivor(old, group)
      for (const child of group) {
        divided.delete(child)
        if (room && child === keep) {
          replacements.set(room.id, { ...room, edges: inheritEdges(room, child, newEdges) })
        } else pending.set(child, room)
      }
    }
  }
  const nextNumber = roomNumberAllocator(numbers)
  const additions = [...pending.keys()].sort(compareChild).map(
    /** child 只继承装修，空房间 ID 和临时边序号在确认时统一替换 */
    (child): RoomNode => {
      const source = pending.get(child)
      return {
        id: '',
        type: RoomNodeSchema.shape.type.value,
        parentId: child.interior.boundary.levelId,
        number: nextNumber(),
        enclosureStatus: 'enclosed',
        floor: source?.floor ?? { elevation: 0 },
        ceiling: source?.ceiling ?? { height },
        edges: child.sides.map(
          /** side 已按规范转角排列 */ (side, i) => ({ edgeId: String(i), spans: side.spans }),
        ),
      }
    },
  )
  return { replacements, additions, newEdges }
}
