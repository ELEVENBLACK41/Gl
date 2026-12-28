/** 计算竖直圆弧带的有限射线命中与空间相交，显示折线不参与精度判定 */
/* 最后修改时间：2026-12-28；Edit By 性感蟑螂-Sliye */

import {
  CONTACT_TOLERANCE,
  type ConvexBounds,
  type FloorBounds,
  getAxisAlignedBounds,
  getVolumeCorners,
  overlaps,
} from './aabb.js'
import {
  convexParts,
  type FloorPlanPoint,
  type FloorPlanPolygon,
  type FloorPlanRing,
  isBoundary,
} from './polygon.js'

type Bounds = FloorBounds | ConvexBounds
type Band = NonNullable<FloorPlanPolygon['arcBand']>

/** 将 point 转到 band 的弧中点坐标系，横轴沿切线，纵轴朝圆心 */
function localPoint(band: Band, point: FloorPlanPoint): FloorPlanPoint {
  const x = point[0] - band.midpoint[0]
  const z = point[1] - band.midpoint[1]
  const [tx, tz] = band.tangent
  return [x * tx + z * tz, Math.sign(band.sweep) * (z * tx - x * tz)]
}

/** band 的两端在弧中点坐标系内重建，避免大半径浅弧相减。只在两条端点半径之间应用斜切线 */
function bandCaps(band: Band) {
  const { radius, halfWidth, ends } = band
  /** index 指定起端或末端，dir 将其转到对应半区 */
  function cap(index: 0 | 1, dir: number) {
    const { inner, outer } = ends![index]
    /** angle 是从中点量起的角度，width 为相对中心线向外的偏移 */
    function point(angle: number, width: number): FloorPlanPoint {
      const r = radius + width
      return [dir * r * Math.sin(angle), 2 * r * Math.sin(angle / 2) ** 2 - width]
    }
    const a = point(outer, halfWidth)
    const b = point(inner, -halfWidth)
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const nx = (dir * (a[1] - b[1])) / length
    const ny = (dir * (b[0] - a[0])) / length
    const low = Math.min(inner, outer)
    const high = Math.max(inner, outer)
    return { a, b, nx, ny, offset: a[0] * nx + a[1] * ny, dir, low, high, outer }
  }
  return [cap(0, -1), cap(1, 1)] as const
}

/** ring 是凸片，按内法向 (nx, ny) 和投影界限 offset 裁剪，内部径向分界不扣接触容差 */
function clipCap(ring: FloorPlanRing, nx: number, ny: number, offset: number, internal = false) {
  const clipped: FloorPlanPoint[] = []
  if (!ring.length) return clipped
  let a = ring[ring.length - 1]!
  let previous = a[0] * nx + a[1] * ny - offset
  let depth = -Infinity
  for (const b of ring) {
    const current = b[0] * nx + b[1] * ny - offset
    depth = Math.max(depth, current)
    if (previous * current < 0) {
      const t = previous / (previous - current)
      clipped.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
    }
    if (current >= 0) clipped.push(b)
    previous = current
    a = b
  }
  return internal || depth > CONTACT_TOLERANCE ? clipped : []
}

/** (x,y) 到圆心的距离减 radius，靠近弧顶时用平方差消除大半径相减的抵消 */
function radialOffset(x: number, y: number, radius: number) {
  const inward = radius - y
  const distance = Math.hypot(x, inward)
  return inward > 0 ? x * (x / (distance + inward)) - y : distance - radius
}

/**
 * band 在高度 [0, height] 内拉伸，origin 和单位向量 direction 位于同一局部坐标系
 * epsilon 指定边界判定容差，默认沿用拾取精度，平面投影可传入接点容差
 * 只返回迎向射线的最近交点距离，顶底、真实端盖与两侧圆柱面共享相同的有限范围
 */
export function intersectArcBand(
  band: Band,
  height: number,
  origin: readonly [number, number, number],
  direction: readonly [number, number, number],
  epsilon = 1e-9,
) {
  const { radius, halfWidth, tangent, sweep } = band
  const [u, v] = localPoint(band, [origin[0], origin[2]])
  const [dx, dy, dz] = direction
  const du = dx * tangent[0] + dz * tangent[1]
  const dv = Math.sign(sweep) * (dz * tangent[0] - dx * tangent[1])
  const half = Math.abs(sweep) / 2
  const cos = Math.cos(half)
  const sin = Math.sin(half)
  const caps = band.ends && bandCaps(band)
  let nearest = Infinity
  /** t 为解析曲面交点的射线参数，越过弧端或墙顶、底时丢弃 */
  function accept(t: number) {
    if (!(t >= 0 && t < nearest)) return
    const y = origin[1] + t * dy
    if (y < -epsilon || y > height + epsilon) return
    const x = u + t * du
    const z = v + t * dv
    if (caps) {
      const cap = caps[x < 0 ? 0 : 1]
      const angle = Math.atan2(Math.abs(x), radius - z)
      if (angle > cap.high + epsilon / radius) return
      if (angle >= cap.low && x * cap.nx + z * cap.ny < cap.offset - epsilon) return
    } else if (Math.abs(x) * cos > (radius - z) * sin + epsilon) return
    if (Math.abs(radialOffset(x, z, radius)) <= halfWidth + epsilon) nearest = t
  }
  if (dy !== 0) accept(((dy < 0 ? height : 0) - origin[1]) / dy)
  for (const cap of caps ?? []) {
    const rate = du * cap.nx + dv * cap.ny
    if (rate <= 0) continue
    const t = (cap.offset - u * cap.nx - v * cap.ny) / rate
    const x = u + t * du - cap.a[0]
    const z = v + t * dv - cap.a[1]
    const ex = cap.b[0] - cap.a[0]
    const ez = cap.b[1] - cap.a[1]
    const fraction = (x * ex + z * ez) / (ex * ex + ez * ez)
    if (fraction >= -epsilon && fraction <= 1 + epsilon) accept(t)
  }
  /* 圆柱方程除以半径，避免极浅弧对两个巨大半径做平方差 */
  const a = (du * du + dv * dv) / radius
  const b = (u * du + v * dv) / radius - dv
  for (const sign of [-1, 1]) {
    const rate = sign * du * cos - dv * sin
    if (!caps && rate > 0) accept(((v - radius) * sin - sign * u * cos) / rate)
    if (!a) continue
    const c = (u * u + v * v - halfWidth * halfWidth) / radius - 2 * (v + sign * halfWidth)
    const discriminant = b * b - a * c
    if (discriminant < 0) continue
    /* 外侧取入射根，内侧取出射根，接近抵消时用两根之积恢复较小根 */
    const root = sign * Math.sqrt(discriminant)
    accept(b * root < 0 ? c / (root - b) : (-b - root) / a)
  }
  return Number.isFinite(nearest) ? nearest : null
}

/** band 沿单位轴 (x,y) 的最大投影，cos 和 sin 为半圆心角的余弦和正弦 */
function support(
  band: Band,
  x: number,
  y: number,
  cos: number,
  sin: number,
  caps?: ReturnType<typeof bandCaps>,
) {
  const { radius, halfWidth } = band
  if (caps) {
    if (-y >= Math.cos(caps[x < 0 ? 0 : 1].outer)) return (radius * x * x) / (1 - y) + halfWidth
    let max = -Infinity
    for (const { a, b } of caps) max = Math.max(max, a[0] * x + a[1] * y, b[0] * x + b[1] * y)
    return max
  }
  /* 轴方向落在外弧内时取圆上极值，1+y 在浅弧处用等价形式求值 */
  if (-y >= cos) return (radius * x * x) / (1 - y) + halfWidth
  const end = Math.abs(x) * sin - y * cos
  return radius * (Math.abs(x) * sin + (y * sin * sin) / (1 + cos)) + halfWidth * Math.abs(end)
}

/** ring 与 band 的两道端盖相交后，径向最远点在顶点，最近点可能是边上垂足，part 区分轮廓边与内部接缝 */
function overlapsSection(
  band: Band,
  ring: FloorPlanRing,
  part?: ReturnType<typeof convexParts>[number],
) {
  const { radius, halfWidth } = band
  const half = Math.abs(band.sweep) / 2
  const cos = Math.cos(half)
  const sin = Math.sin(half)
  const local = ring.map(/** point 为楼层坐标 */ (point) => localPoint(band, point))
  const caps = band.ends && bandCaps(band)
  /** section 为已裁剪到角度范围内的凸片，径向区间按真实圆复核 */
  function penetrates(section: FloorPlanRing) {
    if (section.length < 3) return false
    let min = Infinity
    let max = -Infinity
    let a = section[section.length - 1]!
    for (const b of section) {
      const delta = radialOffset(b[0], b[1], radius)
      min = Math.min(min, delta)
      max = Math.max(max, delta)
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const t = ((radius - a[1]) * dy - a[0] * dx) / (dx * dx + dy * dy)
      if (t > 0 && t < 1) min = Math.min(min, radialOffset(a[0] + t * dx, a[1] + t * dy, radius))
      a = b
    }
    return min < halfWidth - CONTACT_TOLERANCE && max > -halfWidth + CONTACT_TOLERANCE
  }
  if (caps) {
    /* 中段与两侧楔形分开裁剪，斜端盖的延长线不能切掉远端弧身 */
    let middle = local
    let hit = false
    for (const { low, high, dir, nx, ny, offset } of caps) {
      const u = dir * Math.cos(low)
      const v = Math.sin(low)
      middle = clipCap(middle, -u, -v, -radius * v, high !== low)
      if (high === low) continue
      const wedge = clipCap(local, u, v, radius * v, true)
      const bounded = clipCap(
        wedge,
        -dir * Math.cos(high),
        -Math.sin(high),
        -radius * Math.sin(high),
        true,
      )
      hit ||= penetrates(clipCap(bounded, nx, ny, offset))
    }
    if (!hit && !penetrates(middle)) return false
  } else {
    const first = clipCap(local, cos, -sin, -radius * sin)
    if (!penetrates(clipCap(first, -cos, -sin, -radius * sin))) return false
  }
  /* 端角斜接时最浅的穿入方向可能来自对侧真实边，沿用原有分离轴容差 */
  for (let i = 0; i < local.length; i++) {
    const j = (i + 1) % local.length
    if (part && !isBoundary(part, ring[i]!, ring[j]!)) continue
    const dx = local[j]![0] - local[i]![0]
    const dy = local[j]![1] - local[i]![1]
    const length = Math.hypot(dx, dy)
    const nx = -dy / length
    const ny = dx / length
    let low = Infinity
    let high = -Infinity
    for (const [x, y] of local) {
      const p = x * nx + y * ny
      low = Math.min(low, p)
      high = Math.max(high, p)
    }
    const extent = [
      -support(band, -nx, -ny, cos, sin, caps),
      support(band, nx, ny, cos, sin, caps),
    ] as const
    if (!overlaps(extent, [low, high])) return false
  }
  return true
}

/** a、b 是逆时针圆弧的两端，factor 是半弦长到弓高的比例再除以二 */
function midpoint(a: FloorPlanPoint, b: FloorPlanPoint, factor: number): FloorPlanPoint {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  return [a[0] + dx / 2 + dz * factor, a[1] + dz / 2 - dx * factor]
}

/** 从内点 inner 沿同一截面向外点 outer 前进 ratio 倍墙带宽度 */
function radial(inner: FloorPlanPoint, outer: FloorPlanPoint, ratio: number): FloorPlanPoint {
  return [inner[0] + (outer[0] - inner[0]) * ratio, inner[1] + (outer[1] - inner[1]) * ratio]
}

/**
 * ring 与 band 描述两条等角分段的同心弧，y 是竖直范围，other 是对侧真实占用
 * test 复用现有凸片和三维判定，两侧均为弧带时，每次只将其中一侧替换为普通棱柱
 */
export function overlapsArcBand(
  ring: FloorPlanRing,
  band: Band,
  y: Bounds['y'],
  other: Bounds,
  test: (a: Bounds, b: Bounds) => boolean,
) {
  /* 只有完整覆盖凸体的高度时才可直接用其投影，部分覆盖仍按实体复核 */
  if ('convex' in other && 'footprint' in other && y[0] <= other.y[0] && y[1] >= other.y[1])
    return overlapsSection(band, other.footprint.outer)
  /* 整条弧一次判定，采样接缝不参与平面接触容差 */
  if (!('convex' in other) && !other.parts) {
    const peer = other.footprint?.arcBand
    if (!peer) {
      if (!other.footprint) return overlapsSection(band, getVolumeCorners(other))
      return convexParts(other.footprint).some(
        /** part 是对方轮廓的凸片，不填充孔洞 */ (part) => overlapsSection(band, part.ring, part),
      )
    }
    /* 两个完整圆环已径向分离时直接排除，尤其避免同心贴面逐段细分 */
    const [u, v] = localPoint(band, peer.midpoint)
    const r = peer.radius * Math.sign(peer.sweep)
    const dx = -peer.tangent[1] * r
    const dz = peer.tangent[0] * r
    const [tx, tz] = band.tangent
    const separation = Math.hypot(
      u + dx * tx + dz * tz,
      v + Math.sign(band.sweep) * (dz * tx - dx * tz) - band.radius,
    )
    if (
      Math.abs(band.radius - peer.radius) - separation >=
      band.halfWidth + peer.halfWidth - CONTACT_TOLERANCE
    )
      return false
  }
  /** outer 是已按端盖截断的四边形，沿用原始高度 */
  function intersects(outer: FloorPlanRing) {
    return test(getAxisAlignedBounds({ footprint: { outer }, minY: y[0], maxY: y[1] }), other)
  }

  /**
   * a、b 为外弧，d、c 为内弧，均按逆时针量取 angle 弧度，sag 为外弧弦高
   * 外弧中点切线与内弦围成外包，外弦与内弧中点切线围成内包，只有两者结论不同才二分
   */
  function visit(
    a: FloorPlanPoint,
    b: FloorPlanPoint,
    c: FloorPlanPoint,
    d: FloorPlanPoint,
    angle: number,
    sag: number,
  ): boolean {
    const width = Math.hypot(a[0] - d[0], a[1] - d[1])
    const extension = sag / Math.cos(angle / 2)
    const ratio = extension / width
    if (!intersects([radial(d, a, 1 + ratio), radial(c, b, 1 + ratio), c, d])) return false
    /* 余差低于接触容差的万分之一，临界结果取保守外包 */
    if (sag <= CONTACT_TOLERANCE * 0.0001) return true
    if (ratio < 1 && intersects([a, b, radial(c, b, ratio), radial(d, a, ratio)])) return true

    const factor = Math.tan(angle / 4) / 2
    const outer = midpoint(a, b, factor)
    const inner = midpoint(d, c, factor)
    const halfSag = sag / (4 * Math.cos(angle / 8) ** 2)
    return (
      visit(a, outer, inner, d, angle / 2, halfSag) || visit(outer, b, c, inner, angle / 2, halfSag)
    )
  }

  const { sweep, sagitta } = band
  const count = ring.length / 2
  const step = sweep / (count - 1)
  /** 斜接后外弧 a、b 与内弧 d、c 的角步长不同，分别按弦长和半径求切线交点及弧中点 */
  function visitTrimmed(
    a: FloorPlanPoint,
    b: FloorPlanPoint,
    c: FloorPlanPoint,
    d: FloorPlanPoint,
  ): boolean {
    const outerLength = Math.hypot(a[0] - b[0], a[1] - b[1])
    const innerLength = Math.hypot(c[0] - d[0], c[1] - d[1])
    const outside = Math.asin(Math.min(1, outerLength / (2 * (band.radius + band.halfWidth))))
    const inside = Math.asin(Math.min(1, innerLength / (2 * (band.radius - band.halfWidth))))
    const tip = midpoint(a, b, Math.tan(outside) / 2)
    if (!intersects([a, tip, b, c, d])) return false
    const error = Math.max(outerLength * Math.tan(outside), innerLength * Math.tan(inside)) / 2
    if (error <= CONTACT_TOLERANCE * 0.0001) return true
    if (error < band.halfWidth && intersects([a, b, c, midpoint(d, c, Math.tan(inside) / 2), d]))
      return true
    const outer = midpoint(a, b, Math.tan(outside / 2) / 2)
    const inner = midpoint(d, c, Math.tan(inside / 2) / 2)
    return visitTrimmed(a, outer, inner, d) || visitTrimmed(outer, b, c, inner)
  }
  for (let i = 0; i < count - 1; i++) {
    /* 负弓高时第二侧才是外弧，反转遍历后共用逆时针公式 */
    const j = step > 0 ? i : count + i
    const a = ring[j]!
    const b = ring[j + 1]!
    const c = ring[ring.length - 2 - j]!
    const d = ring[ring.length - 1 - j]!
    if (band.ends ? visitTrimmed(a, b, c, d) : visit(a, b, c, d, Math.abs(step), sagitta))
      return true
  }
  return false
}
