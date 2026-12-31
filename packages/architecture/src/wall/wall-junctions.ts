/** 在同层直墙的有限中心线上查找接点，供独立性判定、接角轮廓和绘墙提交共用 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  cornerTurn,
  createSegmentRangeQuery,
  type FloorPlanPoint,
  type FloorPlanPolygon,
  getSimpleRingWinding,
} from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { defaultWallThickness } from './create.js'
import { getWallGeometry, type WallSegment } from './geometry.js'
import type { WallFootprint } from './joins.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCurveFootprint, getWallCurveFrame, getWallCurveGeometry, projectToWallCurve } from './wall-curve.js'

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
/* 绘墙接入的正式余段下限，直墙按轴长、弧墙按弧长计算 */
const minPartLength = 0.01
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

/** a、b 是凹闭环内不相邻的墙带，贴边或相穿都会封死净空，不能扣除普通摆放的穿透容差 */
export function wallOutlinesTouch(a: FloorPlanPolygon['outer'], b: FloorPlanPolygon['outer']) {
  /** r、s 分处 pq 两侧或贴线，按边长换算米制容差，避免旋转后微小舍入缝被当作净空 */
  function straddles(p: FloorPlanPoint, q: FloorPlanPoint, r: FloorPlanPoint, s: FloorPlanPoint) {
    const dx = q[0] - p[0]
    const dz = q[1] - p[1]
    const limit = tolerance * Math.hypot(dx, dz)
    const from = dx * (r[1] - p[1]) - dz * (r[0] - p[0])
    const to = dx * (s[1] - p[1]) - dz * (s[0] - p[0])
    return Math.min(from, to) <= limit && Math.max(from, to) >= -limit
  }
  for (const [i, p] of a.entries()) {
    const q = a[(i + 1) % a.length]!
    for (const [j, r] of b.entries()) {
      const s = b[(j + 1) % b.length]!
      if (!wallRangesOverlap({ start: p, end: q }, { start: r, end: s })) continue
      if (straddles(p, q, r, s) && straddles(r, s, p, q)) return true
    }
  }
  return false
}

/**
 * 将弧带 outer 的两个端盖投影到直墙 axis，检查轴上接点和偏心续接
 * 两个端盖共面且横向重合才算续接，单个角点擦边仍允许。borrowed 只释放与草稿共端的弧端，另一端仍须复核
 */
function curveEndContact(axis: ProjectionAxis, outer: readonly FloorPlanPoint[], borrowed?: WallNode) {
  const half = axis.wall.thickness / 2
  let start = false
  let end = false
  let touches = false
  for (const index of [0, outer.length / 2 - 1]) {
    if (borrowed && singleEnd(axis.wall, index === 0 ? borrowed.start : borrowed.end)) continue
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
  return inspectWallConnections(wall, nodesByLevel, footprints, nodesByLevel.get(wall.parentId) ?? [])
}

/** wall 对照同层 candidates 查找接点，挂载和弧带仍从完整的 nodesByLevel、footprints 读取 */
function inspectWallConnections(
  wall: WallNode,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon> | undefined,
  candidates: readonly Readonly<BaseNode>[],
) {
  /* 显式零弓高表示拉直候选，不能把旧快照的弧带当成当前形状 */
  const curved = wall.curveOffset ?? footprints?.get(wall.id)?.arcBand
  const axis = curved ? null : createAxis(wall)
  const hasAttachments = !!nodesByLevel.get(wall.id)?.length
  let startConnected = false
  let endConnected = false
  const connectedWallIds: string[] = []
  for (const node of candidates) {
    if (node.id === wall.id || node.type !== WallNodeSchema.shape.type.value) continue
    /* 楼层索引来自已校验快照，拖动时先按范围筛选，避免每帧重新解析全部墙 */
    const other = node as WallNode
    if (!axis) {
      /* 斜接缝的中点不是弧端，连接关系始终按原轴端识别，空弦不参与 */
      if (!curved) continue
      const line = other.curveOffset ? null : createAxis(other)
      const start = line ? locateWallPoint(line, wall.start).touches : !!singleEnd(other, wall.start)
      const end = line ? locateWallPoint(line, wall.end).touches : !!singleEnd(other, wall.end)
      if (start || end) connectedWallIds.push(other.id)
      startConnected ||= start
      endConnected ||= end
      continue
    }
    /* 弧身穿入由真实占用复核，端盖相接还需排除没有穿透的切向续接 */
    const footprint = footprints?.get(other.id) ?? getWallCurveFootprint(other)
    if (footprint?.arcBand) {
      const contact = curveEndContact(axis, footprint.arcBand.ends ? getWallCurveFootprint(other)!.outer : footprint.outer)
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
  const original: WallFootprint | undefined = footprints?.get(wall.id)
  return {
    connectedWallIds,
    curveWallId: original?.curveWallId,
    curveBridgeId: original?.curveBridgeId,
    /* 已接墙的弧段不能走独立移动、调厚或拖端点 */
    independent: (!!axis || !!wall.curveOffset) && !connected && !hasAttachments,
    connected,
    startConnected,
    endConnected,
    hasAttachments,
  }
}

/** point 必须与 source 的一个端点精确重合，不能把近邻或墙身落点焊成公共角 */
function singleEnd(source: WallSegment, point: FloorPlanPoint) {
  for (const key of ['start', 'end'] as const) {
    if (source[key][0] === point[0] && source[key][1] === point[1]) return key
  }
}

/** joint 为贯通轴端，dx、dz 指向背面，left 与 right 分别按自身半厚定位背角 */
function straightArmCorners(joint: FloorPlanPoint, dx: number, dz: number, left: WallNode, right: WallNode) {
  /** wall 的背角只沿法向偏移，等厚两臂共用一个点 */
  function corner(wall: WallNode): FloorPlanPoint {
    return [joint[0] + dx * wall.thickness / 2, joint[1] + dz * wall.thickness / 2]
  }
  const point = corner(left)
  const other = corner(right)
  /* 不同半厚在楼层坐标下可能落在同一点，避免给端盖插入零长边 */
  return { point, other: point[0] === other[0] && point[1] === other[1] ? point : other }
}

/** 为固定链索引 floor 内的正式墙。footprints 标出的弧带不能按空弦裁剪，仍交给端盖检查 */
export function indexWallChain(
  floor: readonly Readonly<BaseNode>[],
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
) {
  const byId = new Map<string, WallNode>()
  const lines: WallNode[] = []
  const curves: WallNode[] = []
  for (const node of floor) {
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = node as WallNode
    byId.set(wall.id, wall)
    if (wall.curveOffset || footprints.get(wall.id)?.arcBand) curves.push(wall)
    else lines.push(wall)
  }
  const query = createSegmentRangeQuery(lines)

  /** source 为链上待复核的墙，直墙保留容差内的候选，弧墙沿用全层查询 */
  function candidates(source: WallNode) {
    if (source.curveOffset || footprints.get(source.id)?.arcBand) return floor
    const nearby = query(source, tolerance)
    for (const curve of curves) nearby.push(curve)
    return nearby
  }
  return { byId, candidates }
}

/** wall 是正式主墙，nodesByLevel 与 footprints 来自同一快照，curve 区分接型，allowT 仅供固定端改弯识别正式分支 */
export function getWallCorner(
  wall: WallNode,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
  curve: 'straight' | 'single' | 'network' = 'straight',
  allowT = false,
) {
  /** source 必须同层等高，candidates 仅缩小接点查询范围，挂载仍按正式墙网判定 */
  function connections(source: WallNode, candidates = nodesByLevel.get(source.parentId) ?? []) {
    if (source.height !== wall.height) return
    if (source.curveOffset && (curve === 'straight' || (curve === 'single' && source !== wall))) return
    const relation = inspectWallConnections(source, nodesByLevel, footprints, candidates)
    if (relation.hasAttachments) return
    return relation.connectedWallIds
  }

  const ids = connections(wall)
  if (!ids || ids.length < 1 || ids.length > (allowT ? 5 : 2)) return
  const floor = nodesByLevel.get(wall.parentId)!
  /** id 来自本层连接查询，正式快照已经校验节点类型和索引 */
  function lookup(id: string) {
    return floor.find(/** node 按原墙身份匹配 */ (node) => node.id === id) as WallNode
  }

  const sourcePlan: WallFootprint | undefined = footprints.get(wall.id)
  const sectionEnd = sourcePlan?.arcSectionEnd ?? wall.arcSectionEnd
  const links = []
  for (const id of ids) {
    const neighbor = lookup(id)
    const start = singleEnd(neighbor, wall.start)
    const end = singleEnd(neighbor, wall.end)
    if (!!start === !!end) return
    const endpoint: 'start' | 'end' = start ? 'start' : 'end'
    const neighborEndpoint = (start ?? end)!
    const fixed = neighborEndpoint === 'start' ? neighbor.end : neighbor.start
    const connected = connections(neighbor)
    if (!connected || !connected.includes(wall.id) || connected.length > (ids.length >= 4 ? 5 : ids.length === 3 || sectionEnd ? 4 : 3)) return
    const farIds = connected.filter(/** other 排除当前主墙 */ (other) => other !== wall.id)
    const link = { neighbor, endpoint, neighborEndpoint, fixed, farIds, farId: farIds[0] } as const
    if (start) links.unshift(link)
    else links.push(link)
  }

  /* 两个邻居都在同一正式分段端。两段均拉直后还须由另一段标记确认，不能把普通支墙误作子段 */
  if (allowT && sectionEnd && links.length === 2 && links.every(
    /** 同端邻居须参与现有正式接缝 */ (link) =>
      link.endpoint === sectionEnd && sourcePlan?.joinedWallIds?.has(link.neighbor.id),
  )) {
    const peer = links.find(/** 另一子段可为原弧，也可已拉直 */ ({ neighbor, neighborEndpoint }) =>
      neighbor.curveOffset || neighbor.arcSectionEnd === neighborEndpoint)
    if (peer) {
      const fixed = links.flatMap(/** 只附带支墙远端收口所需的墙 */ (link) =>
        link.farIds.filter(/** 排除同端两臂 */ (id) => !ids.includes(id)).map(lookup))
      return { links, opposite: undefined, section: { endpoint: sectionEnd, fixed } }
    }
  }

  /* 共墙两端分别识别两侧直臂，四格中心另有一条反向续段。只接受已按接点拆开的正式墙 */
  if (links.length >= 4) {
    const main = getWallGeometry(wall)!
    const [nx, nz] = main.normal
    const fixed = new Set<WallNode>()
    const original: WallFootprint | undefined = footprints.get(wall.id)
    for (const { neighbor, farIds, fixed: far } of links) {
      const plan: WallFootprint | undefined = footprints.get(neighbor.id)
      if (neighbor.curveOffset || plan?.sideEdges?.length !== 2 ||
          (plan.curveWallId && plan.curveWallId !== wall.id) ||
          (!wall.curveOffset && !original?.joinedWallIds?.has(neighbor.id))) return
      for (const id of farIds) {
        /* 移除共墙后同端异厚直臂可能没有直通接缝，近端由下方弧端扇区统一重建 */
        const side = lookup(id)
        if (ids.includes(id) && !singleEnd(side, far)) continue
        if (!singleEnd(side, far) || !plan.joinedWallIds?.has(id)) return
        if (ids.includes(id)) continue
        fixed.add(side)
      }
    }
    const joints = []
    for (const endpoint of ['start', 'end'] as const) {
      const joint = wall[endpoint]
      const forward = endpoint === 'start' ? 1 : -1
      const arms = links.filter(/** link 只取当前端 */ (link) => link.endpoint === endpoint)
      if (arms.length < 2 || arms.length > 3) return
      /** link 的出射方向按弦法向区分两侧，反向续墙位于两者之间 */
      function depth(link: (typeof arms)[number]) {
        return (link.fixed[0] - joint[0]) * nx + (link.fixed[1] - joint[1]) * nz
      }
      const left = arms.find(/** 正法向一侧 */ (link) => depth(link) > tolerance)
      const right = arms.find(/** 负法向一侧 */ (link) => depth(link) < -tolerance)
      if (!left || !right) return
      const back = arms.find(/** 四格中心的同轴余段 */ (link) => link !== left && link !== right)
      if (back && (Math.abs(depth(back)) > tolerance ||
          forward * ((back.fixed[0] - joint[0]) * nz - (back.fixed[1] - joint[1]) * nx) >= 0)) return
      /** a、b 从公共端射出，按背向弧墙的扇区求两条直墙偏移线交点 */
      function sector(a: typeof arms[number], b: typeof arms[number]) {
        const first = getWallGeometry(a.neighbor)!
        const second = getWallGeometry(b.neighbor)!
        const x = (a.fixed[0] - joint[0]) / first.length
        const z = (a.fixed[1] - joint[1]) / first.length
        const u = (b.fixed[0] - joint[0]) / second.length
        const v = (b.fixed[1] - joint[1]) / second.length
        const cross = forward * (x * v - z * u)
        const h = first.halfThickness
        const k = second.halfThickness
        if (Math.abs(cross) <= 1e-10)
          return straightArmCorners(joint, -forward * z, forward * x, a.neighbor, b.neighbor)
        const point: FloorPlanPoint = [joint[0] + (x * k + u * h) / cross, joint[1] + (z * k + v * h) / cross]
        return { point, other: point }
      }
      const { point, other } = sector(left, back ?? right)
      joints.push({ endpoint, left, right, back, point, other: back ? sector(back, right).other : other })
    }
    /* 两侧远端须直接相遇或通过正式对墙闭合，四格的同轴余段还要闭合另外两个房间 */
    const [first, second] = joints
    const center = first!.back ? first! : second!
    const remaining = new Set(fixed)
    for (const key of ['left', 'right'] as const) {
      const a = first![key].fixed
      const b = second![key].fixed
      if (a[0] !== b[0] || a[1] !== b[1]) {
        const opposite = [...remaining].find(/** side 连接同侧两臂的固定端 */ (side) =>
          singleEnd(side, a) && singleEnd(side, b))
        if (!opposite) return
        remaining.delete(opposite)
      }
      if (!center.back) continue
      const point = center[key].fixed
      const outer = [...remaining].find(/** side 从中心横臂远端通往外角 */ (side) => singleEnd(side, point))
      if (!outer) return
      const corner = singleEnd(outer, point) === 'start' ? outer.end : outer.start
      remaining.delete(outer)
      const end = center.back.fixed
      const closing = [...remaining].find(/** side 将外角接回同轴余段 */ (side) =>
        singleEnd(side, corner) && singleEnd(side, end))
      if (!closing) return
      remaining.delete(closing)
    }
    if (remaining.size) return
    return { links, opposite: undefined, tee: { joints, fixed: [...fixed] } }
  }

  /* 正式分段的一端接共墙和另一段，另一端通过底边与共墙围合。两端均为分支的共墙另判 */
  if (links.length === 3) {
    const endpoint = links[1]!.endpoint
    const base = links.find(/** 底边只与主墙共用普通角 */ (link) => link.endpoint !== endpoint)
    const shared = links.find(/** 共墙远端也有两臂 */ (link) =>
      link.endpoint === endpoint && link.farIds.length === 3)
    const arm = links.find(/** 齐平时为上段，内收时为短连接段 */ (link) =>
      link.endpoint === endpoint && link.farIds.length === 2)
    if (!base || !shared || !arm || base.farIds.length !== 1 ||
        !shared.farIds.includes(arm.neighbor.id) || !arm.farIds.includes(shared.neighbor.id)) return
    const far = lookup(base.farId!)
    if (!singleEnd(far, base.fixed)) return
    const original: WallFootprint | undefined = footprints.get(wall.id)
    if (!wall.curveOffset && ids.some(/** 原直墙的三个接缝必须都能恢复 */ (id) =>
      !original?.joinedWallIds?.has(id))) return
    for (const { neighbor, farIds, fixed } of links) {
      const plan: WallFootprint | undefined = footprints.get(neighbor.id)
      if (neighbor.curveOffset || plan?.sideEdges?.length !== 2 ||
          (plan.curveWallId && plan.curveWallId !== wall.id)) return
      for (const id of farIds) {
        if (ids.includes(id)) continue
        if (!singleEnd(lookup(id), fixed) || !plan.joinedWallIds?.has(id)) return
      }
    }
    const joint = wall[endpoint]
    const main = getWallGeometry(wall)!
    /** link 的直墙从公共端向固定端出射 */
    function direction(link: { neighbor: WallNode; fixed: FloorPlanPoint }) {
      const length = getWallGeometry(link.neighbor)!.length
      return [(link.fixed[0] - joint[0]) / length, (link.fixed[1] - joint[1]) / length] as const
    }
    const [x, z] = direction(shared)
    const [u, v] = direction(arm)
    const [nx, nz] = main.normal
    const sign = endpoint === 'start' ? 1 : -1
    const cross = x * v - z * u
    const toward = -sign * (x * nx + z * nz)
    const flush = Math.abs(cross) > 1e-10
    /* 只沿正式端点检查另一侧闭环，两臂不平行时共用偏移线交点 */
    const extension = lookup(arm.farIds.find(/** 取另一侧续墙 */ (id) => id !== shared.neighbor.id)!)
    const upperEnd = singleEnd(extension, arm.fixed) === 'start' ? extension.end : extension.start
    const h = shared.neighbor.thickness / 2
    const k = arm.neighbor.thickness / 2
    const point: FloorPlanPoint | undefined = flush
      ? [joint[0] + (x * k + u * h) / Math.abs(cross), joint[1] + (z * k + v * h) / Math.abs(cross)]
      : undefined
    /* 短连接段与共墙反向共线，普通角一侧需再经过一面墙才接回共墙远端 */
    if (!shared.farIds.includes(far.id)) {
      if (!point || Math.abs(toward) > 1e-10 || sign * (x * nz - z * nx) >= 0) return
      const end = singleEnd(far, base.fixed) === 'start' ? far.end : far.start
      const fixed = [far, extension]
      const returns = shared.farIds.filter(/** 排除 T 点同端直臂 */ (id) => id !== arm.neighbor.id).map(lookup)
      for (const vertex of [end, upperEnd]) {
        const closing = returns.find(/** 两侧各自闭合到共墙远端 */ (side) => singleEnd(side, vertex))
        if (!closing || fixed.includes(closing)) return
        fixed.push(closing)
      }
      if (fixed.some(/** 固定边只提供原有直墙接缝 */ (side) =>
        side.curveOffset || side.height !== wall.height || nodesByLevel.get(side.id)?.length)) return
      const left = u * nx + v * nz > 0 ? arm : shared
      const right = left === shared ? arm : shared
      const joints = [{ endpoint, left, right, point, other: point, back: undefined }]
      return { links, opposite: undefined, tee: { joints, fixed, continuationId: shared.neighbor.id } }
    }
    if (!singleEnd(far, shared.fixed)) return
    /* 双墙角移动后弦线可以倾斜，T 点两侧仍须分居共墙两侧，或保持反向贯通 */
    if (Math.abs(toward) <= 1e-10 || (flush ? cross * toward >= 0 : u * x + v * z >= 0)) return
    /* 沿两臂的正式远端核对另一侧闭环，不按绘制顺序或工具来源猜测外墙 */
    const back = lookup(shared.farIds.find(/** 排除共端另一臂和底边对侧墙 */ (id) =>
      id !== arm.neighbor.id && id !== far.id)!)
    const topEnd = singleEnd(back, shared.fixed) === 'start' ? back.end : back.start
    const fixed = [far, back, extension]
    if (flush) {
      if (upperEnd[0] !== topEnd[0] || upperEnd[1] !== topEnd[1]) return
    } else {
      const top = floor.find(/** node 必须用两个正式端点连接上方两臂 */ (node) =>
        node.type === wall.type && singleEnd(node as WallNode, upperEnd) && singleEnd(node as WallNode, topEnd))
      if (!top) return
      fixed.push(top as WallNode)
    }
    const left = x * nx + z * nz > 0 ? shared : arm
    const right = left === shared ? arm : shared
    const directionSign = Math.sign(toward)
    const corners = point ? { point, other: point }
      : straightArmCorners(joint, z * directionSign, -x * directionSign, left.neighbor, right.neighbor)
    return { links, opposite: undefined, tee: { joints: [{ endpoint, left, right, ...corners, back: undefined }], fixed } }
  }

  /* 按主墙起点、终点排序，不能将同端分支或单侧续接解释成 U 形 */
  const [first, second] = links
  if (!first || first.endpoint === second?.endpoint) return
  /* 已有错台的短臂止于 T 点 C，长臂从 F 沿唯一续墙到 D，两端必须接入同一面共墙 CD */
  if (second && first.farIds.length + second.farIds.length === 3) {
    const [short, long] = first.farIds.length === 2 ? [first, second] : [second, first]
    const side = lookup(long.farId!)
    const from = singleEnd(side, long.fixed)
    if (!from) return
    const far = from === 'start' ? side.end : side.start
    const fixed = short.farIds.map(lookup)
    const shared = fixed.filter(
      /** source 必须以两个正式端点连接 C 和 D */ (source) => {
        const end = singleEnd(source, short.fixed)
        return end && singleEnd(source, far) === (end === 'start' ? 'end' : 'start')
      },
    )
    if (shared.length !== 1) return
    return { links, opposite: undefined, step: { shared: shared[0]!, short: short.neighbor, fixed: [...fixed, side] } }
  }
  /* 两个远端必须是同一面正式对墙的不同端点，贯通方向与闭环交给共墙规划复核 */
  if (first.farIds.length === 2 || second?.farIds.length === 2) {
    if (first.farIds.length !== 2 || second?.farIds.length !== 2) return
    const common = first.farIds.filter(/** id 必须同时连接两臂 */ (id) => second.farIds.includes(id))
    if (common.length !== 1) return
    const opposite = lookup(common[0]!)
    const from = singleEnd(opposite, first.fixed)
    const to = singleEnd(opposite, second.fixed)
    if (!from || !to || from === to) return
    return { links, opposite, forward: from === 'start', branched: true as const }
  }
  /* 三角形两臂只允许在同一精确远端互接，墙身交叉不能充当顶点 */
  if (
    second &&
    first.farId === second.neighbor.id &&
    second.farId === first.neighbor.id &&
    first.fixed[0] === second.fixed[0] &&
    first.fixed[1] === second.fixed[1]
  )
    return { links, opposite: undefined }
  if (first.farId || second?.farId) {
    if (!first.farId || !second?.farId) return
    /* 从起点侧远端沿唯一续墙走到终点侧，固定链只在准备时查找 */
    const chain: WallNode[] = []
    const seen = new Set([wall.id, ...ids])
    const ring = [wall.end, wall.start, first.fixed]
    let previous = first.neighbor.id
    let id = first.farId
    let point = first.fixed
    let index: ReturnType<typeof indexWallChain> | undefined
    while (id !== second.neighbor.id) {
      if (seen.has(id)) return
      seen.add(id)
      /* 走过四面固定墙后再建索引，避免同层其他构件让短环承担排序开销 */
      if (chain.length === 4 && floor.length > 32) index = indexWallChain(floor, footprints)
      const source = index?.byId.get(id) ?? lookup(id)
      const from = singleEnd(source, point)
      if (!from) return
      /* 这里只需区分上一面与唯一续墙，不依赖候选顺序 */
      const ends = connections(source, index?.candidates(source))
      if (ends?.length !== 2 || !ends.includes(previous)) return
      chain.push(source)
      point = from === 'start' ? source.end : source.start
      ring.push(point)
      id = ends[0] === previous ? ends[1]! : ends[0]!
      previous = source.id
    }
    if (previous !== second.farId || point[0] !== second.fixed[0] || point[1] !== second.fixed[1])
      return
    const winding = getSimpleRingWinding(ring)
    if (!winding) return
    let concave = false
    for (const [i, a] of ring.entries()) {
      const turn = cornerTurn(a, ring[(i + 1) % ring.length]!, ring[(i + 2) % ring.length]!)
      if (!turn) return
      concave ||= turn !== winding
    }
    /* 凸四边形保留原对边的净深与直角约束，凹四边形按固定链复核 */
    if (!concave && chain.length === 1) {
      const opposite = chain[0]!
      return { links, opposite, forward: singleEnd(opposite, first.fixed) === 'start' }
    }
    return { links, chain, concave, opposite: undefined }
  }
  return { links, opposite: undefined }
}

/** wall 的端点关系由 nodesByLevel 和 footprints 提供，curve 指定本次接角是否允许邻墙或对墙带弧 */
export function getWallCurveCorner(
  wall: WallNode,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
  curve: 'single' | 'network' = 'single',
) {
  const corner = getWallCorner(wall, nodesByLevel, footprints, curve, true)
  /* 外凸段的两臂止于不同接点，不能把短臂远端的 T 点当成所选墙的分支 */
  if (!corner || corner.branched || (corner.links.length === 2 && !corner.opposite && !corner.step && !corner.section))
    return { status: 'invalid' as const, reason: '弧墙需要等高、无挂载且接缝完整的墙段' }

  const { links, opposite, step, tee, section } = corner
  if (step) {
    /* GC 必须沿共墙 CD 方向续接。两臂的远端已经收口，不能借用墙身切点或覆盖其他弧墙组 */
    const short = getWallGeometry(step.short)!
    const shared = getWallGeometry(step.shared)!
    if (
      step.shared.curveOffset ||
      Math.abs(short.normal[0] * shared.normal[1] - short.normal[1] * shared.normal[0]) > 1e-10
    )
      return { status: 'invalid' as const, reason: '外凸段的连接墙必须与共墙共线' }
    for (const { neighbor, farIds } of links) {
      const plan: WallFootprint | undefined = footprints.get(neighbor.id)
      if (
        neighbor.curveOffset ||
        (plan?.curveWallId && plan.curveWallId !== wall.id) ||
        plan?.sideEdges?.length !== 2 ||
        farIds.some(/** id 是邻墙远端必须保留的接缝 */ (id) => !plan.joinedWallIds?.has(id))
      )
        return { status: 'invalid' as const, reason: '外凸段需要两面远端接缝完整的直邻墙' }
    }
  }
  const main = getWallGeometry(wall)
  const back = opposite && getWallGeometry(opposite)
  if (!main || (opposite && !back)) return { status: 'invalid' as const, reason: '墙段尺寸无效' }
  /* 沿用直墙接角的单位法向点积容差，两臂还须垂直于对墙，排除斜对边 */
  for (const { neighbor, endpoint } of links) {
    if (section || tee?.joints.some(/** 当前端单独按扇区收口 */ (joint) => joint.endpoint === endpoint)) continue
    const side = getWallGeometry(neighbor)
    if (!side) return { status: 'invalid' as const, reason: '邻墙尺寸无效' }
    const [nx, nz] = side.normal
    /* 外凸段拖角后允许斜接，沿用正式弧墙重建时的非共线检查和偏移弧求交 */
    if (curve === 'network' || step) {
      if (Math.abs(nx * main.normal[1] - nz * main.normal[0]) <= 1e-10)
        return { status: 'invalid' as const, reason: '公共角不能拉直或翻转' }
      continue
    }
    if (
      Math.abs(nx * main.normal[0] + nz * main.normal[1]) > 1e-10 ||
      (back && Math.abs(nx * back.normal[0] + nz * back.normal[1]) > 1e-10)
    )
      return { status: 'invalid' as const, reason: '当前接角无法按原端点闭合，请检查相邻墙的接缝' }
  }

  return { status: 'ready' as const, links, opposite, step, tee, section, main }
}

/** 按有限墙段 a、b 的平面范围排除不可能相接的墙对 */
export function wallRangesOverlap(a: WallSegment, b: WallSegment) {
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

/**
 * wall 为待接入的正式弧墙，points 为已命中的中心弧切点，nodesByLevel 提供直属挂载索引
 * 只规划沿原方向的区间，不分配 ID。后续接入墙须复用分段返回的公共端点
 */
export function planWallCurveSplit(
  wall: WallNode,
  points: readonly FloorPlanPoint[],
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
) {
  const curve = getWallCurveGeometry(wall, wall.curveOffset)
  if (!curve?.arc || !points.length)
    return { kind: 'invalid' as const, reason: '弧身分段需要有效弧墙和切点' }
  if (nodesByLevel.get(wall.id)?.length)
    return { kind: 'invalid' as const, reason: '暂不支持拆分带挂载的弧墙' }

  const cuts = []
  for (const point of points) {
    const hit = projectToWallCurve(curve, point)
    /* 极浅弧的空弦也可能落在距离容差内，内点须严格位于弓高所在的一侧 */
    if (!hit || hit.distance > tolerance || cornerTurn(wall.start, wall.end, point) !== -curve.arc.sign)
      return { kind: 'invalid' as const, reason: '切点不在有限中心弧上' }
    cuts.push({ station: hit.station, point: hit.point })
  }
  cuts.sort(/** a、b 的站位从原墙起点按弧长量取 */ (a, b) => a.station - b.station)
  cuts.push({ station: curve.length, point: wall.end })

  const segments = []
  const stations = [0]
  let start: FloorPlanPoint = wall.start
  let from = 0
  const { sign, radius } = curve.arc
  for (const { station, point: end } of cuts) {
    const span = station - from
    if (span < minPartLength - tolerance)
      return { kind: 'invalid' as const, reason: '弧墙拆分后每段至少 1 厘米' }
    /* 以 2sin²(θ/4) 代替 1-cos(θ/2)，短子弧也能保留非零弓高 */
    const sine = Math.sin(span / radius / 4)
    const curveOffset = sign * (radius * sine) * (2 * sine)
    const segment = { start, end, curveOffset }
    if (!getWallCurveGeometry({ ...segment, thickness: wall.thickness }, curveOffset)?.arc)
      return { kind: 'invalid' as const, reason: '分段后无法保持有效圆弧' }
    segments.push(segment)
    stations.push(station)
    start = end
    from = station
  }
  return { kind: 'ready' as const, wall, segments, stations }
}

/* parts 中实际拆出的墙段应用 1 cm 下限，partial 表示扣除共墙后只剩一段也需检查 */
export function hasShortPart(parts: readonly WallSegment[], partial = false) {
  return (
    (partial || parts.length > 1) &&
    parts.some(
      /* start、end 沿用同一切点表，容纳斜交的浮点误差 */
      ({ start, end }) => Math.hypot(end[0] - start[0], end[1] - start[1]) < minPartLength - tolerance,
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

/** 对 segments 与同层直墙 walls 分段，按实际厚度 thickness 和 curveRings 复核弧端，borrowed 仅标记借墙候选 */
export function planWallIntersections(
  segments: readonly WallSegment[],
  walls: Iterable<WallNode>,
  curveRings: readonly FloorPlanPolygon['outer'][] = [],
  thickness = defaultWallThickness,
  borrowed?: ReadonlyMap<FloorPlanPolygon['outer'], WallNode>,
) {
  const drafts = []
  for (const segment of segments) {
    const axis = createAxis({ ...segment, thickness })
    if (!axis) return { kind: 'invalid' as const, reason: '墙段尺寸无效' }
    for (const outer of curveRings) {
      if (curveEndContact(axis, outer, borrowed?.get(outer)).touches)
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

/** nodes 为各层直墙，curves 只提供真实弧端，不能让空弦参与直墙分段 */
export function* wallJunctionSegments(nodes: readonly Readonly<BaseNode>[], curves: readonly WallNode[] = []) {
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
    for (const arc of curves) {
      if (arc.parentId !== axis.wall.parentId || arc.height !== axis.wall.height) continue
      for (const point of [arc.start, arc.end]) {
        const { station, touches } = locateWallPoint(axis, point)
        if (touches && station > tolerance && station < axis.length - tolerance && !existingPoint(axis, station))
          axis.cuts.set(station, { point })
      }
    }
    for (const segment of splitAxis(axis)) yield { wall: axis.wall, ...segment }
  }
}
