/** 从墙中心线派生同层端点和墙身接角轮廓，保持每面墙独立拾取
 *  墙体的斜相交的算法
 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, type FloorPlanPolygon, getSimpleRingWinding } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { getWallGeometry } from './geometry.js'
import { buildWallRing } from './plan.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import {
  buildWallCurveRing,
  getWallCurveFootprint,
  getWallCurveFrame,
  sampleWallCurveFootprint,
  type WallCurveEnds,
  type WallCurveFootprint,
} from './wall-curve.js'
import {
  type getWallCorner,
  getWallCurveCorner,
  wallJunctionSegments,
  wallJunctionTolerance,
} from './wall-junctions.js'

interface WallEnd {
  id: string
  point: FloorPlanPoint
  opposite: FloorPlanPoint
  levelId: string
  height: number
  direction: FloorPlanPoint
  length: number
  halfThickness: number
  /* 沿当前方向左侧的闭合三角区域统一求出的内角 */
  triangleCorner?: FloorPlanPoint
  continuation?: string
  ring: FloorPlanPoint[]
  bevels: Map<number, FloorPlanPoint>
  atStart: boolean
}

/* 沿端点 a、b 各自指向墙内的单位方向求两侧边线的交点，内侧最多收至墙段中点 */
function joinRightAngle(a: WallEnd, b: WallEnd) {
  const [ax, az] = a.direction
  const [bx, bz] = b.direction
  if (Math.abs(ax * bx + az * bz) > 1e-10) return false

  const [x, z] = a.point
  const alongA = Math.min(b.halfThickness, a.length / 2)
  const alongB = Math.min(a.halfThickness, b.length / 2)
  const inner: FloorPlanPoint = [x + ax * alongA + bx * alongB, z + az * alongA + bz * alongB]
  const outer: FloorPlanPoint = [
    x - ax * b.halfThickness - bx * a.halfThickness,
    z - az * b.halfThickness - bz * a.halfThickness,
  ]

  const left = ax * bz - az * bx > 0
  const corner = (left ? a : b).triangleCorner ?? inner
  setCorner(a, left, corner, outer)
  setCorner(b, !left, corner, outer)
  return true
}

const miterLimit = 10

/**
 * curve 和 links 来自同一次固定端弯曲，仅求 L 接两墙的平面轮廓
 * 两条偏移弧各自与邻墙纵边相交，端部切向只用于配对和区分近远交点
 */
export function joinWallCurveEnd(
  curve: WallCurveFootprint['curve'],
  links: NonNullable<ReturnType<typeof getWallCorner>>['links'],
) {
  const link = links[0]
  if (!link || links.length !== 1) return null
  const join = resolveCurveEnd(curve, link)
  if (!join) return null
  const curveRing = buildWallCurveRing(curve, { [link.endpoint]: join })
  return curveRing ? { curveRing, straightRing: join.straightRing } : null
}

/** curve 提供原弧，link 标识当前端和邻墙端，两个端点独立求交后才统一采样 */
function resolveCurveEnd(
  curve: WallCurveFootprint['curve'],
  link: NonNullable<ReturnType<typeof getWallCorner>>['links'][number],
) {
  if (!curve.arc) return null
  const { neighbor, endpoint, neighborEndpoint } = link
  const line = getWallGeometry(neighbor)
  if (!line) return null
  const atStart = endpoint === 'start'
  const forward = atStart ? 1 : -1
  const straightForward = neighborEndpoint === 'start' ? 1 : -1
  const { point, tangent, normal } = getWallCurveFrame(curve, atStart ? 0 : 1)!
  const { radius, sign, angle } = curve.arc
  const arcHalf = curve.chord.halfThickness
  const { halfThickness: lineHalf, length } = line
  const limit = miterLimit * Math.max(arcHalf, lineHalf)
  const [nx, nz] = line.normal
  const dx = straightForward * nz
  const dz = -straightForward * nx
  const projection = sign * (normal[0] * dx + normal[1] * dz)
  if (Math.abs(projection) <= 1e-10) return null
  const straightRing = buildWallRing(neighbor.start, neighbor.end, line)

  /** face 按弧墙原朝向区分左右面，两墙从接点向外看时左面与右面相接 */
  function intersect(face: number) {
    const lineFace = -face * forward * straightForward
    const x = lineFace * lineHalf * nx
    const z = lineFace * lineHalf * nz
    /* 以公共端为原点，偏移线代入圆方程后除以半径，避开浅弧大圆心相减 */
    const constant =
      ((lineHalf - arcHalf) * (lineHalf + arcHalf)) / radius +
      2 * sign * (face * arcHalf - x * normal[0] - z * normal[1])
    const discriminant = projection * projection - constant / radius
    if (discriminant <= (2 * wallJunctionTolerance) / radius) return null
    /* 有理化近根，另一根穿过圆心投影后才到达，已反转接缝处的出射方向 */
    const travel = constant / (projection + Math.sign(projection) * Math.sqrt(discriminant))
    if (travel >= length - wallJunctionTolerance || Math.hypot(travel, lineHalf) > limit)
      return null
    const u = x + travel * dx
    const v = z + travel * dz
    const inset = Math.atan2(
      forward * (u * tangent[0] + v * tangent[1]),
      radius - sign * (u * normal[0] + v * normal[1]),
    )
    if (inset >= angle / 2) return null
    const corner: FloorPlanPoint = [point[0] + u, point[1] + v]
    const leftIndex = neighborEndpoint === 'start' ? 3 : 2
    const rightIndex = neighborEndpoint === 'start' ? 0 : 1
    straightRing[lineFace > 0 ? leftIndex : rightIndex] = corner
    return { point: corner, inset }
  }

  const right = intersect(-1)
  const left = intersect(1)
  /* 局部交点合法时，回到楼层坐标的极薄直墙仍可能因舍入失去宽度 */
  if (!right || !left || getSimpleRingWinding(straightRing) !== 1) return null
  /* 接缝从内弧出发须指向圆外，避免在同一采样段内再次切穿内弧。径向量按中心线半径归一 */
  const inner = sign > 0 ? left.point : right.point
  const outer = sign > 0 ? right.point : left.point
  const radialX = (inner[0] - point[0]) / radius - sign * normal[0]
  const radialZ = (inner[1] - point[1]) / radius - sign * normal[1]
  if ((outer[0] - inner[0]) * radialX + (outer[1] - inner[1]) * radialZ <= 0) return null

  return { right, left, straightRing }
}

/* left 指相邻墙所在侧，inner 与 outer 对应内外角，bevel 为削角时两墙共用的分界点 */
function setCorner(
  end: WallEnd,
  left: boolean,
  inner: FloorPlanPoint,
  outer: FloorPlanPoint,
  bevel?: FloorPlanPoint,
) {
  const leftIndex = end.atStart ? 3 : 1
  const rightIndex = end.atStart ? 0 : 2
  end.ring[leftIndex] = left ? inner : outer
  end.ring[rightIndex] = left ? outer : inner
  if (bevel) end.bevels.set(end.atStart ? 3 : 1, bevel)
}

/* endKey 用 levelId 和 point 精确定位同层接点 */
function endKey(levelId: string, point: FloorPlanPoint) {
  return JSON.stringify([levelId, ...point])
}

/* group 中同向重叠的墙无法各自分配接角扇区 */
function hasOverlappingDirections(group: readonly WallEnd[]) {
  return group.some(
    /* 只比较 index 之前的方向，避免重复检查同一对端点 */
    ({ direction: [ax, az] }, index) =>
      group.slice(0, index).some(
        /* b 与当前方向同向共线时，两个墙身重叠 */
        ({ direction: [bx, bz] }) => Math.abs(ax * bz - az * bx) <= 1e-10 && ax * bx + az * bz > 0,
      ),
  )
}

/* end 的另一端也参与斜接时各用半段，自由端和共线续墙留出少量防重合间距 */
function getInsetLimit(end: WallEnd, ends: ReadonlyMap<string, WallEnd[]>) {
  const group = ends.get(endKey(end.levelId, end.opposite))
  if (group && group.length > 2 && !hasOverlappingDirections(group)) return end.length / 2
  if (group?.length === 2) {
    const [a, b] = group
    if (
      a &&
      b &&
      Math.abs(a.direction[0] * b.direction[1] - a.direction[1] * b.direction[0]) > 1e-10
    ) {
      return end.length / 2
    }
  }
  return end.length * 0.99
}

/* 求端点 a、b 的内外偏移线交点，ends 用于给另一端接缝预留长度 */
function joinObliqueWalls(a: WallEnd, b: WallEnd, ends: ReadonlyMap<string, WallEnd[]>) {
  const [ax, az] = a.direction
  const [bx, bz] = b.direction
  const cross = ax * bz - az * bx
  const sine = Math.abs(cross)
  if (sine <= 1e-10) {
    /* 对角墙移除后，贯通的两个半段在原交点共用左右分界 */
    if (!a.triangleCorner && !b.triangleCorner) {
      /* 等厚直墙在正式切点保留各自的平端，只记录反向共线的邻接，不能焊接同向重叠墙 */
      if (
        a.id === b.id ||
        a.height !== b.height ||
        a.halfThickness !== b.halfThickness ||
        ax * bx + az * bz >= 0
      )
        return false
      a.continuation = b.id
      b.continuation = a.id
      return true
    }
    const left = a.triangleCorner ?? a.ring[a.atStart ? 3 : 1]!
    const right = b.triangleCorner ?? b.ring[b.atStart ? 3 : 1]!
    setCorner(a, true, left, right, a.point)
    setCorner(b, true, right, left, a.point)
    return true
  }

  const [x, z] = a.point
  const dx = (ax * b.halfThickness + bx * a.halfThickness) / sine
  const dz = (az * b.halfThickness + bz * a.halfThickness) / sine
  const limit = miterLimit * Math.max(a.halfThickness, b.halfThickness)
  const distance = Math.hypot(dx, dz)
  if (!Number.isFinite(distance)) return false
  const travelA = dx * ax + dz * az
  const travelB = dx * bx + dz * bz
  const scale = Math.min(
    1,
    getInsetLimit(a, ends) / Math.max(0, travelA),
    getInsetLimit(b, ends) / Math.max(0, travelB),
  )
  const left = cross > 0
  const inner: FloorPlanPoint = (left ? a : b).triangleCorner ?? [x + dx * scale, z + dz * scale]
  /* 异厚钝角的外角也可能朝墙内推进，最多到墙段中点 */
  const outerScale = Math.min(
    1,
    limit / distance,
    a.length / (2 * Math.max(0, -travelA)),
    b.length / (2 * Math.max(0, -travelB)),
  )
  const outer: FloorPlanPoint = [x - dx * outerScale, z - dz * outerScale]
  if (distance <= limit || travelA < 0 || travelB < 0) {
    setCorner(a, left, inner, outer)
    setCorner(b, !left, inner, outer)
    return true
  }

  /* 保持每面墙外边沿原偏移线，按夹角方向截去超限尖端 */
  const sign = Math.sign(cross)
  const alongA = travelA * outerScale
  const alongB = travelB * outerScale
  const capA: FloorPlanPoint = [
    x + sign * az * a.halfThickness - ax * alongA,
    z - sign * ax * a.halfThickness - az * alongA,
  ]
  const capB: FloorPlanPoint = [
    x - sign * bz * b.halfThickness - bx * alongB,
    z + sign * bx * b.halfThickness - bz * alongB,
  ]
  const bevel: FloorPlanPoint = [(capA[0] + capB[0]) / 2, (capA[1] + capB[1]) / 2]
  setCorner(a, left, inner, capA, bevel)
  setCorner(b, !left, inner, capB, bevel)
  return true
}

/* loop 按逆时针沿同高墙带内侧行走，同向共线的墙段保留各自的拾取分界 */
function insetTriangle(loop: WallEnd[]) {
  const corners: WallEnd[] = []
  let previous = loop[loop.length - 1]!
  for (const end of loop) {
    const [ux, uz] = previous.direction
    const [vx, vz] = end.direction
    const turn = ux * vz - uz * vx
    if (turn < -1e-10) return
    if (turn > 1e-10) corners.push(end)
    else if (ux * vx + uz * vz < 0 || end.halfThickness !== previous.halfThickness) return
    previous = end
  }
  if (corners.length !== 3) return
  const a = corners[0]!
  const b = corners[1]!
  const c = corners[2]!
  const [x, z] = a.point
  const bx = b.point[0] - x
  const bz = b.point[1] - z
  const cx = c.point[0] - x
  const cz = c.point[1] - z
  /* 对边长度乘半墙厚作为权重，内心到三边的距离之比等于各自的墙厚之比 */
  const wa = Math.hypot(cx - bx, cz - bz) * b.halfThickness
  const wb = Math.hypot(cx, cz) * c.halfThickness
  const wc = Math.hypot(bx, bz) * a.halfThickness
  const total = wa + wb + wc
  const center: FloorPlanPoint = [x + (bx * wb + cx * wc) / total, z + (bz * wb + cz * wc) / total]
  /* 同比内缩直到偏移半墙厚，净空耗尽时所有内角共用同一点 */
  const ratio = total / (bx * cz - bz * cx)
  for (const end of loop) {
    const [px, pz] = end.point
    end.triangleCorner =
      ratio >= 1 ? center : [px + (center[0] - px) * ratio, pz + (center[1] - pz) * ratio]
  }
}

/* 从多墙交汇处出发沿左侧找闭环，独立双墙接角继续沿用原有斜接和削角 */
function resolveTriangleCorners(ends: ReadonlyMap<string, WallEnd[]>) {
  const next = new Map<WallEnd, WallEnd>()
  for (const group of ends.values()) {
    if (group.length < 2 || hasOverlappingDirections(group)) continue
    if (group.some(/* 异高交汇仍保留原墙带 */ (end) => end.height !== group[0]!.height)) continue
    /* 从来向的反向边顺时针取相邻出边，避免跨过中间的支墙 */
    for (const [i, end] of group.entries()) {
      const incoming = ends.get(endKey(end.levelId, end.opposite))!.find(
        /* 同一段的两端共享 ring，原墙 ID 可能对应多个临时段 */
        (other) => other.ring === end.ring,
      )!
      next.set(incoming, group[(i + group.length - 1) % group.length]!)
    }
  }
  for (const group of ends.values()) {
    if (group.length < 3) continue
    for (const start of group) {
      const loop: WallEnd[] = []
      let current = start
      while (next.has(current)) {
        loop.push(current)
        const outgoing = next.get(current)!
        next.delete(current)
        current = outgoing
        if (current === start) break
      }
      if (current === start && loop.length >= 3) insetTriangle(loop)
    }
  }
}

/* group 已按方向排序，ends 提供另一端的接角范围，相邻两墙共享扇区角点 */
function joinWallJunction(group: readonly WallEnd[], ends: ReadonlyMap<string, WallEnd[]>) {
  /* 同一中心线的两侧方向相反，正式拆分后与临时接点沿用相同的高度和限长保护 */
  const crossesBody = group.some(
    /* 检查当前方向与其他墙端方向是否反向共线 */
    ({ direction: [ax, az] }) =>
      group.some(
        /* 两个单位方向叉积接近零，点积为负时方向相反 */
        ({ direction: [bx, bz] }) => Math.abs(ax * bz - az * bx) <= 1e-10 && ax * bx + az * bz < 0,
      ),
  )
  if (
    crossesBody &&
    group.some(/* 对照同一接点首墙高度 */ (end) => end.height !== group[0]!.height)
  )
    return false
  if (hasOverlappingDirections(group)) return false
  const corners: FloorPlanPoint[] = []
  for (const [i, a] of group.entries()) {
    if (a.triangleCorner) {
      corners.push(a.triangleCorner)
      continue
    }
    const b = group[(i + 1) % group.length]!
    const [ax, az] = a.direction
    const [bx, bz] = b.direction
    const cross = ax * bz - az * bx
    const [x, z] = a.point
    if (Math.abs(cross) <= 1e-10) {
      /* 反向共线采用同侧墙厚的中线 */
      const thickness = (a.halfThickness + b.halfThickness) / 2
      corners.push([x - az * thickness, z + ax * thickness])
      continue
    }
    /* 相邻墙边线交点，外侧扇区使用负向交点 */
    const dx = (ax * b.halfThickness + bx * a.halfThickness) / cross
    const dz = (az * b.halfThickness + bz * a.halfThickness) / cross
    const distance = Math.hypot(dx, dz)
    if (!Number.isFinite(distance)) return false
    const scale = Math.min(
      1,
      cross < 0 ? (miterLimit * Math.max(a.halfThickness, b.halfThickness)) / distance : 1,
      getInsetLimit(a, ends) / Math.max(0, dx * ax + dz * az),
      getInsetLimit(b, ends) / Math.max(0, dx * bx + dz * bz),
    )
    /* 墙身两侧必须保持原宽，短余段无法容纳交点时保留整组原墙带 */
    if (crossesBody && scale < 1) {
      /* 临界短段旋转平移后可能略短于理论长度。只吸收坐标舍入，且不得吞掉薄墙 */
      const rounding = Math.min(
        wallJunctionTolerance,
        Math.min(a.halfThickness, b.halfThickness) * 1e-10,
        8 * Number.EPSILON * Math.max(Math.abs(x), Math.abs(z), distance),
      )
      if ((1 - scale) * distance > rounding) return false
    }
    corners.push([x + dx * scale, z + dz * scale])
  }

  for (const [i, end] of group.entries()) {
    const left = corners[i]!
    const right = corners[(i + corners.length - 1) % corners.length]!
    /* 每面墙分到两条扇区边，分界经过共同端点，墙体轮廓可独立拾取 */
    setCorner(end, true, left, right, end.point)
  }
  return true
}

/* sideEdges 记录原墙纵向边的起点索引，接角分界和削角边按封边处理 */
export interface WallFootprint extends FloorPlanPolygon {
  /** 记录本轮由同一条弧收口的墙组，供后续操作核对接型，不写入文档 */
  readonly curveWallId?: string
  /** 按精确端点记录直通邻墙，墙身临时切点和多臂接点不进入此表 */
  readonly continuations?: ReadonlyMap<string, string>
  readonly sideEdges?: readonly number[]
  /** 本轮实际参与接角的邻墙，供量测时核对是否遗漏墙身接点 */
  readonly joinedWallIds?: ReadonlySet<string>
}

/* parts 沿原墙有序，依次走右侧和反向左侧，T 接贯通侧省去往返接点的内部线 */
function joinWallSides(parts: WallEnd[]) {
  const outer: FloorPlanPoint[] = []
  const sideEdges: number[] = []
  for (const forward of [true, false]) {
    for (let i = 0; i < parts.length; i++) {
      const part = parts[forward ? i : parts.length - 1 - i]!
      const from = part.ring[forward ? 0 : 2]!
      const to = part.ring[forward ? 1 : 3]!
      if (i === 0) outer.push(from)
      else if (part.bevels.has(forward ? 3 : 1) && outer.at(-1) !== from) {
        /* 两侧扇区分界在交点相遇，保留交点两边各自的墙角 */
        outer.push(forward ? part.point : part.opposite, from)
      }
      if (outer.at(-1) !== to) {
        sideEdges.push(outer.length - 1)
        outer.push(to)
      }
      if (i === parts.length - 1) {
        const bevel = part.bevels.get(forward ? 1 : 3)
        if (bevel) outer.push(bevel)
      }
    }
  }
  return { outer, sideEdges }
}

/** corner 锁定 wall 的原接点，plans 已含主墙弧带和直墙远端接缝。两端均有效才替换整组轮廓 */
export function joinConnectedCurve(
  wall: WallNode,
  corner: Pick<
    Extract<ReturnType<typeof getWallCurveCorner>, { status: 'ready' }>,
    'links' | 'opposite'
  >,
  plans: Map<string, WallFootprint>,
) {
  const { links, opposite } = corner
  const curve = (plans.get(wall.id) as WallCurveFootprint).curve
  const main = curve.chord
  const ends: WallCurveEnds = {}
  const sides = new Map<string, WallFootprint>()
  if (opposite) {
    /* 两臂和对墙必须留有净空，内弯时最靠近对墙的位置在弧中点 */
    const far = links[0]!.fixed
    const depth =
      (far[0] - wall.start[0]) * main.normal[0] + (far[1] - wall.start[1]) * main.normal[1]
    const rise = Math.max(0, -Math.sign(depth) * curve.curveOffset)
    if (
      Math.abs(depth) - rise <= (wall.thickness + opposite.thickness) / 2 + wallJunctionTolerance ||
      main.length <=
        (links[0]!.neighbor.thickness + links[1]!.neighbor.thickness) / 2 + wallJunctionTolerance
    )
      return
  }
  for (const link of links) {
    const { neighbor, neighborEndpoint, endpoint } = link
    const join = resolveCurveEnd(curve, link)
    if (!join) return
    ends[endpoint] = join
    const outer = join.straightRing
    const previous = plans.get(neighbor.id)
    if (opposite) {
      if (previous?.outer.length !== 4 || !previous.joinedWallIds?.has(opposite.id)) return
      /* 邻墙远端继续使用同一轮直角计算的两点，不能被近端弧缝覆盖 */
      const indices = neighborEndpoint === 'start' ? [1, 2] : [0, 3]
      for (const i of indices) outer[i] = previous.outer[i]!
      if (getSimpleRingWinding(outer) !== 1) return
      const { normal } = getWallGeometry(neighbor)!
      for (const [a, b] of [
        [0, 1],
        [3, 2],
      ] as const) {
        const dx = outer[b]![0] - outer[a]![0]
        const dz = outer[b]![1] - outer[a]![1]
        if (dx * normal[1] - dz * normal[0] <= wallJunctionTolerance) return
      }
    }
    sides.set(neighbor.id, {
      outer,
      curveWallId: wall.id,
      sideEdges: [0, 2],
      joinedWallIds: new Set([wall.id, ...(previous?.joinedWallIds ?? [])]),
    })
  }
  const joined = sampleWallCurveFootprint(curve, ends)
  if (!joined) return
  plans.set(wall.id, { ...joined, curveWallId: wall.id, joinedWallIds: new Set(sides.keys()) })
  if (opposite) plans.set(opposite.id, { ...plans.get(opposite.id)!, curveWallId: wall.id })
  for (const [id, plan] of sides) plans.set(id, plan)
}

/** 从 nodes 按原 ID 派生墙带，仅让直墙进入中心线分段，随后按弧端补接缝 */
export function buildJoinedWallPlans(nodes: readonly Readonly<BaseNode>[]) {
  const plans = new Map<string, WallFootprint>()
  const curves: WallNode[] = []
  const straight = nodes.filter(
    /** node 来自已校验快照，弧墙不能按弦参与直墙分段 */
    (node) => {
      if (node.type !== WallNodeSchema.shape.type.value) return false
      const footprint = getWallCurveFootprint(node as WallNode)
      if (footprint === undefined) return true
      if (footprint) {
        plans.set(node.id, footprint)
        curves.push(node as WallNode)
      }
      return false
    },
  )
  const ends = new Map<string, WallEnd[]>()
  const parts = new Map<string, WallEnd[]>()
  const joined = new Map<string, Set<string>>()
  const continuations = new Map<string, Map<string, string>>()
  for (const { wall, start, end } of wallJunctionSegments(straight)) {
    const geometry = getWallGeometry({ start, end, thickness: wall.thickness })
    if (!geometry) continue
    const { normal, length, halfThickness } = geometry
    const ring = buildWallRing(start, end, geometry)
    const bevels = new Map<number, FloorPlanPoint>()
    for (const atStart of [true, false]) {
      const point = atStart ? start : end
      const direction: FloorPlanPoint = atStart ? [normal[1], -normal[0]] : [-normal[1], normal[0]]
      const key = endKey(wall.parentId, point)
      const group = ends.get(key) ?? []
      const entry: WallEnd = {
        id: wall.id,
        point,
        opposite: atStart ? end : start,
        levelId: wall.parentId,
        height: wall.height,
        direction,
        length,
        halfThickness,
        ring,
        bevels,
        atStart,
      }
      if (atStart) {
        const segments = parts.get(wall.id) ?? []
        segments.push(entry)
        parts.set(wall.id, segments)
      }
      group.push(entry)
      ends.set(key, group)
    }
  }

  let hasJunction = false
  for (const group of ends.values()) {
    if (group.length < 3) continue
    hasJunction = true
    group.sort(
      /* 按两条出边 a、b 的 XZ 方向角逆时针排序，闭环追踪和接角共用顺序 */
      (a, b) =>
        Math.atan2(a.direction[1], a.direction[0]) - Math.atan2(b.direction[1], b.direction[0]),
    )
  }
  if (hasJunction) resolveTriangleCorners(ends)
  for (const group of ends.values()) {
    const [a, b] = group
    if (!a || !b) continue
    if (group.length > 2) {
      if (!joinWallJunction(group, ends)) continue
    } else if (!joinRightAngle(a, b) && !joinObliqueWalls(a, b, ends)) continue
    for (const end of group) {
      if (end.continuation) {
        const links = continuations.get(end.id) ?? new Map<string, string>()
        links.set(String(end.point), end.continuation)
        continuations.set(end.id, links)
      }
      const neighbors = joined.get(end.id) ?? new Set<string>()
      for (const other of group) if (other.id !== end.id) neighbors.add(other.id)
      joined.set(end.id, neighbors)
    }
  }
  for (const [id, joinedWallIds] of joined)
    plans.set(id, {
      ...joinWallSides(parts.get(id)!),
      joinedWallIds,
      continuations: continuations.get(id),
    })
  if (curves.length) {
    const groups = new Map<string, Readonly<BaseNode>[]>()
    for (const node of nodes) {
      if (node.parentId === null) continue
      const group = groups.get(node.parentId)
      if (group) group.push(node)
      else groups.set(node.parentId, [node])
    }
    for (const wall of curves) {
      const corner = getWallCurveCorner(wall, groups, plans)
      if (corner.status === 'ready') joinConnectedCurve(wall, corner, plans)
    }
  }
  return plans
}
