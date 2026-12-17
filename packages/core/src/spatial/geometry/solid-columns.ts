/** 将闭合多面体按俯视面覆盖分区，保留每层上下表面之间的真实凸片 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */
import { difference, intersection, union } from 'polyclip-ts'
import type { ConvexPolyhedron } from '../collision/aabb.js'
import { convexParts, type FloorPlanPoint, type FloorPlanRing } from '../collision/polygon.js'
import { getSimpleRingWinding } from './simple-ring.js'

type Polygon = [number, number][][]
type Point = [number, number, number]
interface Surface {
  ring: Polygon
  up: boolean
  height: (point: FloorPlanPoint) => number
}

/* points 按外向面环排列，竖直面在平面没有面积，其他面由局部平面方程还原高度 */
function surface(points: Point[]): Surface | null {
  const ring = points.map(/* p 的水平投影 */ (p): [number, number] => [p[0], p[2]])
  const a = points[0]!
  let nx = 0,
    ny = 0,
    nz = 0
  for (let i = 2; i < points.length; i++) {
    const b = points[i - 1]!,
      c = points[i]!
    const x = b[0] - a[0],
      y = b[1] - a[1],
      z = b[2] - a[2]
    const u = c[0] - a[0],
      v = c[1] - a[1],
      w = c[2] - a[2]
    const det = z * u - x * w
    if (Math.abs(det) > Math.abs(ny)) {
      nx = y * w - z * v
      ny = det
      nz = x * v - y * u
    }
  }
  if (!ny) return null
  const winding = getSimpleRingWinding(ring)
  if (!winding) throw new RangeError('非竖直面投影退化')
  return {
    ring: [[...ring, ring[0]!]],
    up: winding < 0,
    /* x、z 为分区内插值点，原始角点直接沿用原高度 */
    height([x, z]) {
      for (const point of points) if (point[0] === x && point[2] === z) return point[1]
      return a[1] - ((x - a[0]) * nx + (z - a[2]) * nz) / ny
    },
  }
}

/* polygon 的环来自裁剪库，去掉重复闭合点后交给平面显示和凸片分解 */
function openPolygon(polygon: Polygon) {
  const rings = polygon.map(/* ring 首尾重复 */ (ring) => ring.slice(0, -1))
  const outer = rings.shift()!
  if (
    !getSimpleRingWinding(outer) ||
    rings.some(/* hole 为内环 */ (hole) => !getSimpleRingWinding(hole))
  )
    throw new RangeError('投影分区不是简单环')
  return rings.length ? { outer, holes: rings } : { outer }
}

/* ring 是凸分区，low、high 是该层的下表面和上表面。楔尖上下端共用同一点 */
function column(ring: FloorPlanRing, low: Surface, high: Surface): ConvexPolyhedron {
  const vertices: Point[] = [],
    bottom: number[] = [],
    top: number[] = []
  for (const p of ring) {
    const min = low.height(p),
      max = high.height(p)
    const error = 128 * Number.EPSILON * Math.max(Math.abs(min), Math.abs(max), 1)
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min - error)
      throw new RangeError('分区高度无法可靠计算')
    const index = vertices.push([p[0], min, p[1]]) - 1
    bottom.push(index)
    top.push(Math.abs(max - min) <= error ? index : vertices.push([p[0], max, p[1]]) - 1)
  }
  if (vertices.length === ring.length) throw new RangeError('分区高度退化')
  const faces = [bottom, [...top].reverse()]
  for (const [i, a] of bottom.entries()) {
    const j = (i + 1) % bottom.length
    const side = [...new Set([a, top[i]!, top[j]!, bottom[j]!])]
    if (side.length >= 3) faces.push(side)
  }
  return { vertices, faces }
}

/* faces 已通过实体校验。在同一投影分区内表面不穿插，可按内部点高度从下往上成对处理 */
export function buildSolidColumns(faces: Point[][]) {
  const surfaces: Surface[] = []
  /* 同高同向的水平分片共享高度方程，合并后避免上下分片互相切割 */
  const horizontal = new Map<string, Surface[]>()
  for (const points of faces) {
    const s = surface(points)
    if (!s) continue
    const y = points[0]![1]
    if (points.some(/* p 不等高时保留独立斜面 */ (p) => p[1] !== y)) {
      surfaces.push(s)
      continue
    }
    const key = String(y) + (s.up ? 'up' : 'down')
    const group = horizontal.get(key) ?? []
    group.push(s)
    horizontal.set(key, group)
  }
  for (const group of horizontal.values()) {
    const first = group[0]!
    if (group.length === 1) {
      surfaces.push(first)
      continue
    }
    const merged = union(
      first.ring,
      ...group.slice(1).map(/* part 是同层分片 */ (part) => part.ring),
    )
    for (const ring of merged) surfaces.push({ ...first, ring })
  }
  if (!surfaces.length) throw new RangeError('缺少有效投影')
  const up = surfaces.filter(/* s 是上表面 */ (s) => s.up)
  const down = surfaces.filter(/* s 是下表面 */ (s) => !s.up)
  if (!up.length || !down.length) throw new RangeError('实体缺少上表面或下表面')
  /* 闭壳只有一个上表面或下表面时，另一侧各面天然分区，避免重复裁剪同一底板 */
  const base = up.length === 1 ? up[0] : down.length === 1 ? down[0] : undefined
  const opposite = base?.up ? down : up
  const outlines = base
    ? [base.ring]
    : union(up[0]!.ring, ...up.slice(1).map(/* s 的投影属于实体 */ (s) => s.ring))
  if (outlines.length !== 1) throw new RangeError('实体投影未连成单个轮廓')
  const footprint = openPolygon(outlines[0]!)
  let cells: { polygon: Polygon; layers: Surface[] }[] = base
    ? opposite.map(/* s 与唯一对面围成一个占用层 */ (s) => ({ polygon: s.ring, layers: [base, s] }))
    : [{ polygon: outlines[0]!, layers: [] }]
  if (!base) {
    for (const s of surfaces) {
      const next: typeof cells = []
      for (const cell of cells) {
        const overlap = intersection(cell.polygon, s.ring)
        if (!overlap.length) {
          next.push(cell)
          continue
        }
        for (const polygon of overlap) next.push({ polygon, layers: [...cell.layers, s] })
        for (const polygon of difference(cell.polygon, s.ring))
          next.push({ polygon, layers: cell.layers })
      }
      cells = next
    }
  }
  const parts: ConvexPolyhedron[] = []
  for (const { polygon, layers } of cells) {
    if (!layers.length || layers.length % 2) throw new RangeError('投影分区缺少成对的上下表面')
    const pieces = convexParts(openPolygon(polygon))
    if (!pieces.length) throw new RangeError('无法剖分实体投影')
    for (const { ring } of pieces) {
      const center: [number, number] = [0, 0]
      for (const [x, z] of ring) {
        center[0] += x / ring.length
        center[1] += z / ring.length
      }
      layers.sort(/* a、b 为同一铅垂线穿过的表面 */ (a, b) => a.height(center) - b.height(center))
      for (let i = 0; i < layers.length; i += 2) {
        const low = layers[i]!,
          high = layers[i + 1]!
        if (low.up || !high.up || low.height(center) >= high.height(center))
          throw new RangeError('实体上下表面次序错误')
        parts.push(column(ring, low, high))
      }
    }
  }
  if (!parts.length) throw new RangeError('未生成有效占用体')
  return { footprint, parts }
}
