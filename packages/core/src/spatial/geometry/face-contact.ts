/** 在统一缩放坐标中检查两个简单平面多边形是否在共享拓扑之外接触 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */
import { orient3d } from 'robust-predicates'
import { cornerTurn, getSimpleRingWinding } from './simple-ring.js'

type Point = [number, number, number]
type Pair = [number, number]
interface Plane {
  points: Point[]
  normal: Point
  first: Point
  side: (point: Point) => number
}

/* plane 已由调用方检查共面性，相同顶点引用表示同一拓扑点 */
export function preparePlanarFace(plane: Plane) {
  const weights = plane.normal.map(Math.abs)
  const axis = weights.indexOf(Math.max(...weights))
  /* p 沿主轴投影，凹面保留原始绕向 */
  function project(p: Point): Pair {
    return [p[(axis + 1) % 3]!, p[(axis + 2) % 3]!]
  }
  const ring = plane.points.map(project)
  const winding = getSimpleRingWinding(ring)
  const ranges = [0, 1, 2].map(
    /* i 为轴下标 */ (i) => {
      let min = Infinity,
        max = -Infinity
      for (const p of plane.points) {
        min = Math.min(min, p[i]!)
        max = Math.max(max, p[i]!)
      }
      return { min, max }
    },
  )
  return { ...plane, project, ring, winding, ranges }
}

type Face = ReturnType<typeof preparePlanarFace>

/* p 在有向边 a、b 的闭包围盒中，调用方已确认共线 */
function between(a: Pair, b: Pair, p: Pair) {
  return (p[0] - a[0]) * (p[0] - b[0]) <= 0 && (p[1] - a[1]) * (p[1] - b[1]) <= 0
}

/* p 在 ring 的内部或边界上时返回真，水平边不重复计数 */
function contains(ring: Pair[], p: Pair) {
  let inside = false
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length]!
    const turn = cornerTurn(a, b, p)
    if (!turn && between(a, b, p)) return true
    if (a[1] > p[1] !== b[1] > p[1] && turn === (b[1] > a[1] ? 1 : -1)) inside = !inside
  }
  return inside
}

/* 边 a、b 在目标面 face 的平面内。共面邻面同向覆盖、非共享接触和穿边都非法 */
function overlapsEdge(a: Point, b: Point, face: Face, samePlane: boolean, source: Face) {
  const p = face.project(a),
    q = face.project(b)
  for (const [i, c] of face.points.entries()) {
    const j = (i + 1) % face.points.length,
      d = face.points[j]!
    if (c === b && d === a) return samePlane && source.winding !== face.winding
    const u = face.ring[i]!,
      v = face.ring[j]!
    const left = cornerTurn(p, q, u),
      right = cornerTurn(p, q, v)
    if (c !== a && c !== b && left === 0 && between(p, q, u)) return true
    if (left * right < 0 && cornerTurn(u, v, p) * cornerTurn(u, v, q) < 0) return true
  }
  return contains(face.ring, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2])
}

/* a、b 分居目标面两侧。沿边方向投影，原点即为穿面点，全程用方向谓词计算绕数 */
function pierces(a: Point, b: Point, face: Face) {
  const delta = b.map(/* value 为边终点的第 i 轴坐标 */ (value, i) => Math.abs(value - a[i]!))
  const axis = delta.indexOf(Math.max(...delta))
  /* 选与边线性无关的两条辅助轴，任一非零侧向值都能定位共线边的端点 */
  function reference(offset: number): Point {
    const p: Point = [...a]
    const i = (axis + offset) % 3
    p[i] = p[i] === 0 ? 1 : 0
    return p
  }
  const u = reference(1),
    v = reference(2)
  let winding = 0
  let from = orient3d(...a, ...b, ...face.points.at(-1)!, ...u)
  for (const [i, d] of face.points.entries()) {
    const c = face.points[(i + face.points.length - 1) % face.points.length]!
    const to = orient3d(...a, ...b, ...d, ...u)
    const turn = orient3d(...a, ...b, ...c, ...d)
    if (!Number.isFinite(turn) || !Number.isFinite(to)) return true
    if (turn === 0) {
      if (from === 0 && to === 0) {
        if (
          Math.sign(orient3d(...a, ...b, ...c, ...v)) *
            Math.sign(orient3d(...a, ...b, ...d, ...v)) <=
          0
        )
          return true
      } else if (Math.sign(from) * Math.sign(to) <= 0) return true
    }
    if (from <= 0 && to > 0 && turn > 0) winding++
    if (from > 0 && to <= 0 && turn < 0) winding--
    from = to
  }
  return winding !== 0
}

/* source 的每条边与 target 的闭面相交，保留共顶点与反向共边 */
function crosses(source: Face, target: Face) {
  const sides = source.points.map(target.side)
  const planar = sides.every(/* s 是顶点所在半空间 */ (s) => s === 0)
  for (const [i, a] of source.points.entries()) {
    const j = (i + 1) % sides.length,
      b = source.points[j]!
    if (!sides[i]) {
      if (!target.points.includes(a) && contains(target.ring, target.project(a))) return true
      if (!sides[j] && overlapsEdge(a, b, target, planar, source)) return true
    } else if (sides[i]! * sides[j]! < 0 && pierces(a, b, target)) return true
  }
  return false
}

/* a、b 共用点表，两侧都测以覆盖凹面穿入和完全包含 */
export function invalidFaceContact(a: Face, b: Face) {
  for (const [i, r] of a.ranges.entries()) {
    const other = b.ranges[i]!
    if (r.min > other.max || r.max < other.min) return false
  }
  return crosses(a, b) || crosses(b, a)
}

/** 比较 faces 在各轴的区间总长与整体跨度之比，优先扫描覆盖较稀疏的轴 */
function sweepAxis(faces: Face[]) {
  let axis = 0
  let best = Infinity
  for (let i = 0; i < 3; i++) {
    let min = Infinity
    let max = -Infinity
    let width = 0
    for (const face of faces) {
      const range = face.ranges[i]!
      min = Math.min(min, range.min)
      max = Math.max(max, range.max)
      width += range.max - range.min
    }
    if (max > min && width / (max - min) < best) {
      best = width / (max - min)
      axis = i
    }
  }
  return axis
}

/** 扫描 faces 的闭区间，保留共边和点接触，返回按原始面序首次出现非法接触的下标 */
export function firstInvalidFaceContact(faces: Face[]) {
  const axis = sweepAxis(faces)
  const order = faces.map(
    /** index 是面在原拓扑中的位置 */ (face, index) => ({ index, ...face.ranges[axis]! }),
  )
  order.sort(/** 按区间起点排列，提前停止后续不相交的比较 */ (a, b) => a.min - b.min)
  let first = faces.length
  for (const [i, a] of order.entries()) {
    if (a.index >= first) continue
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j]!
      if (b.min > a.max) break
      if (b.index >= first) continue
      const index = Math.max(a.index, b.index)
      if (invalidFaceContact(faces[index]!, faces[Math.min(a.index, b.index)]!)) first = index
    }
  }
  return first === faces.length ? undefined : first
}
