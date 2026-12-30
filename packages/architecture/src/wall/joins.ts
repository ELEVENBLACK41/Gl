/** 从墙中心线派生同层端点和墙身接角轮廓，保持每面墙独立拾取
 *  墙体的斜相交的算法
 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  type FloorPlanPolygon,
  getSimpleRingWinding,
  intersectArcBand,
} from '@gl/core'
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
  wall: WallNode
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
  bevels: Map<number, FloorPlanPoint[]>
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

/** curve 提供原弧，link 标识两墙连接端，face 指定弧墙左右面，continuation 标识短段的同轴续墙 */
function intersectCurveFace(
  curve: WallCurveFootprint['curve'],
  link: {
    neighbor: Pick<WallNode, 'thickness'> & { start: FloorPlanPoint; end: FloorPlanPoint }
    endpoint: keyof WallCurveEnds
    neighborEndpoint: keyof WallCurveEnds
  },
  face: number,
  continuation = false,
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
  /* 同轴续墙按弧墙自身半厚求近交点，异厚差在同一截面收成台阶 */
  const { length } = line
  const lineHalf = continuation ? arcHalf : line.halfThickness
  const limit = miterLimit * Math.max(arcHalf, lineHalf)
  const [nx, nz] = line.normal
  const dx = straightForward * nz
  const dz = -straightForward * nx
  const projection = sign * (normal[0] * dx + normal[1] * dz)
  if (Math.abs(projection) <= 1e-10) return null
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
  if (travel >= length - wallJunctionTolerance || Math.hypot(travel, lineHalf) > limit) return null
  const u = x + travel * dx
  const v = z + travel * dz
  const inset = Math.atan2(
    forward * (u * tangent[0] + v * tangent[1]),
    radius - sign * (u * normal[0] + v * normal[1]),
  )
  if (inset >= angle / 2) return null
  const corner: FloorPlanPoint = [point[0] + u, point[1] + v]
  const difference = lineFace * (line.halfThickness - lineHalf)
  /* 远坐标下厚差可能小于一个坐标单位的舍入误差，此时不插入重合的台阶顶点 */
  const sx = corner[0] + nx * difference
  const sz = corner[1] + nz * difference
  const sidePoint: FloorPlanPoint = sx === corner[0] && sz === corner[1] ? corner : [sx, sz]
  return { point: corner, inset, lineFace, sidePoint }
}

/** curve 与 link 构成普通双墙角，两个偏移交点分别替换直邻墙的近端顶点 */
function resolveCurveEnd(
  curve: WallCurveFootprint['curve'],
  link: Parameters<typeof intersectCurveFace>[1],
) {
  const right = intersectCurveFace(curve, link, -1)
  const left = intersectCurveFace(curve, link, 1)
  if (!right || !left || !curve.arc) return null
  const { neighbor, endpoint, neighborEndpoint } = link
  const straightRing = buildWallRing(neighbor.start, neighbor.end, getWallGeometry(neighbor)!)
  const index = neighborEndpoint === 'start' ? 0 : 1
  for (const side of [right, left]) straightRing[side.lineFace > 0 ? 3 - index : index] = side.point
  if (getSimpleRingWinding(straightRing) !== 1) return null
  const { point, normal } = getWallCurveFrame(curve, endpoint === 'start' ? 0 : 1)!
  if (!isOutwardSeam({ right, left }, point, normal, curve.arc.sign, curve.arc.radius)) return null
  return { right, left, straightRing }
}

/** seam 从内弧出发须指向圆外，避免再次切穿内弧。point、normal 为原端截面，sign、radius 给出圆心方向和距离 */
function isOutwardSeam(
  { left, right }: NonNullable<WallCurveEnds['start']>,
  point: FloorPlanPoint,
  normal: FloorPlanPoint,
  sign: number,
  radius: number,
) {
  const inner = sign > 0 ? left.point : right.point
  const outer = sign > 0 ? right.point : left.point
  const radialX = (inner[0] - point[0]) / radius - sign * normal[0]
  const radialZ = (inner[1] - point[1]) / radius - sign * normal[1]
  return (outer[0] - inner[0]) * radialX + (outer[1] - inner[1]) * radialZ > 0
}

/** curve 为单墙几何，endpoint 指定公共端。保留墙自身左右面，forward 将切向转为从接点向墙内 */
function curveEndFrame(curve: WallCurveFootprint['curve'], endpoint: keyof WallCurveEnds) {
  if (!curve.arc) return null
  const forward = endpoint === 'start' ? 1 : -1
  const frame = getWallCurveFrame(curve, forward === 1 ? 0 : 1)!
  const { sign, radius, angle } = curve.arc
  return {
    ...frame,
    forward,
    radius,
    sign,
    angle,
    curvature: sign / radius,
    half: curve.chord.halfThickness,
  }
}

/** a、b 为共端弧线的局部截面，按出射方向比较切线和有向曲率，避免浅弧的大圆心相减 */
function sameCircle(a: NonNullable<ReturnType<typeof curveEndFrame>>, b: NonNullable<ReturnType<typeof curveEndFrame>>) {
  const pairing = -a.forward * b.forward
  return a.sign * b.sign === pairing &&
    Math.hypot(a.normal[0] - pairing * b.normal[0], a.normal[1] - pairing * b.normal[1]) <= 1e-8 &&
    Math.abs(a.radius - b.radius) <= 1e-8 * Math.max(a.radius, b.radius)
}

/** first 和 second 来自同一正式接点，at、other 指明两段各自的连接端，合并与接角共用同圆判定 */
export function isWallCurveContinuation(first: WallNode, at: keyof WallCurveEnds, second: WallNode, other: keyof WallCurveEnds) {
  const a = getWallCurveFootprint(first)
  const b = getWallCurveFootprint(second)
  return !!a && !!b && sameCircle(curveEndFrame(a.curve, at)!, curveEndFrame(b.curve, other)!)
}

/** first、second 在指定端点 firstEnd、secondEnd 相接。同圆续段使用径向端盖，异厚时各自保留台阶 */
function arcSeam(
  first: WallCurveFootprint['curve'], firstEnd: keyof WallCurveEnds,
  second: WallCurveFootprint['curve'], secondEnd: keyof WallCurveEnds,
) {
  const a = curveEndFrame(first, firstEnd)!
  const b = curveEndFrame(second, secondEnd)!
  if (!sameCircle(a, b)) return joinWallCurvePair(first, firstEnd, second, secondEnd)
  /** frame 为当前段原端截面，左右端点始终按本段方向排列 */
  function radial(frame: typeof a) {
    const [x, z] = frame.point
    const dx = frame.normal[0] * frame.half
    const dz = frame.normal[1] * frame.half
    return {
      left: { point: [x + dx, z + dz] as const, inset: 0 },
      right: { point: [x - dx, z - dz] as const, inset: 0 },
    }
  }
  return { first: radial(a), second: radial(b) }
}

/**
 * first、second 为相邻弧墙，firstEnd、secondEnd 指定精确重合的端点
 * 仅求局部接角，返回两墙可独立采样的端部约束，远端与其他构件的碰撞由墙网判定
 */
export function joinWallCurvePair(
  first: WallCurveFootprint['curve'],
  firstEnd: keyof WallCurveEnds,
  second: WallCurveFootprint['curve'],
  secondEnd: keyof WallCurveEnds,
) {
  const a = curveEndFrame(first, firstEnd)
  const b = curveEndFrame(second, secondEnd)
  if (!a || !b || a.point[0] !== b.point[0] || a.point[1] !== b.point[1]) return null
  const [ax, az] = a.normal
  const [bx, bz] = b.normal
  const det = ax * bz - az * bx
  if (Math.abs(det) <= 1e-10) return null
  const pairing = -a.forward * b.forward
  const limit = miterLimit * Math.max(a.half, b.half)
  const vx = (a.curvature * bz - b.curvature * az) / det
  const vz = (b.curvature * ax - a.curvature * bx) / det
  const tangentLimit = (2 * wallJunctionTolerance * Math.hypot(vx, vz)) / Math.abs(det)

  /** face 为第一面墙的左右侧。从公共端向外看，左面接另一墙的右面 */
  const intersect = (face: number) => {
    /* 公共端作原点，令 q = |p|²/2。偏移圆满足 n·p = face*h + k*(q - h²/2)
     * 联立得到 p = (x,z) + q*(vx,vz)，避免浅弧的大圆心和大半径相减 */
    const da = a.half * (face - (a.curvature * a.half) / 2)
    const db = b.half * (face * pairing - (b.curvature * b.half) / 2)
    const x = (da * bz - db * az) / det
    const z = (db * ax - da * bx) / det
    const linear = 1 - (x * vx + z * vz)
    const squared = x * x + z * z
    const discriminant = linear * linear - squared * (vx * vx + vz * vz)
    /* 判别式等于两偏移圆交点处的径向叉积平方除以原端径向叉积平方
     * 相切附近按两偏移半径与中心距换算米制容差，只取保留原端朝向的近根 */
    const radiusScale =
      (1 - face * a.curvature * a.half) * (1 - face * pairing * b.curvature * b.half)
    if (linear <= 0 || discriminant <= tangentLimit * radiusScale) return null
    const q = squared / (linear + Math.sqrt(discriminant))
    const u = x + q * vx
    const v = z + q * vz
    if (Math.hypot(u, v) > limit) return null
    const point: FloorPlanPoint = [a.point[0] + u, a.point[1] + v]

    /** end 按各自出射方向量取退让角，负角表示沿偏移弧延伸 */
    function side(end: NonNullable<typeof a>) {
      const inset = Math.atan2(
        end.forward * (u * end.tangent[0] + v * end.tangent[1]),
        end.radius - end.sign * (u * end.normal[0] + v * end.normal[1]),
      )
      return { point, inset }
    }

    return { first: side(a), second: side(b) }
  }

  const right = intersect(-1)
  const left = intersect(1)
  if (!right || !left) return null
  const firstJoin = { right: right.first, left: left.first }
  const secondJoin =
    pairing > 0
      ? { right: right.second, left: left.second }
      : { right: left.second, left: right.second }
  for (const [end, join] of [
    [a, firstJoin],
    [b, secondJoin],
  ] as const) {
    if (Math.max(join.left.inset, join.right.inset) >= end.angle / 2) return null
    if (!isOutwardSeam(join, end.point, end.normal, end.sign, end.radius)) return null
  }
  return { first: firstJoin, second: secondJoin }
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
  if (bevel) end.bevels.set(end.atStart ? 3 : 1, [bevel])
}

/** endKey 用 levelId 和 point 精确定位同层接点 */
export function endKey(levelId: string, point: FloorPlanPoint) {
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
      /* 反向共线的正式段保留各自平端，异厚时两侧形成台阶，只有恢复等厚才可按直通段推移与合并 */
      if (
        a.id === b.id ||
        a.height !== b.height ||
        ax * bx + az * bz >= 0
      )
        return false
      if (a.halfThickness !== b.halfThickness) return true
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

/** loop 按逆时针沿同高墙带内侧行走，ends 区分普通切缝与有支墙的分界 */
function insetTriangle(loop: WallEnd[], ends: ReadonlyMap<string, WallEnd[]>) {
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
  if (ratio >= 1 || loop.length === 3) return
  /* 普通切点垂直于原轴，三角顶点和支墙仍用原内缩角。任一内边倒向时整圈回退，禁止切进接角 */
  const flat = new Set(loop.filter(/** 只释放无第三臂的共线端盖 */ (end) =>
    !corners.includes(end) && ends.get(endKey(end.levelId, end.point))!.length === 2))
  for (const [i, end] of loop.entries()) {
    const next = loop[(i + 1) % loop.length]!
    if (!flat.has(end) && !flat.has(next)) continue
    const from = flat.has(end) ? end.point : end.triangleCorner!
    const to = flat.has(next) ? next.point : next.triangleCorner!
    if ((to[0] - from[0]) * end.direction[0] + (to[1] - from[1]) * end.direction[1] <= wallJunctionTolerance) return
  }
  for (const end of flat) delete end.triangleCorner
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
      if (current === start && loop.length >= 3) insetTriangle(loop, ends)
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
  const corners: (FloorPlanPoint | undefined)[] = []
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
      /* 等厚时共用同一顶点以合并贯通侧，异厚时保留各自平端，在接点形成台阶 */
      corners.push(a.halfThickness === b.halfThickness
        ? [x - az * a.halfThickness, z + ax * a.halfThickness]
        : undefined)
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
    const left = corners[i] ?? end.ring[end.atStart ? 3 : 1]!
    const right = corners[(i + corners.length - 1) % corners.length] ?? end.ring[end.atStart ? 0 : 2]!
    /* 每面墙分到两条扇区边，分界经过共同端点，墙体轮廓可独立拾取 */
    setCorner(end, true, left, right, end.point)
  }
  return true
}

/* sideEdges 记录原墙纵向边的起点索引，接角分界和削角边按封边处理 */
export interface WallFootprint extends FloorPlanPolygon {
  /** 多弧墙组使用组内最小弧墙 ID 标识，供后续操作核对接型，不写入文档 */
  readonly curveWallId?: string
  /** 本次实际收口的子段端点，旧文件首次编辑时由同圆接角派生 */
  readonly arcSectionEnd?: keyof WallCurveEnds
  /** 带弓高的短连接段参与收口时，保护原 ID 不被回齐或跨点操作删除 */
  readonly curveBridgeId?: string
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
        outer.push(...part.bevels.get(forward ? 3 : 1)!, from)
      }
      if (outer.at(-1) !== to) {
        sideEdges.push(outer.length - 1)
        outer.push(to)
      }
      if (i === parts.length - 1) {
        const bevel = part.bevels.get(forward ? 1 : 3)
        if (bevel) outer.push(...bevel)
      }
    }
  }
  return { outer, sideEdges }
}

/**
 * a、b 是同一闭环已收口的对边。采样折线会漏掉弧身切点，沿公共法线检查 a 的真实外弧
 * 两圆相切时法线经过两个圆心，直弧相切时法线垂直于直墙。内切时由较小的圆检查外弧
 */
function outerArcTouchesOpposite(a: WallFootprint, b: WallFootprint) {
  const band = a.arcBand
  if (!band?.ends) return false
  const { midpoint, tangent, sweep, radius, halfWidth, ends } = band
  const sign = Math.sign(sweep)
  const [tx, tz] = tangent
  const [nx, nz] = [-sign * tz, sign * tx]
  const peer = b.arcBand
  const [p, q] = b.outer
  const center = (a as WallCurveFootprint).curve.arc!.center
  const other = peer && (b as WallCurveFootprint).curve.arc!.center
  const dx = other ? other[0] - center[0] : p![1] - q![1]
  const dz = other ? other[1] - center[1] : q![0] - p![0]
  const along = dx * tx + dz * tz
  const outward = -(dx * nx + dz * nz)
  for (const direction of [1, -1]) {
    const angle = Math.atan2(direction * along, direction * outward)
    if (angle < -ends[0].outer || angle > ends[1].outer) continue
    /* 从弧中点重建外弧点，避免浅弧用大圆心减大半径 */
    const u = (radius + halfWidth) * Math.sin(angle)
    const v = 2 * (radius + halfWidth) * Math.sin(angle / 2) ** 2 - halfWidth
    const x = midpoint[0] + tx * u + nx * v
    const z = midpoint[1] + tz * u + nz * v
    if (peer) {
      /* 竖直投影复用有限弧带的内外半径和斜端盖判定 */
      if (intersectArcBand(peer, 1, [x, 2, z], [0, -1, 0], wallJunctionTolerance) !== null)
        return true
    } else if (
      b.outer.every(
        /** 直墙逆时针轮廓的四条边共同限定实际墙带 */ ([ax, az], i) => {
          const [bx, bz] = b.outer[(i + 1) % b.outer.length]!
          return (
            (bx - ax) * (z - az) - (bz - az) * (x - ax) >=
            -wallJunctionTolerance * Math.hypot(bx - ax, bz - az)
          )
        },
      )
    )
      return true
  }
  return false
}

/** wall 的直墙轮廓 outline 收口后须保持简单环，两条纵边沿原方向均有正净长 */
function hasValidArmOutline(
  wall: WallNode,
  { outer, sideEdges }: { outer: readonly FloorPlanPoint[]; sideEdges: readonly number[] },
) {
  if (getSimpleRingWinding(outer) !== 1) return false
  const { normal } = getWallGeometry(wall)!
  const left = sideEdges[1]!
  for (const [a, b] of [[0, 1], [left + 1, left]] as const) {
    const dx = outer[b]![0] - outer[a]![0]
    const dz = outer[b]![1] - outer[a]![1]
    if (dx * normal[1] - dz * normal[0] <= wallJunctionTolerance) return false
  }
  return true
}

/** corner 锁定 wall 的原接点，plans 已含主墙弧带和直墙远端接缝。两端均有效才替换整组轮廓 */
export function joinConnectedCurve(
  wall: WallNode,
  corner: Pick<
    Extract<ReturnType<typeof getWallCurveCorner>, { status: 'ready' }>,
    'links' | 'opposite' | 'step' | 'tee'
  >,
  plans: Map<string, WallFootprint>,
) {
  const { links, opposite, step, tee } = corner
  const members = [wall, ...links.map(/** 两臂按主墙起终点排序 */ (link) => link.neighbor)]
  if (opposite) members.push(opposite)
  const arcs = new Map<string, { curve: WallCurveFootprint['curve']; ends: WallCurveEnds }>()
  const sides = new Map<string, { outer: FloorPlanPoint[]; sideEdges: readonly number[] }>()
  const neighbors = new Map<string, Set<string>>()
  /* 预览从当前选中墙发起，仍须与正式墙网使用相同的最小弧墙 ID */
  let curveWallId = wall.id
  for (const node of members) {
    neighbors.set(node.id, new Set())
    if (node.curveOffset) {
      if (node.id < curveWallId) curveWallId = node.id
      /* 文件中的单弧可能因采样预算或渲染精度没有可用轮廓，交给节点校验报错 */
      const plan = plans.get(node.id)
      if (!plan?.arcBand) return
      arcs.set(node.id, { curve: (plan as WallCurveFootprint).curve, ends: {} })
    }
  }

  /** node 和 peer 在端点 at、other 相接，每对墙只求交一次，直直角保留原墙网结果 */
  function connect(
    node: WallNode,
    at: keyof WallCurveEnds,
    peer: WallNode,
    other: keyof WallCurveEnds,
  ): boolean {
    const a = arcs.get(node.id)
    const b = arcs.get(peer.id)
    if (!a) {
      if (b) return connect(peer, other, node, at)
      if (!plans.get(node.id)?.joinedWallIds?.has(peer.id)) return false
    } else if (b) {
      const pair = arcSeam(a.curve, at, b.curve, other)
      if (!pair) return false
      a.ends[at] = pair.first
      b.ends[other] = pair.second
    } else {
      const join = resolveCurveEnd(a.curve, {
        neighbor: peer,
        endpoint: at,
        neighborEndpoint: other,
      })
      if (!join) return false
      a.ends[at] = join
      /* 直臂可能两端都接弧，逐端覆盖，保留另一端已算出的接缝 */
      const previous = plans.get(peer.id)
      const side = sides.get(peer.id) ?? {
        outer: [...(previous?.outer ?? join.straightRing)],
        sideEdges: previous?.sideEdges ?? [0, 2],
      }
      /* 远端 T 接多一个分界顶点，沿两条纵边分别找近端，保留另一端的全部顶点 */
      const left = side.sideEdges[1]!
      if (!step && !tee && side.outer.length !== 4) return false
      const index = other === 'start' ? 0 : 1
      side.outer[index] = join.straightRing[index]!
      side.outer[left + 1 - index] = join.straightRing[3 - index]!
      sides.set(peer.id, side)
    }
    neighbors.get(node.id)!.add(peer.id)
    neighbors.get(peer.id)!.add(node.id)
    return true
  }

  const pairs = opposite
    ? ([
        [wall, opposite],
        [members[1]!, members[2]!],
      ] as const)
    : []
  if (opposite) {
    /* 两对相对墙分别按弦法向计算内弯占用，外弯不抵消另一侧的内弯 */
    for (const [a, b] of pairs) {
      const { normal } = getWallGeometry(a)!
      const depth = (b.start[0] - a.start[0]) * normal[0] + (b.start[1] - a.start[1]) * normal[1]
      const back = getWallGeometry(b)!.normal
      /* 拖角后非平行对边没有统一净深，按收口后的实际占用复核 */
      if (Math.abs(normal[0] * back[1] - normal[1] * back[0]) > 1e-10) continue
      const direction = Math.sign(normal[0] * back[0] + normal[1] * back[1])
      const rise = Math.max(0, -Math.sign(depth) * (a.curveOffset ?? 0))
      const reverseRise = Math.max(0, Math.sign(depth) * direction * (b.curveOffset ?? 0))
      if (
        Math.abs(depth) - rise - reverseRise <=
        (a.thickness + b.thickness) / 2 + wallJunctionTolerance
      )
        return
    }
  }
  for (const joint of tee?.joints ?? []) {
    const arc = arcs.get(wall.id)!
    const { curve } = arc
    const left = intersectCurveFace(curve, joint.left, 1, joint.left.neighbor.id === tee?.continuationId)
    const right = intersectCurveFace(curve, joint.right, -1, joint.right.neighbor.id === tee?.continuationId)
    if (!left || !right || !curve.arc) return
    const { point, normal } = getWallCurveFrame(curve, joint.endpoint === 'start' ? 0 : 1)!
    /* 双端分支按真实弧端切向复核出射顺序，不能让弧越过任一直臂 */
    if (tee?.joints.length === 2) {
      for (const [arm, sign] of [[joint.left, 1], [joint.right, -1]] as const) {
        const projection = (arm.fixed[0] - point[0]) * normal[0] + (arm.fixed[1] - point[1]) * normal[1]
        if (sign * projection <= wallJunctionTolerance) return
      }
    }
    if (!isOutwardSeam({ left, right }, point, normal, curve.arc.sign, curve.arc.radius)) return
    arc.ends[joint.endpoint] = { left, right }
    /* 两直臂在弧端封边的中点分界，弧墙仍只有一个真实端盖，拾取与碰撞无需额外补片 */
    const middle: FloorPlanPoint = [
      (left.point[0] + right.point[0]) / 2,
      (left.point[1] + right.point[1]) / 2,
    ]
    /** link 指向直臂，a、b 为右、左面角点，step 从本臂角点 at 接到台阶另一端 to */
    function closeArm(
      link: typeof joint.left,
      a: FloorPlanPoint,
      b: FloorPlanPoint,
      step?: { at: FloorPlanPoint; to: FloorPlanPoint },
    ) {
      const id = link.neighbor.id
      const original = plans.get(id)!
      const edge = original.sideEdges![1]!
      /* 弧端中点可能偏离轴端，两臂从薄墙背角到中点共用接缝，厚墙独自补齐台阶 */
      const start = link.neighborEndpoint === 'start'
      const cap = [middle]
      if (step) {
        if ((start ? b : a) === step.at) cap.unshift(step.to)
        else cap.push(step.to)
      }
      const outer = start
        ? [a, ...original.outer.slice(1, edge + 1), b, ...cap]
        : [original.outer[0]!, a, ...cap, b, ...original.outer.slice(edge + 1)]
      sides.set(id, { outer, sideEdges: [0, start ? edge : 2 + cap.length] })
      neighbors.get(id)!.add(wall.id)
      neighbors.get(wall.id)!.add(id)
    }
    const seam = !joint.back && joint.point !== joint.other
      ? (joint.left.neighbor.thickness < joint.right.neighbor.thickness ? joint.point : joint.other)
      : undefined
    for (const [link, hit, point] of [
      [joint.left, left, joint.point],
      [joint.right, right, joint.other],
    ] as const) {
      const a = hit.lineFace < 0 ? hit.sidePoint : point
      const b = hit.lineFace > 0 ? hit.sidePoint : point
      /* 短段与续墙在弧侧形成台阶，普通 T 接只在两直臂的背面补台阶 */
      const step = hit.sidePoint !== hit.point
        ? { at: hit.sidePoint, to: hit.point }
        : seam && seam !== point ? { at: point, to: seam } : undefined
      closeArm(link, a, b, step)
    }
    if (joint.back) {
      const reverse = joint.back.neighborEndpoint !== joint.endpoint
      closeArm(joint.back, reverse ? joint.other : joint.point, reverse ? joint.point : joint.other)
    }
  }
  for (const { neighbor, endpoint, neighborEndpoint, fixed, farIds } of links) {
    if (!tee?.joints.some(/** 分支已整组收口 */ (joint) => joint.endpoint === endpoint) &&
        !connect(wall, endpoint, neighbor, neighborEndpoint)) return
    if (step || tee) {
      for (const id of farIds) neighbors.get(neighbor.id)!.add(id)
    }
    if (!opposite) continue
    const farEnd = neighborEndpoint === 'start' ? 'end' : 'start'
    const backEnd =
      fixed[0] === opposite.start[0] && fixed[1] === opposite.start[1] ? 'start' : 'end'
    if (!connect(neighbor, farEnd, opposite, backEnd)) return
  }

  const joined = new Map<string, WallFootprint>()
  for (const node of members) {
    const arc = arcs.get(node.id)
    const side = sides.get(node.id)
    if (side && !hasValidArmOutline(node, side)) return
    const plan = arc ? sampleWallCurveFootprint(arc.curve, arc.ends) : (side ?? plans.get(node.id))
    if (!plan) return
    joined.set(node.id, {
      ...plan, curveWallId, joinedWallIds: neighbors.get(node.id)!,
      ...(tee?.continuationId ? { curveBridgeId: wall.id } : {}),
    })
  }
  for (const [a, b] of pairs) {
    const first = joined.get(a.id)!
    const second = joined.get(b.id)!
    if (outerArcTouchesOpposite(first, second) || outerArcTouchesOpposite(second, first)) return
  }
  /* 共墙两侧都要保留正净空，恰好相切时常规穿透检测不会报错 */
  if (tee?.joints.length === 2) {
    for (const side of tee.fixed) {
      const plan = plans.get(side.id)
      if (plan && outerArcTouchesOpposite(joined.get(wall.id)!, plan)) return
    }
  }
  for (const [id, plan] of joined) plans.set(id, plan)
}

type ArcEnd = { wall: WallNode; endpoint: keyof WallCurveEnds }
type SectionFrame = Pick<NonNullable<ReturnType<typeof curveEndFrame>>, 'forward' | 'half' | 'normal' | 'curvature'>

/** 背面异厚时沿角平分线分开收口。frame 为子段端部，face 指向支墙，axis 从公共点 origin 指向背面 */
function sectionBack(frame: SectionFrame, face: number, axis: FloorPlanPoint, origin: FloorPlanPoint) {
  const { normal, half, curvature, forward } = frame
  const projection = -face * (axis[0] * normal[0] + axis[1] * normal[1])
  const k = -face * curvature
  /* 将角平分线代入偏移圆，取靠近原接点的根。直墙曲率为零时退化为偏移线求交 */
  const constant = half * (2 - k * half)
  const discriminant = projection * projection - k * constant
  if (projection <= 0 || discriminant <= 0) return
  const distance = constant / (projection + Math.sqrt(discriminant))
  if (distance > miterLimit * half) return
  const x = axis[0] * distance
  const z = axis[1] * distance
  const point: FloorPlanPoint = [origin[0] + x, origin[1] + z]
  const inset = Math.atan2(
    forward * Math.abs(curvature) * (x * normal[1] - z * normal[0]),
    1 - curvature * (x * normal[0] + z * normal[1]),
  )
  return { point, inset }
}

/** first 是弧段，second 为另一子段，arm 是接入直墙。整组收口后写 plans，sections 保留支墙端约束供另一端续接 */
function joinSplitCurve(first: ArcEnd, second: ArcEnd, arm: WallEnd, plans: Map<string, WallFootprint>, sections: Map<string, WallCurveEnds>) {
  const left = first.wall
  const right = second.wall
  if (left.height !== arm.height || right.height !== arm.height) return
  const original = plans.get(arm.id)
  const one = plans.get(left.id)!
  const two = plans.get(right.id)
  if (original?.curveWallId || one.curveWallId || two?.curveWallId) return
  const firstCurve = (one as WallCurveFootprint).curve
  const secondCurve = right.curveOffset ? (two as WallCurveFootprint).curve : undefined
  const a = curveEndFrame(firstCurve, first.endpoint)!
  const arc = secondCurve && curveEndFrame(secondCurve, second.endpoint)
  const b = arc ?? {
    forward: second.endpoint === 'start' ? 1 : -1,
    normal: getWallGeometry(right)!.normal, curvature: 0, half: right.thickness / 2,
  }
  const edited = left.arcSectionEnd === first.endpoint || right.arcSectionEnd === second.endpoint
  const pairing = -a.forward * b.forward
  const equal = left.thickness === right.thickness
  /* 旧文件没有分段端标记，仅按同圆等厚识别。续编后重新核对出射方向，不能跨过支墙 */
  const tangent = Math.hypot(a.normal[0] - pairing * b.normal[0], a.normal[1] - pairing * b.normal[1]) <= 1e-8
  const continuous = arc && sameCircle(a, arc) && a.angle + arc.angle <= Math.PI + 1e-8
  if (!edited && (!continuous || !equal)) return
  const neighborEndpoint = arm.atStart ? 'start' : 'end'
  const [dx, dz] = arm.direction
  const side = Math.sign(a.normal[0] * dx + a.normal[1] * dz)
  const other = side * pairing
  if (!side || other * (b.normal[0] * dx + b.normal[1] * dz) <= 1e-10) return

  /** 等厚时取真实背面交点，异厚时两个背角间由支墙端盖补齐台阶 */
  function backs() {
    if (equal && !tangent) {
      if (secondCurve) {
        const pair = joinWallCurvePair(firstCurve, first.endpoint, secondCurve, second.endpoint)
        if (!pair) return
        return [side > 0 ? pair.first.right : pair.first.left,
          other > 0 ? pair.second.right : pair.second.left] as const
      }
      const hit = intersectCurveFace(firstCurve, {
        neighbor: right, endpoint: first.endpoint, neighborEndpoint: second.endpoint,
      }, -side)
      if (hit) return [hit, hit] as const
      return
    }
    const nx = -side * a.normal[0] - other * b.normal[0]
    const nz = -side * a.normal[1] - other * b.normal[1]
    const length = Math.hypot(nx, nz)
    const axis: FloorPlanPoint = [nx / length, nz / length]
    if (equal) {
      const tip: FloorPlanPoint = [arm.point[0] + a.half * axis[0], arm.point[1] + a.half * axis[1]]
      const back = { point: tip, inset: 0 }
      return [back, back] as const
    }
    const firstBack = sectionBack(a, side, axis, arm.point)
    const secondBack = sectionBack(b, other, axis, arm.point)
    if (firstBack && secondBack) return [firstBack, secondBack] as const
  }
  const ends = backs()
  if (!ends) return
  /** curve 与 endpoint 指定子弧及接入端，frame 提供截面，face 朝向支墙，back 为背角 */
  function trim(
    curve: WallCurveFootprint['curve'],
    endpoint: keyof WallCurveEnds,
    frame: typeof a,
    face: number,
    back: NonNullable<WallCurveEnds['start']>['left'],
  ) {
    const hit = intersectCurveFace(curve, { neighbor: arm.wall, endpoint, neighborEndpoint }, face)
    if (!hit || back.inset >= frame.angle / 2) return
    const seam = face > 0 ? { left: hit, right: back } : { left: back, right: hit }
    if (!isOutwardSeam(seam, arm.point, frame.normal, frame.sign, frame.radius)) return
    const plan = sampleWallCurveFootprint(curve, { [endpoint]: seam })
    if (plan) return { plan, hit, seam }
  }
  const firstPart = trim(firstCurve, first.endpoint, a, side, ends[0])
  if (!firstPart) return
  const index = arm.atStart ? 0 : 1
  /** 拉直的子段与支墙共享朝内的直直交点，背面改接另一子弧 */
  function straightPart() {
    const lineFace = -other * b.forward * (arm.atStart ? 1 : -1)
    const point = arm.ring[lineFace > 0 ? 3 - index : index]!
    /* 直段远端可能还有切口或斜接，只替换靠分段端的封边 */
    if (!two || two.sideEdges?.length !== 2) return
    const edge = two.sideEdges[1]!
    const front = other > 0 ? ends![1].point : point
    const back = other > 0 ? point : ends![1].point
    const start = second.endpoint === 'start'
    const outer = start
      ? [front, ...two.outer.slice(1, edge + 1), back]
      : [two.outer[0]!, front, back, ...two.outer.slice(edge + 1)]
    const plan = { outer, sideEdges: [0, start ? edge : 2] }
    if (hasValidArmOutline(right, plan)) return { plan, hit: { point, lineFace } }
  }
  const secondPart = secondCurve && arc
    ? trim(secondCurve, second.endpoint, arc, other, ends[1])
    : straightPart()
  if (!secondPart) return

  const part = { ...arm, ring: [...arm.ring], bevels: new Map(arm.bevels) }
  for (const { hit } of [firstPart, secondPart])
    part.ring[hit.lineFace > 0 ? 3 - index : index] = hit.point
  const order = arm.atStart === (firstPart.hit.lineFace > 0) ? 0 : 1
  const tip = ends[order].point
  const next = ends[1 - order]!.point
  part.bevels.set(arm.atStart ? 3 : 1, [tip])
  const outline = joinWallSides([part])
  if (tip[0] !== next[0] || tip[1] !== next[1]) {
    if (arm.atStart) outline.outer.push(next)
    else {
      outline.outer.splice(3, 0, next)
      outline.sideEdges[1] = 4
    }
  }
  if (!hasValidArmOutline(arm.wall, outline)) return
  sections.set(left.id, { [first.endpoint]: firstPart.seam })
  if ('seam' in secondPart) sections.set(right.id, { [second.endpoint]: secondPart.seam })
  const curveWallId = left.id
  const neighbors = new Set(original?.joinedWallIds)
  neighbors.add(left.id)
  neighbors.add(right.id)
  plans.set(arm.id, { ...original, ...outline, curveWallId, joinedWallIds: neighbors })
  plans.set(left.id, { ...firstPart.plan, curveWallId, arcSectionEnd: first.endpoint, joinedWallIds: new Set([right.id, arm.id]) })
  const adjacent = new Set(two?.joinedWallIds)
  adjacent.add(left.id)
  adjacent.add(arm.id)
  plans.set(right.id, { ...two, ...secondPart.plan, curveWallId, arcSectionEnd: second.endpoint, joinedWallIds: adjacent })
}

/**
 * wall 是没有专用整组接型的弧墙。按真实端点从 ends、arcs 取入射臂，复用直弧和双弧求交
 * 两端都成立后再写 plans，parts 按原墙顺序拼回临时分段，section 固定已求得的支墙端
 */
function joinNetworkCurve(
  wall: WallNode,
  ends: ReadonlyMap<string, WallEnd[]>,
  arcs: ReadonlyMap<string, ArcEnd[]>,
  parts: ReadonlyMap<string, WallEnd[]>,
  plans: Map<string, WallFootprint>,
  section?: WallCurveEnds,
) {
  const original = plans.get(wall.id)!
  const { curve } = original as WallCurveFootprint
  if (!curve.arc) return
  const caps: WallCurveEnds = { ...section }
  const ids = new Set(original.joinedWallIds)
  const updates: {
    arm: WallEnd
    left: FloorPlanPoint
    right: FloorPlanPoint
    cap?: FloorPlanPoint[]
  }[] = []
  let curveWallId = original.curveWallId ?? wall.id
  for (const endpoint of ['start', 'end'] as const) {
    if (section?.[endpoint]) continue
    const key = endKey(wall.parentId, wall[endpoint])
    const lines = ends.get(key) ?? []
    const peers = arcs.get(key)!.filter(/** 同端的另一条弧 */ (entry) => entry.wall !== wall)
    if (peers.length) {
      if (lines.length > 1 || peers.length !== 1) return
      const peer = peers[0]!
      if (peer.wall.height !== wall.height) return
      const other = (plans.get(peer.wall.id) as WallCurveFootprint).curve
      /* 同一条接缝两端以稳定 ID 顺序求交，避免换序造成微缝 */
      const first = wall.id < peer.wall.id
      /* 有第三臂时同圆接入必须由 joinSplitCurve 整组验证，不能用普通续段绕过分支保护 */
      const connect = lines.length ? joinWallCurvePair : arcSeam
      const pair = first ? connect(curve, endpoint, other, peer.endpoint)
        : connect(other, peer.endpoint, curve, endpoint)
      if (!pair) return
      const seam = first ? pair.first : pair.second
      if (lines.length) {
        /* 两弧一直接点，朝向直臂的一面改接直墙，背面保留双弧交点。已标记的子弧只走分段规则 */
        const arm = lines[0]!
        if (arm.height !== wall.height || wall.arcSectionEnd === endpoint || peer.wall.arcSectionEnd === peer.endpoint) return
        /* 两弧都只连接这一处时，沿用旧文件的同圆分段判定，不能把失败的子弧接角解释成新墙网 */
        const far = endKey(wall.parentId, endpoint === 'start' ? wall.end : wall.start)
        const otherEnd = endKey(wall.parentId, peer.endpoint === 'start' ? peer.wall.end : peer.wall.start)
        if (!ends.has(far) && !ends.has(otherEnd) && arcs.get(far)!.length === 1 && arcs.get(otherEnd)!.length === 1) return
        const frame = curveEndFrame(curve, endpoint)!
        const across = curveEndFrame(other, peer.endpoint)!
        const [dx, dz] = arm.direction
        /** end 的出射切向相对于直臂的逆时针角，确定共用端的三个扇区 */
        function angleFromArm(end: typeof frame) {
          const x = end.forward * end.tangent[0]
          const z = end.forward * end.tangent[1]
          const angle = Math.atan2(dx * z - dz * x, dx * x + dz * z)
          return angle < 0 ? angle + 2 * Math.PI : angle
        }
        const left = angleFromArm(frame) < angleFromArm(across)
        const face = left ? -frame.forward : frame.forward
        const hit = intersectCurveFace(curve, link(arm), face)
        if (!hit) return
        const back = face > 0 ? seam.right : seam.left
        const cap = face > 0 ? { left: hit, right: back } : { left: back, right: hit }
        if (!isOutwardSeam(cap, arm.point, frame.normal, frame.sign, frame.radius)) return
        caps[endpoint] = cap
        ids.add(arm.id)
        /* 两个弧端分别负责直臂的一侧，处理顺序不改变已经求得的另一侧 */
        updates.push({
          arm,
          left: left ? hit.point : arm.ring[arm.atStart ? 3 : 1]!,
          right: left ? arm.ring[arm.atStart ? 0 : 2]! : hit.point,
          cap: [back.point],
        })
      } else caps[endpoint] = seam
      ids.add(peer.wall.id)
      if (peer.wall.id < curveWallId) curveWallId = peer.wall.id
      continue
    }
    if (!lines.length) continue
    if (lines.some(/** 同一接缝不能切掉高墙上部 */ (arm) => arm.height !== wall.height)) return
    /** arm 沿原直墙方向截到最近的固定点，交点不能越过中途接缝 */
    function link(arm: WallEnd) {
      const neighbor = { ...arm.wall, start: arm.atStart ? arm.point : arm.opposite, end: arm.atStart ? arm.opposite : arm.point }
      return { neighbor, endpoint, neighborEndpoint: arm.atStart ? 'start' as const : 'end' as const }
    }
    if (lines.length === 1) {
      const arm = lines[0]!
      const join = resolveCurveEnd(curve, link(arm))
      if (!join) return
      caps[endpoint] = join
      const ring = join.straightRing
      updates.push({ arm, left: ring[arm.atStart ? 3 : 1]!, right: ring[arm.atStart ? 0 : 2]! })
      ids.add(arm.id)
      continue
    }
    if (lines.length > 3) return
    const forward = endpoint === 'start' ? 1 : -1
    const { point, normal } = getWallCurveFrame(curve, forward === 1 ? 0 : 1)!
    /** arm 从接点向外，按弧端实际切向而非原弦选左右直臂 */
    function angle(arm: WallEnd) {
      const [x, z] = arm.direction
      const value = Math.atan2(x * normal[0] + z * normal[1], forward * (x * normal[1] - z * normal[0]))
      return value < 0 ? value + 2 * Math.PI : value
    }
    const ordered = [...lines].sort(/** a、b 按弧端出射角排列 */ (a, b) => angle(a) - angle(b))
    const a = ordered[0]!
    const b = ordered.at(-1)!
    const left = intersectCurveFace(curve, link(a), 1)
    const right = intersectCurveFace(curve, link(b), -1)
    if (!left || !right || !isOutwardSeam({ left, right }, point, normal, curve.arc.sign, curve.arc.radius)) return
    caps[endpoint] = { left, right }
    const middle: FloorPlanPoint = [(left.point[0] + right.point[0]) / 2, (left.point[1] + right.point[1]) / 2]
    /* 共线异厚臂的背面保留台阶，沿厚臂绕序先后经过薄臂背角和弧端中点 */
    const rearA = a.ring[forward === 1 ? (a.atStart ? 3 : 1) : (a.atStart ? 0 : 2)]!
    const rearB = b.ring[forward === 1 ? (b.atStart ? 0 : 2) : (b.atStart ? 3 : 1)]!
    const same = Math.hypot(rearA[0] - rearB[0], rearA[1] - rearB[1]) <= wallJunctionTolerance
    const step = lines.length === 2 && !same
    if (step && Math.abs(a.direction[0] * b.direction[1] - a.direction[1] * b.direction[0]) > 1e-10) return
    for (const [arm, hit, back, sign] of [[a, left, rearA, forward], [b, right, same ? rearA : rearB, -forward]] as const) {
      const cap = [middle]
      if (step && arm.halfThickness > (arm === a ? b : a).halfThickness) {
        const thin = arm === a ? rearB : rearA
        if (sign > 0) cap.unshift(thin)
        else cap.push(thin)
      }
      updates.push({ arm, left: sign > 0 ? back : hit.point, right: sign > 0 ? hit.point : back, cap })
    }
    /* X 点背臂沿用两个直墙角，三条分界线须落在同一个弧端中点 */
    if (lines.length === 3) {
      const arm = ordered[1]!
      updates.push({ arm, left: arm.ring[arm.atStart ? 3 : 1]!, right: arm.ring[arm.atStart ? 0 : 2]!, cap: [middle] })
    }
    for (const arm of lines) ids.add(arm.id)
  }
  if (!ids.size) return
  const plan = sampleWallCurveFootprint(curve, caps)
  if (!plan) return
  plans.set(wall.id, { ...original, ...plan, curveWallId, joinedWallIds: ids })
  for (const { arm, left, right, cap } of updates) {
    setCorner(arm, true, left, right)
    if (cap) arm.bevels.set(arm.atStart ? 3 : 1, cap)
    const previous = plans.get(arm.id)
    /* 拉直的子段在远端接弧时，保留 T 点已裁好的封边，只替换当前接角的两个顶点 */
    if (previous?.arcSectionEnd && previous.sideEdges?.length === 2) {
      const outer = [...previous.outer]
      const index = arm.atStart ? 0 : 1
      outer[index] = arm.ring[index]!
      outer[previous.sideEdges[1]! + 1 - index] = arm.ring[3 - index]!
      const joinedWallIds = new Set(previous.joinedWallIds)
      joinedWallIds.add(wall.id)
      plans.set(arm.id, { ...previous, outer, joinedWallIds })
      continue
    }
    const adjacent = new Set(previous?.joinedWallIds)
    for (const other of ends.get(endKey(arm.levelId, arm.point))!)
      if (other.id !== arm.id) adjacent.add(other.id)
    adjacent.add(wall.id)
    const tag = previous?.curveWallId
    /* 只移除被弧端占用的直通分界，另一端仍可按原墙 ID 合并 */
    const continuations = previous?.continuations && new Map(previous.continuations)
    continuations?.delete(String(arm.point))
    plans.set(arm.id, {
      ...joinWallSides(parts.get(arm.id)!),
      ...(continuations?.size && { continuations }),
      joinedWallIds: adjacent,
      curveWallId: tag && tag < curveWallId ? tag : curveWallId,
    })
  }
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
  for (const { wall, start, end } of wallJunctionSegments(straight, curves)) {
    const geometry = getWallGeometry({ start, end, thickness: wall.thickness })
    if (!geometry) continue
    const { normal, length, halfThickness } = geometry
    const ring = buildWallRing(start, end, geometry)
    const bevels = new Map<number, FloorPlanPoint[]>()
    for (const atStart of [true, false]) {
      const point = atStart ? start : end
      const direction: FloorPlanPoint = atStart ? [normal[1], -normal[0]] : [-normal[1], normal[0]]
      const key = endKey(wall.parentId, point)
      const group = ends.get(key) ?? []
      const entry: WallEnd = {
        wall,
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
    /* 子弧与普通弧端共用同一份楼层端点索引，空弦不参与配对 */
    const arcEnds = new Map<string, ArcEnd[]>()
    for (const wall of curves) {
      for (const endpoint of ['start', 'end'] as const) {
        const key = endKey(wall.parentId, wall[endpoint])
        const group = arcEnds.get(key) ?? []
        group.push({ wall, endpoint })
        arcEnds.set(key, group)
      }
    }
    const sections = new Map<string, WallCurveEnds>()
    for (const [key, arcs] of arcEnds) {
      const group = ends.get(key)
      if (group?.length === 2 && arcs.length === 1) {
        const section = group.find(/** 拉直后仍按记录的分段端区分直臂 */ (end) =>
          end.wall.arcSectionEnd === (end.atStart ? 'start' : 'end'))
        if (section && parts.get(section.id)?.length === 1) {
          const arm = group[0] === section ? group[1]! : group[0]!
          if (parts.get(arm.id)?.length === 1)
            joinSplitCurve(arcs[0]!, { wall: section.wall, endpoint: section.wall.arcSectionEnd! }, arm, plans, sections)
        }
      }
      if (group?.length !== 1 || arcs.length !== 2) continue
      const arm = group[0]!
      if (parts.get(arm.id)?.length !== 1) continue
      const a = arcs[0]!
      const b = arcs[1]!
      if (a.wall.id < b.wall.id) joinSplitCurve(a, b, arm, plans, sections)
      else joinSplitCurve(b, a, arm, plans, sections)
    }
    /* 专用整组优先，其他闭环与分支按实际入射端逐墙收口 */
    const local: WallNode[] = []
    for (const wall of curves) {
      if (plans.get(wall.id)?.curveWallId) continue
      const corner = getWallCurveCorner(wall, groups, plans, 'network')
      if (corner.status === 'ready') joinConnectedCurve(wall, corner, plans)
      else local.push(wall)
    }
    for (const wall of local) if (!plans.get(wall.id)?.curveWallId)
      joinNetworkCurve(wall, ends, arcEnds, parts, plans)
    for (const wall of curves) {
      const section = sections.get(wall.id)
      if (!section) continue
      const far = endKey(wall.parentId, section.start ? wall.end : wall.start)
      if (arcEnds.get(far)!.length > 1 || ends.has(far))
        joinNetworkCurve(wall, ends, arcEnds, parts, plans, section)
    }
  }
  return plans
}
