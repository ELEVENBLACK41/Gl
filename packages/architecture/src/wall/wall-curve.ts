/** 按楼层局部 XZ 坐标计算单墙圆弧、有限中心线投影和双视口共享墙带 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import {
  cornerTurn,
  type FloorPlanPoint,
  type FloorPlanPolygon,
  getSimpleRingWinding,
  measurePlanSegment,
} from '@gl/core'
import { buildWallRing, getWallGeometry, type WallSegment } from './geometry.js'

type WallCurveGeometry = NonNullable<ReturnType<typeof getWallCurveGeometry>>

/** outer 由平面直接绘制，三维按同一顺序连接左右采样点，curve 只用于局部坐标与法向 */
export interface WallCurveFootprint extends FloorPlanPolygon {
  readonly curve: WallCurveGeometry
}

/* 仅约束可视采样的误差和单次分配量，不作为接触容差或墙体尺寸限制 */
const visualTolerance = 0.0005
const maxSegments = 4096

/** segment 是有向弦，point 沿弦方向的位移不影响弓高，向右弯取正 */
export function getWallCurveOffset(segment: WallSegment, point: FloorPlanPoint) {
  const chord = measurePlanSegment(segment.start, segment.end)
  if (!chord) return null
  const { center, normal } = chord
  const offset = (center[0] - point[0]) * normal[0] + (center[1] - point[1]) * normal[1]
  return Number.isFinite(offset) ? offset : null
}

/** point 沿单位方向 axis 偏移有符号距离 distance，单位为米 */
function offsetPoint(
  point: FloorPlanPoint,
  axis: FloorPlanPoint,
  distance: number,
): FloorPlanPoint {
  return [point[0] + axis[0] * distance, point[1] + axis[1] * distance]
}

/**
 * wall 提供有向弦与厚度，curveOffset 为精确弓高，不在几何层做拖动吸附
 * 弓高单独传入，允许在不修改原墙的情况下计算候选
 */
export function getWallCurveGeometry(
  wall: WallSegment & { readonly thickness: number },
  curveOffset = 0,
) {
  const chord = getWallGeometry(wall)
  if (!chord || !Number.isFinite(wall.thickness) || wall.thickness <= 0) return null
  const { start, end } = wall
  const { normal, center, halfThickness } = chord
  const tangent: FloorPlanPoint = [normal[1], -normal[0]]
  const base = { start, end, chord, tangent, curveOffset }
  if (curveOffset === 0) return { ...base, midpoint: center, length: chord.length, arc: null }

  const height = Math.abs(curveOffset)
  const halfChord = chord.length / 2
  if (!Number.isFinite(height) || height > halfChord) return null
  /* 用弓高与半弦的比值计算半径，避免先平方长弦，也不从两个相近的极角求差 */
  const ratio = height / halfChord
  const radius = halfChord / (2 * ratio) + height / 2
  const angle = 4 * Math.atan(ratio)
  const length = radius * angle
  const innerRadius = radius - halfThickness
  const outerRadius = radius + halfThickness
  if (innerRadius <= 0 || !Number.isFinite(outerRadius) || !Number.isFinite(length)) return null

  const sign = Math.sign(curveOffset)
  const midpoint = offsetPoint(center, normal, -curveOffset)
  const circleCenter = offsetPoint(center, normal, sign * (radius - height))
  if (!midpoint.every(Number.isFinite) || !circleCenter.every(Number.isFinite)) return null
  return {
    ...base,
    midpoint,
    length,
    arc: { center: circleCenter, radius, innerRadius, outerRadius, angle, sign },
  }
}

/** geometry 是预先计算的墙几何，t 是从起点量起的弧长比例，越界时取最近端点 */
export function getWallCurveFrame(geometry: WallCurveGeometry, t: number) {
  if (!Number.isFinite(t)) return null
  return sampleCurveFrame(geometry, Math.max(0, Math.min(1, t)))
}

/** 沿 geometry 以弧长比例 fraction 求截面，接角采样允许按已求得的交点短距延伸 */
function sampleCurveFrame(geometry: WallCurveGeometry, fraction: number) {
  const { start, end, chord, arc, midpoint, tangent } = geometry
  const angle = arc ? (fraction - 0.5) * arc.angle : 0
  const sine = Math.sin(angle)
  const cosine = Math.cos(angle)
  const turn = arc ? arc.sign * sine : 0
  const direction: FloorPlanPoint = [
    tangent[0] * cosine - tangent[1] * turn,
    tangent[1] * cosine + tangent[0] * turn,
  ]
  const normal: FloorPlanPoint = [-direction[1], direction[0]]
  /* 两端使用原坐标。内点从弧中点沿弦和法向偏移，浅弧避免大圆心减大半径 */
  let point = fraction === 0 ? start : fraction === 1 ? end : midpoint
  if (fraction !== 0 && fraction !== 1 && fraction !== 0.5) {
    const along = arc ? arc.radius * sine : (fraction - 0.5) * chord.length
    const halfSine = Math.sin(angle / 2)
    const rise = arc ? arc.sign * (arc.radius * halfSine) * (2 * halfSine) : 0
    point = offsetPoint(offsetPoint(midpoint, tangent, along), chord.normal, rise)
  }
  return { point, tangent: direction, normal }
}

/**
 * 将楼层点 point 投影到 geometry 的有限中心线，station 是从起点量起的米制弧长
 * 圆弧以弦中垂线为角度零点，背面的点取较近端点，圆心等距时约定取起点
 */
export function projectToWallCurve(geometry: WallCurveGeometry, point: FloorPlanPoint) {
  const { start, end, chord, arc, tangent, length, curveOffset } = geometry
  const dx = point[0] - chord.center[0]
  const dz = point[1] - chord.center[1]
  const along = dx * tangent[0] + dz * tangent[1]
  if (!Number.isFinite(along)) return null
  let t = 0.5 + along / length
  /* 正式端点直接使用精确站位，避免反三角函数尾差把接点落到弧内 */
  if (point[0] === start[0] && point[1] === start[1]) t = 0
  else if (point[0] === end[0] && point[1] === end[1]) t = 1
  else if (arc) {
    const across = dx * chord.normal[0] + dz * chord.normal[1]
    const radial = arc.radius - Math.abs(curveOffset) - arc.sign * across
    const atCenter = point[0] === arc.center[0] && point[1] === arc.center[1]
    t = atCenter || (along === 0 && radial <= 0) ? 0 : 0.5 + Math.atan2(along, radial) / arc.angle
  }
  t = Math.max(0, Math.min(1, t))
  const frame = getWallCurveFrame(geometry, t)
  if (!frame) return null
  const distance = Math.hypot(point[0] - frame.point[0], point[1] - frame.point[1])
  return Number.isFinite(distance) ? { ...frame, t, station: t * length, distance } : null
}

/**
 * a、b 为右侧前后两点，d、c 为左侧对应点，tangent 指向弦终点
 * 不超过半圆的两条同心弧沿弦单调，且相邻截面围成逆时针凸四边形
 * 逐段检查这两个条件，拒绝舍入引起的塌缩或回折，无需枚举所有边对
 */
function isForwardStrip(
  a: FloorPlanPoint,
  b: FloorPlanPoint,
  c: FloorPlanPoint,
  d: FloorPlanPoint,
  tangent: FloorPlanPoint,
) {
  return (
    (b[0] - a[0]) * tangent[0] + (b[1] - a[1]) * tangent[1] > 0 &&
    (c[0] - d[0]) * tangent[0] + (c[1] - d[1]) * tangent[1] > 0 &&
    cornerTurn(a, b, c) > 0 &&
    cornerTurn(b, c, d) > 0 &&
    cornerTurn(c, d, a) > 0 &&
    cornerTurn(d, a, b) > 0
  )
}

/** inset 为从接点向弧内退让的圆心角，负值表示延伸，point 与邻墙共用 */
interface CurveSideEnd {
  point: FloorPlanPoint
  inset: number
}

export type WallCurveEnds = Partial<
  Record<'start' | 'end', { right: CurveSideEnd; left: CurveSideEnd }>
>

/** geometry 提供同心内外弧，ends 指定两端交点，采样保留中点和 0.5 mm 误差上限 */
export function buildWallCurveRing(geometry: WallCurveGeometry, ends?: WallCurveEnds) {
  const { start, end, chord, arc } = geometry
  if (!arc) {
    const ring = buildWallRing(start, end, chord)
    return getSimpleRingWinding(ring) === 1 ? ring : null
  }
  /* 为中点、采样和半厚偏移的坐标舍入预留误差，不按浅弧的远端圆心估算 */
  const scale = Math.max(
    Math.abs(chord.center[0]),
    Math.abs(chord.center[1]),
    chord.length,
    chord.halfThickness,
  )
  const tolerance = visualTolerance - 8 * Number.EPSILON * scale
  if (tolerance <= 0) return null
  /* 每段误差为 2R sin²(段角 / 4)，避免浅弧用 acos(1 - 极小值) 丢失精度 */
  const maxAngle = 4 * Math.asin(Math.min(1, Math.sqrt(tolerance / 2 / arc.outerRadius)))
  const extension = -Math.min(
    0,
    ends?.start?.right.inset ?? 0,
    ends?.start?.left.inset ?? 0,
    ends?.end?.right.inset ?? 0,
    ends?.end?.left.inset ?? 0,
  )
  const { angle } = arc
  const count = 2 * Math.ceil((angle / 2 + extension) / maxAngle)
  /* 极端尺寸无法在单墙预览预算内达到精度时拒绝生成，不静默降低精度 */
  if (count > maxSegments) return null
  const ring: FloorPlanPoint[] = new Array(2 * (count + 1))
  /** end 提供本侧交点，side 为墙面符号，weight 从弧中点的零变至起端的负一或末端的正一 */
  function joinedPoint(end: CurveSideEnd, side: number, weight: number) {
    if (Math.abs(weight) === 1) return end.point
    const t = 0.5 + weight * (0.5 - end.inset / angle)
    const frame = sampleCurveFrame(geometry, t)
    return offsetPoint(frame.point, frame.normal, side * chord.halfThickness)
  }

  for (let i = 0; i <= count; i++) {
    /* 接角两侧的收缩量不同，分别重采样，不能直接挪动平端的最后两个顶点 */
    const j = ring.length - 1 - i
    const join = i < count / 2 ? ends?.start : ends?.end
    if (join && i !== count / 2) {
      const weight = (2 * i) / count - 1
      ring[i] = joinedPoint(join.right, -1, weight)
      ring[j] = joinedPoint(join.left, 1, weight)
    } else {
      const { point, normal } = sampleCurveFrame(geometry, i / count)
      ring[i] = offsetPoint(point, normal, -chord.halfThickness)
      ring[j] = offsetPoint(point, normal, chord.halfThickness)
    }
    if (i && !isForwardStrip(ring[i - 1]!, ring[i]!, ring[j]!, ring[j + 1]!, geometry.tangent))
      return null
  }
  return ring
}

/** wall 提供原墙尺寸，curveOffset 显式指定弓高，无效轮廓不回退成直墙 */
export function buildWallCurveFootprint(
  wall: WallSegment & { readonly thickness: number },
  curveOffset: number,
): WallCurveFootprint | null {
  const curve = getWallCurveGeometry(wall, curveOffset)
  return curve && sampleWallCurveFootprint(curve)
}

/** curve 是已验证的中心弧，ends 给出需要重采样的实际接缝，平端与斜端共用渲染精度检查 */
export function sampleWallCurveFootprint(
  curve: WallCurveGeometry,
  ends?: WallCurveEnds,
): WallCurveFootprint | null {
  const outer = buildWallCurveRing(curve, ends)
  if (!outer) return null
  if (curve.arc) {
    /* 顶底按弦中点转为 GPU 局部坐标，舍入后仍需保持截面顺序和宽度 */
    const [cx, cz] = curve.chord.center
    const local = outer.map(
      /** x、z 与三维顶点缓冲使用相同精度 */
      ([x, z]) => [Math.fround(x - cx), Math.fround(z - cz)] as const,
    )
    for (let i = 1; i < local.length / 2; i++) {
      const j = local.length - 1 - i
      if (!isForwardStrip(local[i - 1]!, local[i]!, local[j]!, local[j + 1]!, curve.tangent))
        return null
    }
    /* 用弧中点和有向切线定位有限弧带，极浅弧不依赖远处圆心的绝对坐标 */
    const sweep = curve.arc.sign * curve.arc.angle
    const { angle, sign } = curve.arc
    /** key 对应弧线起端或末端，左右纵边按弓高方向换算成内外圆 */
    function endAngles(key: 'start' | 'end') {
      const end = ends?.[key]
      const left = angle / 2 - (end?.left.inset ?? 0)
      const right = angle / 2 - (end?.right.inset ?? 0)
      return sign > 0 ? { inner: left, outer: right } : { inner: right, outer: left }
    }
    const limits = ends && ([endAngles('start'), endAngles('end')] as const)
    const span = limits ? 2 * Math.max(limits[0].outer, limits[1].outer) : angle
    const step = span / (outer.length / 2 - 1)
    const sine = Math.sin(step / 4)
    const sagitta = curve.arc.outerRadius * sine * (2 * sine)
    return {
      outer,
      curve,
      arcBand: {
        midpoint: curve.midpoint,
        tangent: curve.tangent,
        radius: curve.arc.radius,
        halfWidth: curve.chord.halfThickness,
        sweep,
        sagitta,
        ...(limits && { ends: limits }),
      },
    }
  }
  return { outer, curve }
}

/* 正式快照按冻结节点身份复用，弓高、端点或厚度更新时 Store 会替换节点 */
const curvePlans = new WeakMap<WallSegment, WallCurveFootprint>()

/** wall 来自已识别版本的节点或编辑候选，直墙不创建弧带，非法弧墙返回 null */
export function getWallCurveFootprint(
  wall: WallSegment & { readonly thickness: number; readonly curveOffset?: number },
) {
  if (!wall.curveOffset) return undefined
  const cached = curvePlans.get(wall)
  if (cached) return cached
  const plan = buildWallCurveFootprint(wall, wall.curveOffset)
  if (plan && Object.isFrozen(wall) && Object.isFrozen(wall.start) && Object.isFrozen(wall.end))
    curvePlans.set(wall, plan)
  return plan
}
