/** 在同层直墙的有限中心线上查找接点，供独立性判定、接角轮廓和绘墙提交共用 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { defaultWallThickness } from './create.js'
import { getWallGeometry, type WallSegment } from './geometry.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCurveFootprint, getWallCurveFrame } from './wall-curve.js'

type WallAxisInput = WallSegment & { thickness: number }

interface Axis<T extends WallAxisInput = WallAxisInput> {
  wall: T
  length: number
  dx: number
  dz: number
  cuts: Map<number, { point: FloorPlanPoint }>
}

type ProjectionAxis = Pick<Axis, 'wall' | 'dx' | 'dz' | 'length'>

/* 与绘墙时判断墙身落点的米制容差一致，不使用屏幕吸附半径 */
const tolerance = 1e-8
export { tolerance as wallJunctionTolerance }

/** 判断 point 是否落在墙段 axis 上，同时保留有向侧距供两墙穿越检查 */
function locateWallPoint(axis: ProjectionAxis, point: FloorPlanPoint) {
  const x = point[0] - axis.wall.start[0]
  const z = point[1] - axis.wall.start[1]
  const side = axis.dx * z - axis.dz * x
  const station = axis.dx * x + axis.dz * z
  const beyond = Math.max(0, -station, station - axis.length)
  return { side, station, touches: Math.hypot(side, beyond) <= tolerance }
}

/**
 * 将弧带 outer 的两个端盖投影到直墙 axis，检查轴上接点和偏心续接
 * 两个端盖共面且横向重合才算续接，单个角点擦边仍允许
 */
function curveEndContact(axis: ProjectionAxis, outer: readonly FloorPlanPoint[]) {
  const half = axis.wall.thickness / 2
  let start = false
  let end = false
  let touches = false
  for (const index of [0, outer.length / 2 - 1]) {
    const a = locateWallPoint(axis, outer[index]!)
    const b = locateWallPoint(axis, outer[outer.length - 1 - index]!)
    const station = (a.station + b.station) / 2
    if (station < -tolerance || station > axis.length + tolerance) continue
    const centered = Math.abs(a.side + b.side) <= 2 * tolerance
    const overlap =
      Math.min(half, Math.max(a.side, b.side)) - Math.max(-half, Math.min(a.side, b.side))
    const parallel = Math.abs(a.station - b.station) <= tolerance && overlap > tolerance
    if (!centered && !parallel) continue
    start ||= station <= tolerance
    end ||= station >= axis.length - tolerance
    touches ||= centered || start || end
  }
  return { touches, start, end }
}

/** 检查同层 wall 与另一面弧墙 outer 的零穿透接点 */
export function touchesCurveEnd(wall: WallNode, outer: readonly FloorPlanPoint[]) {
  if (!wall.curveOffset) {
    const axis = createAxis(wall)
    return !!axis && curveEndContact(axis, outer).touches
  }
  const plan = getWallCurveFootprint(wall)
  if (!plan) return false
  /* 弧端只取端点截面，沿切向的检查长度为零，不把切线延长成墙身 */
  for (const t of [0, 1]) {
    const { point, tangent } = getWallCurveFrame(plan.curve, t)!
    const axis = {
      wall: { ...wall, start: point },
      dx: tangent[0],
      dz: tangent[1],
      length: 0,
    }
    if (curveEndContact(axis, outer).touches) return true
  }
  return false
}

/**
 * 从同一正式快照的墙 wall 和楼层上下文 nodesByLevel 读取连接端与独立编辑限制
 * 直属子节点按挂载处理，footprints 标识独立弧带，直墙关系仍按中心线判定
 */
export function getWallIndependence(
  wall: WallNode,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints?: ReadonlyMap<string, FloorPlanPolygon>,
) {
  /* 显式零弓高表示拉直候选，不能把旧快照的弧带当成当前形状 */
  const curved = wall.curveOffset ?? footprints?.get(wall.id)?.arcBand
  const axis = curved ? null : createAxis(wall)
  const hasAttachments = !!nodesByLevel.get(wall.id)?.length
  let startConnected = false
  let endConnected = false
  const connectedWallIds: string[] = []
  for (const node of nodesByLevel.get(wall.parentId) ?? []) {
    if (node.id === wall.id || node.type !== WallNodeSchema.shape.type.value) continue
    /* 楼层索引来自已校验快照，拖动时先按范围筛选，避免每帧重新解析全部墙 */
    const other = node as WallNode
    if (!axis) continue
    /* 弧身穿入由真实占用复核，端盖相接还需排除没有穿透的切向续接 */
    const footprint = footprints?.get(other.id) ?? getWallCurveFootprint(other)
    if (footprint?.arcBand) {
      const contact = curveEndContact(axis, footprint.outer)
      if (contact.touches) connectedWallIds.push(node.id)
      startConnected ||= contact.start
      endConnected ||= contact.end
      continue
    }
    if (!wallRangesOverlap(wall, other)) continue
    const neighbor = createAxis(other)
    if (!neighbor) continue
    const start = locateWallPoint(neighbor, wall.start)
    const end = locateWallPoint(neighbor, wall.end)
    startConnected ||= start.touches
    endConnected ||= end.touches
    if (start.touches || end.touches) {
      connectedWallIds.push(node.id)
      continue
    }
    const from = locateWallPoint(axis, other.start)
    const to = locateWallPoint(axis, other.end)
    /* 两对端点互跨对方中心线才是墙身穿越，共线重叠由端点落段覆盖 */
    if (from.touches || to.touches || (start.side * end.side < 0 && from.side * to.side < 0))
      connectedWallIds.push(node.id)
  }
  const connected = connectedWallIds.length > 0
  return {
    connectedWallIds,
    /* 正式弧墙在文档校验时已排除接墙，和独立直墙共用编辑资格 */
    independent: (!!axis || !!wall.curveOffset) && !connected && !hasAttachments,
    connected,
    startConnected,
    endConnected,
    hasAttachments,
  }
}

/** wall 是正式主墙，nodesByLevel 与 footprints 来自同一楼层上下文，只接受无分支的端对端连接 */
export function getWallCorner(
  wall: WallNode,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
) {
  /** source 只能在一端连接一面墙，排除墙身交点、两端连接和挂载构件 */
  function singleEnd(source: WallNode) {
    const relation = getWallIndependence(source, nodesByLevel, footprints)
    if (
      relation.hasAttachments ||
      relation.connectedWallIds.length !== 1 ||
      relation.startConnected === relation.endConnected
    ) return
    const endpoint = relation.startConnected ? 'start' : 'end'
    return { endpoint, neighborId: relation.connectedWallIds[0] } as const
  }

  if (wall.curveOffset) return
  const first = singleEnd(wall)
  if (!first) return
  const neighbor = nodesByLevel.get(wall.parentId)?.find(
    /** id 来自同层墙体查询 */ (node) => node.id === first.neighborId,
  ) as WallNode
  if (neighbor.curveOffset || neighbor.height !== wall.height) return
  const second = singleEnd(neighbor)
  if (second?.neighborId !== wall.id) return

  /* 接角按精确坐标分组，容差内的近邻不能在首次拖动时被隐式焊接 */
  const a = wall[first.endpoint]
  const b = neighbor[second.endpoint]
  if (a[0] !== b[0] || a[1] !== b[1]) return
  return { neighbor, endpoint: first.endpoint, neighborEndpoint: second.endpoint }
}

/** 按有限墙段 a、b 的平面范围排除不可能相接的墙对 */
function wallRangesOverlap(a: WallSegment, b: WallSegment) {
  return (
    Math.max(a.start[0], a.end[0]) >= Math.min(b.start[0], b.end[0]) - tolerance &&
    Math.min(a.start[0], a.end[0]) <= Math.max(b.start[0], b.end[0]) + tolerance &&
    Math.max(a.start[1], a.end[1]) >= Math.min(b.start[1], b.end[1]) - tolerance &&
    Math.min(a.start[1], a.end[1]) <= Math.max(b.start[1], b.end[1]) + tolerance
  )
}

/* 从 wall 的中心线构造带方向的米制轴，交点只写入本轮 cuts */
function createAxis<T extends WallAxisInput>(wall: T): Axis<T> | null {
  const geometry = getWallGeometry(wall)
  if (!geometry) return null
  const { length, normal } = geometry
  return { wall, length, dx: normal[1], dz: -normal[0], cuts: new Map() }
}

/* 按沿墙距离 station 查找 axis 上已有切点，多面墙共用同一接点记录 */
function existingPoint(axis: Axis, station: number) {
  for (const [distance, cut] of axis.cuts) {
    if (Math.abs(distance - station) <= tolerance) return cut
  }
}

/* station 在 axis 端部时优先使用文档中的精确坐标 */
function endpoint(axis: Axis, station: number) {
  if (station <= tolerance) return axis.wall.start
  if (station >= axis.length - tolerance) return axis.wall.end
}

/* a、b 为有限墙轴，临时轮廓可跳过未穿出墙带的短臂，正式拆分须检查每个切点 */
function intersectWalls(a: Axis, b: Axis, mode: 'outline' | 'insertion') {
  const cross = a.dx * b.dz - a.dz * b.dx
  if (Math.abs(cross) <= 1e-10) return
  const x = b.wall.start[0] - a.wall.start[0]
  const z = b.wall.start[1] - a.wall.start[1]
  const s = (x * b.dz - z * b.dx) / cross
  const t = (x * a.dz - z * a.dx) / cross
  if (s < -tolerance || s > a.length + tolerance || t < -tolerance || t > b.length + tolerance)
    return
  const endA = endpoint(a, s)
  const endB = endpoint(b, t)
  if (endA && endB) return
  /* X 接的短臂尚未穿出对方墙带时，不切断相邻接点可用的墙长 */
  if (mode === 'outline' && !endA && !endB) {
    const sine = Math.abs(cross)
    if (Math.min(s, a.length - s) * sine <= b.wall.thickness / 2) return
    if (Math.min(t, b.length - t) * sine <= a.wall.thickness / 2) return
  }
  const first = existingPoint(a, s)
  const second = existingPoint(b, t)
  const cut = first ?? second ?? { point: [a.wall.start[0] + s * a.dx, a.wall.start[1] + s * a.dz] }
  /* X 交点先于支墙被发现时，同步校正相交墙的临时坐标 */
  cut.point = endA ?? endB ?? cut.point
  if (!endA && !first) a.cuts.set(s, cut)
  if (!endB && !second) b.cuts.set(t, cut)
}

/* 沿 axis 的原始方向依序切分，相邻段共享切点的精确坐标 */
function splitAxis(axis: Axis): WallSegment[] {
  const segments: WallSegment[] = []
  let start = axis.wall.start
  for (const [, { point: end }] of [...axis.cuts].sort(
    /* a、b 按距原墙起点的距离排序 */ ([a], [b]) => a - b,
  )) {
    segments.push({ start, end })
    start = end
  }
  segments.push({ start, end: axis.wall.end })
  return segments
}

/* parts 中实际拆出的墙段应用 1 cm 下限，partial 表示扣除共墙后只剩一段也需检查 */
export function hasShortPart(parts: readonly WallSegment[], partial = false) {
  return (
    (partial || parts.length > 1) &&
    parts.some(
      /* start、end 沿用同一切点表，容纳斜交的浮点误差 */
      ({ start, end }) => Math.hypot(end[0] - start[0], end[1] - start[1]) < 0.01 - tolerance,
    )
  )
}

/* 沿矩形边 edge 合并同层 walls 覆盖区间，corners 为相邻边记录共墙精确端点 */
export function uncoveredRectangleEdge(
  edge: WallSegment,
  walls: Iterable<WallNode>,
  corners: Map<FloorPlanPoint, FloorPlanPoint>,
) {
  const { start, end } = edge
  const axis = start[0] === end[0] ? 1 : 0
  const fixed = axis === 0 ? 1 : 0
  const sign = end[axis] > start[axis] ? 1 : -1
  /* point 到当前起点在有向长轴上的米制距离 */
  const station = (point: FloorPlanPoint) => (point[axis] - start[axis]) * sign
  const length = station(end)
  const intervals = []
  for (const wall of walls) {
    if (
      Math.abs(wall.start[fixed] - start[fixed]) > tolerance ||
      Math.abs(wall.end[fixed] - start[fixed]) > tolerance
    )
      continue
    const forward = station(wall.start) < station(wall.end)
    const from = forward ? wall.start : wall.end
    const to = forward ? wall.end : wall.start
    if (station(to) <= tolerance || station(from) >= length - tolerance) continue
    if (Math.abs(station(from)) <= tolerance) corners.set(start, from)
    if (Math.abs(station(to) - length) <= tolerance) corners.set(end, to)
    intervals.push({ from, to })
  }
  if (!intervals.length) return [edge]
  intervals.sort(/* 按 a、b 进入矩形边的先后排序 */ (a, b) => station(a.from) - station(b.from))
  const gaps: WallSegment[] = []
  let cursor = start
  for (const { from, to } of intervals) {
    if (station(from) > station(cursor) + tolerance) gaps.push({ start: cursor, end: from })
    if (station(to) > station(cursor)) cursor = to
    if (station(cursor) >= length - tolerance) break
  }
  if (station(cursor) < length - tolerance) gaps.push({ start: cursor, end })
  return gaps
}

/** 对 segments 与同层直墙 walls 分段，按实际厚度 thickness 和 curveRings 复核弧端续接 */
export function planWallIntersections(
  segments: readonly WallSegment[],
  walls: Iterable<WallNode>,
  curveRings: readonly FloorPlanPolygon['outer'][] = [],
  thickness = defaultWallThickness,
) {
  const drafts = []
  for (const segment of segments) {
    const axis = createAxis({ ...segment, thickness })
    if (!axis) return { kind: 'invalid' as const, reason: '墙段尺寸无效' }
    for (const outer of curveRings) {
      if (curveEndContact(axis, outer).touches)
        return { kind: 'invalid' as const, reason: '暂不支持连接弧墙端点' }
    }
    drafts.push(axis)
  }
  const hosts: Axis<WallNode>[] = []
  for (const wall of walls) {
    let host: Axis<WallNode> | null = null
    for (const draft of drafts) {
      if (!wallRangesOverlap(draft.wall, wall)) continue
      host ??= createAxis(wall)
      if (host) intersectWalls(host, draft, 'insertion')
    }
    if (host?.cuts.size) hosts.push(host)
  }
  /* 所有墙端点都参与校正后再取坐标，避免先遍历的旧墙留有浮点偏差 */
  const splits = []
  for (const host of hosts) {
    const parts = splitAxis(host)
    if (hasShortPart(parts)) return { kind: 'invalid' as const, reason: '原墙拆分后不足 1 厘米' }
    splits.push({ wall: host.wall, segments: parts })
  }
  const insertions = []
  for (const draft of drafts) {
    const parts = splitAxis(draft)
    if (hasShortPart(parts)) return { kind: 'invalid' as const, reason: '新墙拆分后不足 1 厘米' }
    insertions.push(...parts)
  }
  return { kind: 'ready' as const, insertions, splits }
}

/* nodes 可跨层，沿墙中心分布较宽的方向扫描，避免逐对精算不相邻的墙 */
export function* wallJunctionSegments(nodes: readonly Readonly<BaseNode>[]) {
  const axes: Axis<WallNode>[] = []
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (const node of nodes) {
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = WallNodeSchema.parse(node)
    const axis = createAxis(wall)
    if (!axis) continue
    axes.push(axis)
    const x = (wall.start[0] + wall.end[0]) / 2
    const z = (wall.start[1] + wall.end[1]) / 2
    minX = Math.min(x, minX)
    minZ = Math.min(z, minZ)
    maxX = Math.max(x, maxX)
    maxZ = Math.max(z, maxZ)
  }
  const scan = maxX - minX >= maxZ - minZ ? 0 : 1
  const other = scan === 0 ? 1 : 0
  const ranges = axes.map(
    /* axis 的有限范围用于快速排除延长线交点 */
    (axis) => {
      const { start, end } = axis.wall
      return {
        axis,
        min: Math.min(start[scan], end[scan]),
        max: Math.max(start[scan], end[scan]),
        low: Math.min(start[other], end[other]),
        high: Math.max(start[other], end[other]),
      }
    },
  )
  ranges.sort(/* 按 a、b 在扫描方向的起点排序 */ (a, b) => a.min - b.min)
  for (const [i, a] of ranges.entries()) {
    for (let j = i + 1; j < ranges.length; j++) {
      const b = ranges[j]!
      if (b.min > a.max + tolerance) break
      if (b.low > a.high + tolerance || a.low > b.high + tolerance) continue
      /* 异高交汇需要分高度拉伸，单一占地裁掉高墙会让矮墙上方出现缺口 */
      if (
        a.axis.wall.parentId !== b.axis.wall.parentId ||
        a.axis.wall.height !== b.axis.wall.height
      )
        continue
      intersectWalls(a.axis, b.axis, 'outline')
    }
  }
  for (const axis of axes) {
    for (const segment of splitAxis(axis)) yield { wall: axis.wall, ...segment }
  }
}
