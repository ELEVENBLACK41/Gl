/** 协调借墙与复杂围合分室，按旧净区分配继承关系和编号，预览不生成正式身份 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, type FloorPlanRing, getPolygonIntersectionArea } from '@gl/core'
import type { WallNode } from '../wall/schema.js'
import { wallJunctionTolerance } from '../wall/wall-junctions.js'
import { getRoomAdjacencies } from './room-adjacency.js'
import type { RoomBoundary } from './room-boundary.js'
import {
  compareChild,
  newRoomFaces,
  rectangleSides,
  type RoomFace as Child,
  roomNumberAllocator,
} from './room-creation.js'
import { containsPoint, getRoomInteriors } from './room-interior.js'
import { type RoomNode, RoomNodeSchema } from './schema.js'
import { normalizedRing, sameRing } from './validate-room-document.js'

type Interior = Extract<ReturnType<typeof getRoomInteriors>[number], { status: 'ready' }>

/** interior 包含有向外环和反向直接孔，中心线面积不因新增墙厚而改变 */
export function referenceArea(interior: Pick<Interior, 'boundary' | 'holeBoundaries'>) {
  let area = interior.boundary.referenceArea
  for (const hole of interior.holeBoundaries ?? []) area += hole.referenceArea
  return area
}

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

/** interior 为有效净区，point 到孔壁和外边界取最小净距，落入孔内时返回负值 */
function roomClearance(interior: Interior, point: FloorPlanPoint) {
  let distance = clearance(interior.footprint.outer, point)
  for (const hole of interior.footprint.holes ?? [])
    distance = Math.min(distance, -clearance(hole, point))
  return distance
}

/** old 是原净区，walls 为原墙索引。矩形沿长轴取最靠前的圆心，其余轮廓按毫米精度细分 */
function inheritancePoint(old: Interior, walls: ReadonlyMap<string, WallNode>): FloorPlanPoint {
  const ring = old.footprint.outer
  const xs = ring.map(/** 取局部横坐标 */ (point) => point[0])
  const zs = ring.map(/** 取局部纵坐标 */ (point) => point[1])
  const x = Math.min(...xs)
  const z = Math.min(...zs)
  const width = Math.max(...xs) - x
  const depth = Math.max(...zs) - z
  let radius = Math.min(width, depth) / 2
  if (!old.footprint.holes?.length) {
    if (Math.abs(width * depth - old.area) <= wallJunctionTolerance * Math.max(width, depth))
      return [x + radius, z + radius]
    if (ring.length === 4 && rectangleSides(old.boundary, walls)) {
      const [a, b, c] = ring
      const dx = b![0] - a![0]
      const dz = b![1] - a![1]
      const u = c![0] - b![0]
      const v = c![1] - b![1]
      const l = Math.hypot(dx, dz)
      const m = Math.hypot(u, v)
      const [tx, tz] = l > m ? [dx / l, dz / l] : [u / m, v / m]
      const offset = Math.abs(l - m) / 2 * (tx < 0 || (tx === 0 && tz < 0) ? 1 : -1)
      return [x + width / 2 + tx * offset, z + depth / 2 + tz * offset]
    }
  }

  /* 斜向长廊的轴向包围盒过宽，再沿最长墙面的法向限制内切圆直径 */
  let longest = 0
  let nx = 0
  let nz = 0
  for (const [i, point] of ring.entries()) {
    const previous = ring.at(i - 1)!
    const dx = point[0] - previous[0]
    const dz = point[1] - previous[1]
    const length = Math.hypot(dx, dz)
    if (length > longest) {
      longest = length
      nx = -dz / length
      nz = dx / length
    }
  }
  let low = Infinity
  let high = -Infinity
  for (const point of ring) {
    const distance = nx * (point[0] - x) + nz * (point[1] - z)
    low = Math.min(low, distance)
    high = Math.max(high, distance)
  }
  radius = Math.min(radius, (high - low) / 2)
  const precision = 0.001
  let best: FloorPlanPoint | undefined
  let distance = -1
  /** cx、cz 是候选格中心，half 是半边长。距离上界不足时不再展开，先查较小的 X、Z */
  function search(cx: number, cz: number, half: number) {
    const point: FloorPlanPoint = [cx, cz]
    const d = roomClearance(old, point)
    const score = Math.round(d / precision)
    if (d > 0 && (!best || score > distance || (score === distance && comparePoint(point, best) < 0))) {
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
      (best && upper === distance && comparePoint([cx - half, cz - half], best) >= 0)
    )
      return
    const h = half / 2
    for (const u of [cx - h, cx + h]) for (const v of [cz - h, cz + h]) search(u, v, h)
  }
  search(x + width / 2, z + depth / 2, Math.max(width, depth) / 2)
  return best ?? old.anchor
}

/* 只在同一份原墙网内复用旧净区和继承点，任何墙体编辑都会更换索引 */
const originalFaces = new WeakMap<
  ReadonlyMap<string, WallNode>,
  ReturnType<typeof getRoomInteriors>
>()
const seeds = new WeakMap<Interior, FloorPlanPoint>()

/** old 为分室前净区，group 为同一旧面内的子室，walls 用于还原旧继承点 */
function survivor(old: Interior, group: Child[], walls: ReadonlyMap<string, WallNode>) {
  let seed = seeds.get(old)
  if (!seed) {
    seed = inheritancePoint(old, walls)
    seeds.set(old, seed)
  }
  for (const child of group) {
    if (roomClearance(child.interior, seed) > wallJunctionTolerance) return child
  }
  /* 落墙才求交。按净轮廓取最小顶点，不能用房间标签、绘制方向或随机 ID 破同分 */
  let maximum = 0
  const scores = []
  for (const child of group) {
    const area = getPolygonIntersectionArea(old.footprint, child.interior.footprint)
    if (area === undefined) return
    maximum = Math.max(maximum, area)
    const first = child.interior.footprint.outer.reduce(
      /** a、b 为楼层局部净边界顶点 */ (a, b) => comparePoint(a, b) < 0 ? a : b,
    )
    scores.push({ child, area, first })
  }
  if (!maximum) return
  return scores.filter(/** 面积并列以同一最大值为基准 */ (item) =>
    maximum - item.area <= wallJunctionTolerance)
    .sort(/** 同起点继续比较规范化的逻辑边 */ (a, b) =>
      comparePoint(a.first, b.first) || compareChild(a.child, b.child))[0]!.child
}

/** room 已完成旧墙分段映射，沿 child 轮廓裁剪原逻辑边，newEdges 标记确认时需要分配身份的隔边 */
export function inheritEdges(room: RoomNode, child: Child, newEdges: Set<RoomNode['edges'][number]>) {
  const edges: RoomNode['edges'] = []
  const ids = new Set(room.edges.map(/** 旧档可使用任意非空标识 */ (edge) => edge.edgeId))
  const used = new Set<string>()
  for (const side of child.sides) {
    let last: RoomNode['edges'][number] | undefined
    let previousId: string | undefined
    /** span 为当前逻辑边的一段，edgeId 为仍存续的来源。原边被截成不连通的两段时只保留一次旧 ID */
    function append(span: RoomNode['edges'][number]['spans'][number], edgeId?: string) {
      if (last && previousId === edgeId) {
        last.spans.push(span)
        return
      }
      previousId = edgeId
      if (edgeId && !used.has(edgeId)) {
        used.add(edgeId)
        last = { edgeId, spans: [span] }
      } else {
        let draft = `draft:${edges.length}`
        while (ids.has(draft)) draft += '_'
        last = { edgeId: draft, spans: [span] }
        newEdges.add(last)
      }
      edges.push(last)
    }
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
      /* 仅吸收首尾站距与实际接点的投影舍入，保留相邻逻辑边之间的真实分界 */
      const first = pieces[0]
      const end = pieces.at(-1)
      if (first && Math.abs(first.span.from - span.from) <= wallJunctionTolerance) first.span.from = span.from
      if (end && Math.abs(end.span.to - span.to) <= wallJunctionTolerance) end.span.to = span.to
      let cursor = span.from
      for (const piece of pieces) {
        if (piece.span.from !== cursor) append({ ...span, from: cursor, to: piece.span.from })
        append(piece.span, piece.edgeId)
        cursor = piece.span.to
      }
      if (cursor !== span.to) append({ ...span, from: cursor })
    }
  }
  return edges
}

/**
 * interiors 来自候选 walls，inserted 只含真正新画的墙。先查隔墙双侧，再按旧净区归组并验证完整覆盖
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
  const replacements = new Map<string, RoomNode>()
  const pending = new Map<Child, RoomNode | undefined>()
  /* 借用旧墙不要求背面已有房间。仅真正新画的围护能创建候选，原环仍由统一校验复核 */
  for (const child of newRoomFaces(interiors, walls, inserted, height)) {
    children.set(child.interior.boundary, child)
    pending.set(child, undefined)
  }
  const adjacency = getRoomAdjacencies(
    children.size
      ? interiors.map(/** 实际墙侧同时包括未分割的原房间 */ (face) => face.boundary)
      : [],
  )
  if (adjacency.status === 'invalid') return { reason: adjacency.reason }
  const divided = new Set<Child>()
  for (const { wallId, left, right } of adjacency.adjacencies) {
    if (!inserted.has(wallId)) continue
    const a = children.get(left)
    const b = children.get(right)
    if (a && b) {
      divided.add(a)
      divided.add(b)
    }
  }
  const newEdges = new Set<RoomNode['edges'][number]>()
  if (divided.size && before.length) {
    let oldFaces = originalFaces.get(original)
    if (!oldFaces) {
      oldFaces = getRoomInteriors([...original.values()])
      originalFaces.set(original, oldFaces)
    }
    for (const old of oldFaces) {
      if (!divided.size) break
      if (old.status !== 'ready') continue
      const group = [...divided].filter(
        /** 只增墙不能跨越旧围护。子室内部点确定所属面，弧边不按弦投影，内孔不重复认领 */
        (child) => roomClearance(old, child.interior.anchor) > 0,
      )
      if (group.length < 2) continue
      const ring = normalizedRing(old.boundary.spans)
      const parent = before.findIndex(
        /** 只追溯已认领房间，旧档新增的有效面按普通新房处理 */ (room) =>
          sameRing(normalizedRing(room.edges.flatMap(/** 按旧环序取引用 */ (edge) => edge.spans)), ring),
      )
      const room = rooms[parent]
      if (!room) continue
      const area = group.reduce(/** 按中心线守恒复核完整分割 */ (sum, child) =>
        sum + referenceArea(child.interior), 0)
      if (Math.abs(area - referenceArea(old)) > wallJunctionTolerance * Math.max(1, area))
        return { reason: '隔墙未能完整划分原房间' }
      const keep = survivor(old, group, original)
      if (!keep) return { reason: '无法确定房间继承关系，请调整隔墙' }
      for (const child of group) {
        divided.delete(child)
        if (child === keep) {
          pending.delete(child)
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
