/** 统一三种画法的重叠检查、新旧墙分段与占用复核，规划 Polygon 闭合 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  type FloorPlanPolygon,
  getAxisAlignedBounds,
  getVolumeCorners,
  type NodeRegistry,
  overlapsFloorVolumes,
  projectToSegmentInterior,
} from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { indexRoomWalls } from '../room/room-wall-edit.js'
import { bindRoomWalls, planRoomWallRanges } from '../room/room-wall-ranges.js'
import { type CreateWallNodeInput, createWallNode, defaultWallThickness } from './create.js'
import { checkCurveNeighbors, wallDefinition } from './definition.js'
import { buildRectangleWallSegments } from './draft.js'
import { getWallGeometry, type WallSegment } from './geometry.js'
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import { buildPolygonWallSegments, planWallPolygonClosure } from './polygon.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCurveFootprint, getWallCurveFrame, projectToWallCurve, type WallCurveFootprint } from './wall-curve.js'
import {
  hasShortPart,
  planWallCurveSplit,
  planWallIntersections,
  wallJunctionTolerance,
  uncoveredRectangleEdge,
  wallJunctionSegments,
} from './wall-junctions.js'
import { collectSeamNeighbors } from './wall-network.js'

type DrawingLevel = {
  height: number
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>
}

type SnapBody = WallSegment & {
  height: number
  path?: {
    midpoint: FloorPlanPoint
    project: (point: FloorPlanPoint, step?: number) => FloorPlanPoint | null
  }
}

/** wall 为本层目标，plan 为正式轮廓，level 仅允许在等高、无挂载的真实弧身接入 */
function drawingArc(wall: WallNode, plan?: WallFootprint | null, level?: DrawingLevel) {
  if (!level || !wall.curveOffset || wall.height !== level.height ||
      (plan && !plan.arcBand) || level.nodesByLevel.get(wall.id)?.length) return
  return getWallCurveFootprint(wall)?.curve
}

interface WallPlan {
  resolveRooms?: ReturnType<typeof bindRoomWalls>
  /* segments 保留绘制边供预览量测，insertions 为交点切开后的正式新墙 */
  segments: readonly WallSegment[]
  insertions?: readonly WallSegment[]
  splits: readonly (
    | { wall: WallNode; segments: readonly WallSegment[]; stations?: readonly number[] }
    | Extract<ReturnType<typeof planWallCurveSplit>, { kind: 'ready' }>
  )[]
}

/** 从 nodes 读取 levelId 的可吸附端点，footprints 与墙身索引共用同一快照 */
export function collectWallEndpoints(
  nodes: Iterable<Readonly<BaseNode>>,
  levelId: string | null,
  footprints?: ReadonlyMap<string, FloorPlanPolygon>,
) {
  return collectWallSnapTargets(nodes, levelId, footprints).endpoints
}

/** 从 nodes 提取 levelId 的正式吸附目标，footprints 提供接型，level 只由绘墙会话传入 */
export function collectWallSnapTargets(
  nodes: Iterable<Readonly<BaseNode>>,
  levelId: string | null,
  footprints?: ReadonlyMap<string, FloorPlanPolygon>,
  level?: DrawingLevel,
) {
  const endpoints: { nodeId: string; point: FloorPlanPoint; height: number }[] = []
  const bodies = new Map<string, SnapBody>()
  for (const node of nodes) {
    if (!levelId || node.parentId !== levelId || node.type !== WallNodeSchema.shape.type.value)
      continue
    /* 光标会从墙身两端推导直线中点和投影，不能向它提供空弦 */
    const plan: WallFootprint | undefined = footprints?.get(node.id)
    const wall = node as WallNode
    const curve = drawingArc(wall, plan, level)
    if (curve) {
      const { start, end, height } = wall
      endpoints.push({ nodeId: wall.id, point: start, height }, { nodeId: wall.id, point: end, height })
      bodies.set(wall.id, { start, end, height, path: {
        midpoint: curve.midpoint,
        /** point 为实际墙面命中，step 沿有向弧长取整，端盖不作为弧身接点 */
        project(point, step) {
          const hit = projectToWallCurve(curve, point)
          if (!hit || hit.t === 0 || hit.t === 1) return null
          if (!step) return hit.point
          const station = Math.round(hit.station / step) * step
          if (station <= 0 || station >= curve.length) return hit.point
          return getWallCurveFrame(curve, station / curve.length)?.point ?? null
        },
      } })
      continue
    }
    if (wall.curveOffset || plan?.arcBand || (plan?.curveWallId && !level)) continue
    const { start, end, height } = WallNodeSchema.parse(node)
    bodies.set(node.id, { start, end, height })
    endpoints.push(
      { nodeId: node.id, point: start, height },
      { nodeId: node.id, point: end, height },
    )
  }
  return { endpoints, bodies }
}

/* point 已由绘制工具吸附，用投影容差消除斜墙中心线的浮点误差 */
function wallStation(wall: WallNode, point: FloorPlanPoint) {
  const [x, z] = point
  if (x === wall.start[0] && z === wall.start[1]) return 0
  const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
  if (x === wall.end[0] && z === wall.end[1]) return length
  const projected = projectToSegmentInterior(point, wall.start, wall.end)
  if (!projected || Math.hypot(x - projected[0], z - projected[1]) > 1e-8) return null
  return Math.hypot(x - wall.start[0], z - wall.start[1])
}

/* 同层墙带统一按单位高度精判，优先使用接角后的 footprint，否则按 segment 与 thickness 构造平端墙 */
function wallBounds(segment: WallSegment, thickness: number, footprint?: FloorPlanPolygon) {
  if (footprint) return getAxisAlignedBounds({ footprint, minY: 0, maxY: 1 })
  const geometry = getWallGeometry({ ...segment, thickness })
  if (!geometry) return null
  const { center, length, rotation } = geometry
  return getAxisAlignedBounds({
    position: [center[0], 0, center[1]],
    size: [length, 1, thickness],
    rotation,
  })
}

/** 比较已有 wall 和厚度为 thickness 的草稿 segment，平行穿透直接拒绝，斜墙平端相交时待接角后复核 */
function overlapsWall(
  wall: WallSegment & { thickness: number },
  segment: WallSegment,
  thickness: number,
) {
  const dx = wall.end[0] - wall.start[0]
  const dz = wall.end[1] - wall.start[1]
  const length = Math.hypot(dx, dz)
  const ux = dx / length
  const uz = dz / length
  const ax = segment.start[0] - wall.start[0]
  const az = segment.start[1] - wall.start[1]
  const bx = segment.end[0] - wall.start[0]
  const bz = segment.end[1] - wall.start[1]
  const offset = ax * uz - az * ux
  const endOffset = bx * uz - bz * ux
  const a = ax * ux + az * uz
  const b = bx * ux + bz * uz
  const min = Math.min(a, b)
  const max = Math.max(a, b)
  const axialOverlap = Math.min(length, max) - Math.max(0, min)
  if (Math.abs(offset) <= 1e-8 && Math.abs(endOffset) <= 1e-8) return axialOverlap > 1e-8

  /* 草稿在原墙轴向最多外扩半个墙厚，法向两侧都无交集时也无需构造占用体 */
  const half = thickness / 2
  const reach = wall.thickness / 2 + half
  if (min >= length + half || max <= -half) return false
  if (Math.min(offset, endOffset) >= reach || Math.max(offset, endOffset) <= -reach) return false

  const delta = offset - endOffset
  const spanX = bx - ax
  const spanZ = bz - az
  /* 交点须同时落在两条有限中心线上，近似平行时直接按完整墙带精判 */
  const oblique = delta * delta > 1e-20 * (spanX * spanX + spanZ * spanZ)
  if (oblique) {
    const t = offset / delta
    if (t >= -1e-10 && t <= 1 + 1e-10) {
      const station = a + (b - a) * t
      if (station >= -1e-8 && station <= length + 1e-8) return false
    }
  }
  const first = wallBounds(wall, wall.thickness)
  const second = wallBounds(segment, thickness)
  if (!first || !second || !overlapsFloorVolumes(first, second)) return false
  return oblique ? 'check-plan' : true
}

/** 原墙 source 逆时针排列，逐边确认候选 part 与障碍 other 的相交区域没有超出原占地 */
export function containedInSource(
  source: readonly FloorPlanPoint[],
  part: readonly FloorPlanPoint[],
  other: readonly FloorPlanPoint[],
) {
  let a = source[source.length - 1]!
  for (const b of source) {
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const tolerance = 1e-8 * Math.hypot(dx, dz)
    /* 任一侧轮廓完全在此边内侧，两者的交集就不可能越过此边 */
    const outside = ([x, z]: FloorPlanPoint) => dx * (z - a[1]) - dz * (x - a[0]) < -tolerance
    if (part.some(outside) && other.some(outside)) return false
    a = b
  }
  return true
}

/** nodes 提供正式快照，levelId 限定工作层，placement 提供候选尺寸、同一快照的轮廓和占用能力 */
export function createWallPolygonValidator(
  nodes: Iterable<Readonly<BaseNode>>,
  levelId: string | null,
  placement?: {
    registry: NodeRegistry
    height: number
    thickness?: number
    nodesByLevel?: DrawingLevel['nodesByLevel']
    footprints?: ReadonlyMap<string, FloorPlanPolygon>
  },
) {
  /* 单端编辑沿用原墙厚度，新画墙仍使用默认尺寸 */
  const thickness = placement?.thickness ?? defaultWallThickness
  const floor = Array.from(nodes).filter(/** 只用当前层的正式边界 */ (node) => node.parentId === levelId)
  const rooms = indexRoomWalls(floor, !!placement?.nodesByLevel)
  const walls = new Map<string, WallNode>()
  const curveRings: FloorPlanPolygon['outer'][] = []
  const drawing = placement?.nodesByLevel && { height: placement.height, nodesByLevel: placement.nodesByLevel }
  const arcs: { wall: WallNode; curve: WallCurveFootprint['curve']; bounds: ReturnType<typeof getAxisAlignedBounds>; ring: FloorPlanPolygon['outer'] }[] = []
  /* 导入文件允许任意合法 ID，预览编号不能占用同层节点已有的名字 */
  const reserved = new Set<string>()
  const obstacles: { id: string; bounds: ReturnType<typeof getAxisAlignedBounds>; curveWall: boolean }[] = []
  for (const node of floor) {
    if (node.id.startsWith('draft_')) reserved.add(node.id)
    if (node.type === WallNodeSchema.shape.type.value) {
      /* 弧墙单独处理，空弦不参与直墙接角、借墙或分段 */
      const footprint: WallFootprint | null | undefined = placement?.footprints?.get(node.id) ?? getWallCurveFootprint(node as WallNode)
      /* 正式绘墙可以接入弧墙组中的直墙，端点编辑仍将整组视为障碍 */
      if (footprint?.arcBand || (footprint?.curveWallId && !drawing)) {
        const bounds = getAxisAlignedBounds({ footprint, minY: 0, maxY: 1 })
        const curve = drawingArc(node as WallNode, footprint, drawing)
        /* 续接判定用原轴端的平截面，斜接缝中点没有端点语义 */
        const ring = footprint.curveWallId ? wallDefinition.floorplan(node as WallNode)[0]!.outer : footprint.outer
        if (curve) arcs.push({ wall: node as WallNode, curve, bounds, ring })
        curveRings.push(ring)
        obstacles.push({ id: node.id, bounds, curveWall: true })
        continue
      }
      /* 首段沿用原墙 ID，保留快照中的扩展字段，几何计算使用校验后的墙体参数 */
      walls.set(node.id, { ...node, ...WallNodeSchema.parse(node) })
    } else {
      const volume = placement?.registry.get(node.type)?.getFloorPlacementVolume?.(node)
      if (volume && volume.levelId === levelId)
        obstacles.push({ id: node.id, bounds: getAxisAlignedBounds(volume), curveWall: false })
    }
  }
  /** segment 只允许一端接入一面独立弧墙，原弧永远不进入直线分段器 */
  function connectArc(segment: WallSegment) {
    if (!drawing) return
    let connection
    for (const { wall, curve, bounds } of arcs) {
      for (const key of ['start', 'end'] as const) {
        const [x, z] = segment[key]
        if (x < bounds.x[0] || x > bounds.x[1] || z < bounds.z[0] || z > bounds.z[1]) continue
        const hit = projectToWallCurve(curve, segment[key])
        if (!hit || hit.distance > wallJunctionTolerance || hit.t === 0 || hit.t === 1) continue
        if (connection) return { reason: '一次只能接入一个弧身点' }
        const split = planWallCurveSplit(wall, [segment[key]], drawing.nodesByLevel)
        if (split.kind === 'invalid') return { reason: split.reason }
        connection = { split, segment: { ...segment, [key]: split.segments[0]!.end } }
      }
    }
    return connection
  }

  const endpoints = new Map<string, WallNode[]>()
  const contacts = new Map<string, FloorPlanPoint[]>()
  /* 按需复用正式轮廓的接点识别，旧墙内部尚未拆成节点的接点也参与寻邻 */
  function indexEndpoints() {
    if (endpoints.size) return
    for (const { wall, start } of wallJunctionSegments([...walls.values()])) {
      if (start === wall.start) continue
      const points = contacts.get(wall.id) ?? []
      points.push(start)
      contacts.set(wall.id, points)
    }
    for (const wall of walls.values()) {
      for (const point of [wall.start, wall.end, ...(contacts.get(wall.id) ?? [])]) {
        const key = String(point)
        const group = endpoints.get(key)
        if (group) group.push(wall)
        else endpoints.set(key, [wall])
      }
    }
  }

  /** plan 给出分段，pending 收集疑似穿透的旧墙，checkRooms 标记房间复核，ends 为借用的弧端，open 仅暂缓认领检查 */
  function hasConflict(plan: WallPlan, pending: Set<WallNode>, checkRooms: boolean, ends: Set<string>, open: boolean) {
    if ((!obstacles.length && !pending.size && !checkRooms) || !levelId) return false
    /* 仅做平面校验时沿用待复核墙高，实际绘制由宿主提供楼层高度 */
    const height = placement?.height ?? pending.values().next().value?.height ?? 1
    indexEndpoints()
    const network = new Map<string, WallNode>()
    const affected = new Set<string>()
    let frontier: FloorPlanPoint[] = []
    for (const segment of plan.insertions ?? plan.segments)
      frontier.push(segment.start, segment.end)
    for (const { wall } of plan.splits) frontier.push(wall.start, wall.end)
    for (const wall of pending) frontier.push(wall.start, wall.end)
    /* 斜墙可能沿共线分段构成闭环，此时走完整个相连墙网，其余仍只查端点附近 */
    for (let depth = 0; frontier.length && (pending.size || depth < 4); depth++) {
      const next: FloorPlanPoint[] = []
      for (const point of frontier) {
        for (const wall of endpoints.get(String(point)) ?? []) {
          if (network.has(wall.id)) continue
          network.set(wall.id, wall)
          if (pending.size || depth < 2) affected.add(wall.id)
          next.push(wall.start, wall.end, ...(contacts.get(wall.id) ?? []))
        }
      }
      frontier = next
    }
    const host = plan.splits.find(/** 仅弧墙切分记录原弧长区间 */ (split) => 'stations' in split)?.wall
    const linked = new Set(ends)
    if (host) linked.add(host.id)
    if (arcs.length && placement?.footprints && rooms) {
      /* 直墙端点索引不含真实弧带。沿原接缝补齐弧身、弧端及与其相邻的直墙 */
      for (const id of network.keys()) {
        const plan: WallFootprint | undefined = placement.footprints.get(id)
        if (plan?.curveWallId) linked.add(id)
      }
      const related = collectSeamNeighbors(floor, placement.footprints, new Set(), linked)
      for (const id of related) if (!network.has(id)) network.set(id, rooms.walls.get(id)!)
    }
    const before = obstacles.length ? buildJoinedWallPlans([...network.values()]) : undefined
    const sources = new Map<string, WallNode>()
    for (const { wall } of plan.splits) sources.set(wall.id, wall)
    let index = 0
    const changes = createWallPolygonChanges(
      levelId,
      height,
      plan,
      /* input 沿用正式尺寸，source 只标记旧墙的后续段，局部编号不消耗正式 ID */
      (input, source) => {
        while (reserved.has(`draft_${index}`) || drawing?.nodesByLevel.has(`draft_${index}`)) index++
        const id = `draft_${index++}`
        if (source) sources.set(id, source)
        return WallNodeSchema.parse({
          thickness,
          ...input,
          id,
          type: wallDefinition.type,
        })
      },
    )
    const { additions, replacements } = changes
    /* 开放折线仍检查接角和占用，闭合或借墙结束时再检查内圈，不能把首笔草稿当成正式孤墙 */
    if (checkRooms && rooms && !open) {
      const inserted = new Set(additions.filter(/** 旧墙子段不能充当新增隔墙 */ (wall) => !sources.has(wall.id))
        .map(/** 只使用本轮草稿标识 */ (wall) => wall.id))
      const mapped = planRoomWallRanges(rooms, changes, placement?.footprints, { inserted, height })
      if (!mapped.rooms) return { reason: mapped.reason }
      if (ends.size) {
        /* 新围护包括继承原身份的子室。只迁移了旧墙区间的房间不能放行自由弧端 */
        const missing = new Set(ends)
        const inherited = [...mapped.rooms.values()].filter(/** 分室保留者须实际使用新增隔边 */ (room) =>
          room.edges.some(/** 仅承认本轮构造的隔边 */ (edge) => mapped.newEdges?.has(edge)))
        for (const room of [...mapped.created, ...inherited])
          for (const edge of room.edges)
            for (const span of edge.spans) missing.delete(span.wallId)
        if (missing.size) return 'curve'
      }
      if (mapped.rooms.size || mapped.created.length)
        plan.resolveRooms = bindRoomWalls(mapped.rooms, additions, mapped.created, mapped.newEdges)
      if (!obstacles.length && !pending.size) return false
    }
    for (const wall of replacements) network.set(wall.id, wall)
    const candidates = [...network.values(), ...additions]
    const after = buildJoinedWallPlans(candidates)
    let outlines: FloorPlanPolygon['outer'][] | undefined
    if (linked.size && drawing) {
      /* 正式墙与临时子弧用同一份三墙收口。整组同时检查，避免支墙穿过弧的另一侧 */
      if ((host && !after.get(host.id)?.curveWallId) || checkCurveNeighbors(candidates, drawing.nodesByLevel, after))
        return 'curve'
      if (host || (ends.size && !open))
        outlines = additions.filter(/** 只绘制本次新增的直臂 */ (node) => !sources.has(node.id))
          .map(/** 原弧仍在场景中，折线端盖覆盖新接缝 */ (node) => after.get(node.id)?.outer ?? wallDefinition.floorplan(node)[0]!.outer)
    }
    /* 开放多边形可以暂留普通冲突，但不能让它遮住后续弧墙的禁止接入 */
    let conflict = false
    if (pending.size) {
      /* 旧墙的后续段也在 additions 中，只把实际新画的墙与待查旧墙比较 */
      const inserted = []
      for (const node of additions) {
        if (sources.has(node.id)) continue
        const bounds = wallBounds(node, node.thickness, after.get(node.id))
        if (bounds) inserted.push(bounds)
      }
      for (const node of candidates) {
        if (!pending.has(sources.get(node.id) ?? node)) continue
        const bounds = wallBounds(node, node.thickness, after.get(node.id))
        if (!bounds) continue
        for (const other of inserted) {
          if (!overlapsFloorVolumes(bounds, other)) continue
          if (!curveRings.length) return true
          conflict = true
          break
        }
      }
    }
    if (!obstacles.length) return false
    for (const wall of candidates) {
      if (walls.get(wall.id) === wall && !affected.has(wall.id)) continue
      const footprint = after.get(wall.id)
      const previous = before?.get(wall.id)
      /* 原墙也可能因新接角向外延伸，仅跳过轮廓未变的原墙 */
      if (
        walls.get(wall.id) === wall &&
        previous?.outer.length === footprint?.outer.length &&
        (!previous ||
          previous.outer.every(
            /* 比较同一 index 的轮廓顶点 [x, z] */
            ([x, z], index) =>
              x === footprint!.outer[index]![0] && z === footprint!.outer[index]![1],
          ))
      )
        continue
      const volume = wallDefinition.getFloorPlacementVolume(wall, footprint)
      if (!volume) continue
      const bounds = getAxisAlignedBounds(volume)
      /* 同层墙沿用直墙的单位高度，Block 等构件仍按真实高度复核 */
      const planar = curveRings.length ? { ...bounds, y: [0, 1] as const } : bounds
      for (const { id, bounds: other, curveWall } of obstacles) {
        if (curveWall && network.has(id)) continue
        if (conflict && !curveWall) continue
        if (!overlapsFloorVolumes(curveWall ? planar : bounds, other)) continue
        /* 旧墙拆分或邻墙收口都可能缩小原有占地，新画的墙始终独立检查 */
        const source = sources.get(wall.id) ?? walls.get(wall.id)
        if (source) {
          const original = before?.get(source.id) ?? wallDefinition.floorplan(source)[0]
          const part = footprint ?? wallDefinition.floorplan(wall)[0]
          if (
            original &&
            part &&
            containedInSource(original.outer, part.outer, getVolumeCorners(other))
          )
            continue
        }
        if (curveWall) return 'curve'
        if (!curveRings.length) return true
        conflict = true
      }
    }
    return conflict || (outlines && { outlines })
  }

  /* points 是已接受的角点，point 是吸附落点，shape 决定候选墙段的生成方式 */
  return function validatePoint(
    points: readonly FloorPlanPoint[],
    point: FloorPlanPoint,
    shape: 'line' | 'rectangle' | 'polygon' = 'polygon',
  ) {
    const first = points[0]
    const last = points.at(-1)
    if (!first || !last) return { kind: 'append' as const }

    const result = shape === 'polygon' ? planWallPolygonClosure(points, point) : null
    if (result?.kind === 'invalid') return result
    /* 首边在闭合规划中已切为前两段，和接入正式墙身使用相同的最短分段规则 */
    if (result?.kind === 'split-close' && hasShortPart(result.segments.slice(0, 2)))
      return { kind: 'invalid' as const, reason: '首边拆分后不足 1 厘米' }
    let segments =
      shape === 'rectangle'
        ? buildRectangleWallSegments(first, point)
        : (result?.segments ?? buildPolygonWallSegments([...points, point]))
    if (!segments.length) return { kind: 'invalid' as const, reason: '墙段尺寸无效' }
    for (const [index, segment] of segments.entries()) {
      for (let i = 0; i < index; i++) {
        if (overlapsWall({ ...segments[i]!, thickness }, segment, thickness))
          return { kind: 'invalid' as const, reason: '草稿平行墙体重叠' }
      }
    }
    /* 先按完整四边检查矩形尺寸，再只对缺口规划接角和正式写入 */
    if (shape === 'rectangle') {
      const gaps: WallSegment[] = []
      const corners = new Map<FloorPlanPoint, FloorPlanPoint>()
      for (const edge of segments) {
        const parts = uncoveredRectangleEdge(edge, walls.values(), corners)
        if (parts[0] !== edge && hasShortPart(parts, true))
          return { kind: 'invalid' as const, reason: '共墙后剩余墙段不足 1 厘米' }
        gaps.push(...parts)
      }
      if (!gaps.length) return { kind: 'invalid' as const, reason: '矩形四边均已存在' }
      segments = gaps.map(
        /* 四边扫描完成后再对齐 start、end，不依赖矩形的起笔方向 */
        ({ start, end }) => ({ start: corners.get(start) ?? start, end: corners.get(end) ?? end }),
      )
    }
    const connection = shape === 'line' && arcs.length ? connectArc(segments[0]!) : undefined
    if (connection?.reason !== undefined) return { kind: 'invalid' as const, reason: connection.reason }
    if (connection) segments = [connection.segment]
    const pending = new Set<WallNode>()
    let checkRooms = false
    if (rooms) {
      for (const segment of segments) {
        const reason = rooms.intrusion(segment)
        if (!reason) continue
        /* 端点拖动也复用此校验器，只有绘墙命令携带完整楼层分组并提交房间引用 */
        if (!drawing) return { kind: 'invalid' as const, reason }
        checkRooms = true
        break
      }
    }
    let joins = false
    for (const wall of walls.values()) {
      /* 草稿与旧墙部分或全部重叠都会产生双层墙，独立的 T 接仍可通过 */
      for (const segment of segments) {
        const overlap = overlapsWall(wall, segment, thickness)
        if (overlap === true) return { kind: 'invalid' as const, reason: '墙段与已有墙重叠' }
        if (overlap === 'check-plan') pending.add(wall)
      }

      /* 中途穿过墙身只产生切点，Polygon 仍由最终落点决定是否结束 */
      if (result?.kind === 'append' && wallStation(wall, point) !== null) joins = true
    }
    /* 精确借用弧端时由完整接角和新房间一起复核，仍拦截擦过端盖或穿越弧身 */
    const ends = new Set<string>()
    const endRings = new Map<FloorPlanPolygon['outer'], WallNode>()
    if (drawing && shape !== 'rectangle') {
      for (const { wall, ring } of arcs) {
        for (const end of [wall.start, wall.end]) {
          const last = end[0] === point[0] && end[1] === point[1]
          if (!last && (end[0] !== first[0] || end[1] !== first[1])) continue
          ends.add(wall.id)
          endRings.set(ring, wall)
          joins ||= last
        }
      }
      if (ends.size) checkRooms = true
    }
    const changes = planWallIntersections(segments, walls.values(), curveRings, thickness, endRings)
    if (changes.kind === 'invalid') return changes
    const splits = connection ? [...changes.splits, connection.split] : changes.splits
    if (rooms && splits.some(/** 切在房间使用范围外也可能改变区间原点 */ ({ wall }) => rooms.owners.has(wall.id))) {
      if (!drawing) return { kind: 'invalid' as const, reason: '暂不支持拖动端点拆分房间边界' }
      checkRooms = true
    }
    /* 纯新增由正式提交按新墙认领。切开旧墙时须先排除旧墙子段，单端 T 接无法围合 */
    if (drawing && splits.length && !checkRooms) {
      if (shape !== 'line' || changes.insertions.length >= 3) checkRooms = true
      else {
        const { start, end } = segments[0]!
        let a = false
        let b = false
        for (const wall of walls.values()) {
          a ||= wallStation(wall, start) !== null
          b ||= wallStation(wall, end) !== null
          /* 每个内切点已把新墙多分成一段，加上两个端点的接触数，至少两处才可能围合 */
          if (changes.insertions.length - 1 + Number(a) + Number(b) + Number(!!connection) >= 2) {
            checkRooms = true
            break
          }
        }
      }
    }
    const plan = { segments, insertions: changes.insertions, splits }
    const open = result?.kind === 'append' && !joins
    const conflict = hasConflict(plan, pending, checkRooms, ends, open)
    if (typeof conflict === 'object') {
      if (conflict.outlines) return { kind: 'close' as const, ...plan, outlines: conflict.outlines }
      return { kind: 'invalid' as const, reason: conflict.reason }
    }
    if (conflict === 'curve')
      return { kind: 'invalid' as const, reason: connection ? '弧墙接角无解、余段过短或墙体穿插' : '暂不支持接入或穿过弧墙' }
    if (conflict) {
      /* 开放草稿的端面会随下一条边收口，允许继续取点，正式闭合时再拦截 */
      if (open)
        return { ...result, warning: '草稿与构件重叠，闭合时复核' }
      return { kind: 'invalid' as const, reason: '墙段与同层构件重叠' }
    }
    if (!result) return { kind: 'close' as const, ...plan }
    if (result.kind !== 'append') return { kind: result.kind, ...plan }
    /* 与正式墙接上即可结束本条草稿，是否构成房间取决于新旧墙的实际连通关系 */
    if (joins) return { kind: 'borrowed-close' as const, ...plan }
    return result
  }
}

/** 将 plan 中的草稿按 levelId 和 height 建墙，create 区分临时与正式节点，有向区间只随变更返回 */
export function createWallPolygonChanges(
  levelId: string,
  height: number,
  plan: WallPlan,
  create: (input: CreateWallNodeInput, source?: WallNode) => WallNode = createWallNode,
) {
  const additions = (plan.insertions ?? plan.segments).map(
    /* 每条草稿 segment 使用当前楼层的层高 */
    (segment) => create({ ...segment, parentId: levelId, height }),
  )
  const replacements: WallNode[] = []
  const ranges: { sourceId: string; wallId: string; from: number; to: number }[] = []
  const curveRanges: typeof ranges = []
  for (const split of plan.splits) {
    const { wall, segments } = split
    const { parentId, height: wallHeight, thickness } = wall
    for (const [i, segment] of segments.entries()) {
      /* 首段继承原身份和扩展字段，后续段沿用构造尺寸，每个子弧使用自身弓高 */
      let part: WallNode
      if (i === 0) {
        part = { ...wall, end: [...segment.end] }
        if ('kind' in split) part.curveOffset = split.segments[0]!.curveOffset
        /* 拉直后的接点按端序继承，原终点只归最后一段 */
        if (wall.arcSectionEnd === 'end' && segments.length > 1) delete part.arcSectionEnd
        replacements.push(part)
      } else {
        part = create({ parentId, height: wallHeight, thickness, ...segment }, wall)
        if ('finish' in wall) part = Object.assign({}, part, { finish: wall.finish })
        if (wall.arcSectionEnd && part.arcSectionEnd) {
          part = { ...part }
          delete part.arcSectionEnd
        }
        if (wall.arcSectionEnd === 'end' && i === segments.length - 1) part = { ...part, arcSectionEnd: 'end' }
        additions.push(part)
      }
      /* 绘制接入不提供 stations，按原墙轴核对每一段的两端，缺段交由房间映射拒绝 */
      const from = split.stations?.[i] ?? wallStation(wall, part.start)
      const to = split.stations?.[i + 1] ?? wallStation(wall, part.end)
      if (from !== null && to !== null) {
        const range = { sourceId: wall.id, wallId: part.id, from, to }
        ranges.push(range)
        if (wall.curveOffset) curveRanges.push(range)
      }
    }
  }
  return {
    additions, replacements, ranges, ...(curveRanges.length && { curveRanges }),
    ...(plan.resolveRooms?.(additions) ?? { roomReplacements: [], roomAdditions: [] }),
  }
}
