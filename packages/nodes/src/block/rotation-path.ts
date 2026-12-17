/** 从按下姿态沿累计角保守推进，验证连续旋转不会穿越压塌或自交位置 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */
import { type Axis, type Pivot, type Point, planes, rotatePoint } from './component-motion.js'
import type { BlockTopology } from './topology.js'
import { blockFacePlane, relativeTolerance } from './validate-block-orientation.js'

/* a 和 b 为相对选择中心归一化后的坐标 */
function minus(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
/* a 和 b 投影到同一局部坐标系 */
function dot(a: Point, b: Point) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
/* a、b 是两条边方向，叉积给出公垂线 */
function cross(a: Point, b: Point): Point {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/* p 到线段 a、b 的最近偏移。零长边由推进时的长度检查拦截 */
function closest(p: Point, a: Point, b: Point) {
  const edge = minus(b, a),
    offset = minus(p, a)
  const t = Math.max(0, Math.min(1, dot(offset, edge) / dot(edge, edge)))
  return [offset[0] - edge[0] * t, offset[1] - edge[1] * t, offset[2] - edge[2] * t] as Point
}

/* ab、cd 的任一坐标区间已相隔 gap 时，不再计算更昂贵的公垂线距离 */
function separated(a: Point, b: Point, c: Point, d: Point, gap: number) {
  for (let i = 0; i < 3; i++) {
    if (
      Math.min(a[i]!, b[i]!) - Math.max(c[i]!, d[i]!) >= gap ||
      Math.min(c[i]!, d[i]!) - Math.max(a[i]!, b[i]!) >= gap
    )
      return true
  }
  return false
}

/* 对不共端点的线段 ab、cd，取公垂线和端点最近方向上的最大分离距离 */
function segmentGap(a: Point, b: Point, c: Point, d: Point) {
  let gap = 0
  /* 每个 axis 都只用投影间隔作为下界，近乎平行时也不依赖最近点参数的精度 */
  function check(axis: Point) {
    const length = Math.hypot(...axis)
    if (!length) return
    const p = dot(a, axis),
      q = dot(b, axis),
      r = dot(c, axis),
      s = dot(d, axis)
    gap = Math.max(
      gap,
      (Math.min(p, q) - Math.max(r, s)) / length,
      (Math.min(r, s) - Math.max(p, q)) / length,
    )
  }
  check(cross(minus(b, a), minus(d, c)))
  check(closest(a, c, d))
  check(closest(b, c, d))
  check(closest(c, a, b))
  check(closest(d, a, b))
  return gap
}

/* point 对面 ring 的间距下界。投影在凹环外时用最近边距离，否则用法向距离 */
function faceGap(point: Point, ring: Point[], normal: Point) {
  const axis = normal.map(Math.abs)
  const i = axis.indexOf(Math.max(...axis))
  const u = (i + 1) % 3,
    v = (i + 2) % 3
  const length = Math.hypot(...normal)
  const height = dot(minus(point, ring[0]!), normal) / length
  /* 将垂足而非原点投到主平面，环外点的最近位置必在某条边上 */
  const x = point[u]! - height * (normal[u]! / length)
  const y = point[v]! - height * (normal[v]! / length)
  let inside = false,
    nearest = Infinity
  for (const [j, a] of ring.entries()) {
    const b = ring[(j + 1) % ring.length]!
    nearest = Math.min(nearest, Math.hypot(...closest(point, a, b)))
    if (a[v]! > y !== b[v]! > y && x < a[u]! + ((b[u]! - a[u]!) * (y - a[v]!)) / (b[v]! - a[v]!))
      inside = !inside
  }
  return inside ? Math.abs(height) : nearest
}

/* topology 的相邻特征允许共享边界，ids 固定运动组，points 为当前归一化姿态，k 是旋转中不变的坐标轴 */
function clearance(
  topology: BlockTopology,
  ids: ReadonlySet<string>,
  points: Map<string, Point>,
  k: number,
) {
  let gap = Infinity
  for (const { vertexIds } of topology.faces) {
    const { points: ring, normal } = blockFacePlane(vertexIds, points)
    let min = Infinity,
      max = -Infinity
    for (const p of ring) {
      min = Math.min(min, p[k]!)
      max = Math.max(max, p[k]!)
    }
    const group = ids.has(vertexIds[0]!)
    const rigid = vertexIds.every(/* id 在同一刚性组内 */ (id) => ids.has(id) === group)
    for (const [id, p] of points) {
      if (p[k]! < min || p[k]! > max || vertexIds.includes(id) || (rigid && ids.has(id) === group))
        continue
      gap = Math.min(gap, faceGap(p, ring, normal))
    }
  }
  for (const [
    i,
    {
      vertexIds: [a, b],
    },
  ] of topology.edges.entries()) {
    const p = points.get(a)!,
      q = points.get(b)!
    const moving = ids.has(a),
      rigid = moving === ids.has(b)
    const low = Math.min(p[k]!, q[k]!),
      high = Math.max(p[k]!, q[k]!)
    if (!rigid && low === high) gap = Math.min(gap, Math.hypot(...minus(p, q)))
    for (const [id, v] of points) {
      if (v[k]! < low || v[k]! > high || id === a || id === b || (rigid && ids.has(id) === moving))
        continue
      if (!separated(p, q, v, v, gap)) gap = Math.min(gap, Math.hypot(...closest(v, p, q)))
    }
    for (let j = 0; j < i; j++) {
      const [c, d] = topology.edges[j]!.vertexIds
      if (
        a === c ||
        a === d ||
        b === c ||
        b === d ||
        (rigid && ids.has(c) === moving && ids.has(d) === moving)
      )
        continue
      const r = points.get(c)!,
        s = points.get(d)!
      if (Math.max(r[k]!, s[k]!) < low || Math.min(r[k]!, s[k]!) > high) continue
      if (!separated(p, q, r, s, gap)) gap = Math.min(gap, segmentGap(p, q, r, s))
    }
  }
  return gap
}

/* 正式快照深冻结，同一拓扑只保留最近一次选中轴的双向安全区间，不缓存草稿或楼层占用 */
interface Progress {
  angle: number
  steps: number
}
const ranges = new WeakMap<
  BlockTopology,
  { axis: Axis; ids: ReadonlySet<string>; forward: Progress; backward: Progress }
>()

/* topology 为起始实体，pivot 锁定选中点，faceId 仅用于端面朝向规则，axis、angle 为有向累计旋转 */
export function traceRotation(
  topology: BlockTopology,
  pivot: Pivot,
  faceId: string | null,
  axis: Axis,
  angle: number,
) {
  const { anchor, ids } = pivot
  const [u, v] = planes[axis]
  const origin: Point = [0, 0, 0]
  const base = new Map<string, Point>()
  let scale = 0
  for (const vertex of topology.vertices) {
    const p = minus(vertex.position, anchor)
    base.set(vertex.id, p)
    scale = Math.max(scale, ...p.map(Math.abs))
  }
  const uncertain = '无法可靠确认旋转路径，请减小角度'
  if (!Number.isFinite(scale) || !scale) return { safe: 0, message: uncertain }
  let radius = 0
  for (const [id, p] of base) {
    for (const k of [0, 1, 2] as const) p[k] /= scale
    if (ids.has(id)) radius = Math.max(radius, Math.hypot(p[u], p[v]))
  }
  if (!(radius > 0)) return { safe: 0, message: uncertain }
  const sign = Math.sign(angle)
  let target = Math.min(Math.abs(angle), Math.PI * 2)
  let message = ''
  const face = topology.faces.find(/* f 为当前旋转的面 */ (f) => f.id === faceId)
  if (face && axis !== 'y') {
    const { normal } = blockFacePlane(face.vertexIds, base)
    const y = normal[1],
      s = sign * (axis === 'x' ? -normal[2] : normal[0])
    /* 直接解旋转后法线的竖直分量首次为零的位置，起始已竖直的侧面可向两边倾斜 */
    /* 端面的固定相邻顶点位于中心同一侧，倾斜侧壁上下都有连接点，可以重新转回竖直 */
    const cap = topology.edges.every(
      /* a、b 仅有一个随动时检查另一端 */ ({ vertexIds: [a, b] }) =>
        ids.has(a) === ids.has(b) || base.get(ids.has(a) ? b : a)![1] * Math.sign(y) < 0,
    )
    if (cap && Math.abs(y) > relativeTolerance * Math.hypot(...normal)) {
      const limit = Math.atan2(Math.abs(y), -s * Math.sign(y))
      if (target >= limit - relativeTolerance) {
        target = Math.max(0, limit - 1e-5)
        message = '端面不能越过竖直位置'
      }
    }
  }
  /* 每步上界只由起点与方向决定，切档、回拖和松手复用同一条证明路径 */
  const cached = ranges.get(topology)
  let range
  if (
    !cached ||
    cached.axis !== axis ||
    cached.ids.size !== ids.size ||
    [...ids].some(/* id 来自相同面环或边 */ (id) => !cached.ids.has(id))
  ) {
    range = { axis, ids, forward: { angle: 0, steps: 0 }, backward: { angle: 0, steps: 0 } }
    const { vertices, edges, faces } = topology
    if (
      Object.isFrozen(topology) &&
      Object.isFrozen(vertices) &&
      Object.isFrozen(edges) &&
      Object.isFrozen(faces) &&
      vertices.every(
        /* v 的实际坐标也必须不可变 */ (v) => Object.isFrozen(v) && Object.isFrozen(v.position),
      ) &&
      [...edges, ...faces].every(
        /* 边、面的点序参与路径证明 */ (f) => Object.isFrozen(f) && Object.isFrozen(f.vertexIds),
      )
    )
      ranges.set(topology, range)
  } else range = cached
  const progress = angle < 0 ? range.backward : range.forward
  let travelled = progress.angle
  if (target < travelled) return message ? { safe: sign * target, message } : undefined
  /* 任何顶点每弧度最多移动 radius。面保持共面且边界未接触时，两特征靠近的速度不超过两倍半径 */
  while (progress.steps < 128 && travelled <= target) {
    const cos = Math.cos(travelled),
      sin = sign * Math.sin(travelled)
    const points = new Map(base)
    for (const id of ids) points.set(id, rotatePoint(base.get(id)!, origin, axis, cos, sin))
    const gap = clearance(topology, ids, points, 3 - u - v)
    if (gap === Infinity) return message ? { safe: sign * target, message } : undefined
    if (!(gap > relativeTolerance * 8))
      return {
        safe: sign * travelled,
        message: Number.isFinite(gap) ? '继续旋转将使边界接触、压塌或穿插' : uncertain,
      }
    const advance = (gap - relativeTolerance * 8) / (2 * radius)
    if (!(advance > 1e-10))
      return { safe: sign * travelled, message: '继续旋转将使边界接触、压塌或穿插' }
    travelled += advance
    progress.angle = travelled
    progress.steps++
    if (travelled > target) return message ? { safe: sign * target, message } : undefined
  }
  return { safe: sign * travelled, message: uncertain }
}
