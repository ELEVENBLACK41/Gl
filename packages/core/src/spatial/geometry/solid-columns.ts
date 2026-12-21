/** 将闭合多面体按俯视面覆盖分区，保留每层上下表面之间的真实凸片 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */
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

/** polygon 的外环包含所有内孔。仅将无孔、四边均与坐标轴平行的简单环识别为矩形 */
function projectionBounds(polygon: Polygon) {
  const ring = polygon[0]!
  let left = Infinity
  let right = -Infinity
  let back = Infinity
  let front = -Infinity
  let rectangle = polygon.length === 1 && ring.length === 5
  for (const [i, [x, z]] of ring.entries()) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    back = Math.min(back, z)
    front = Math.max(front, z)
    if (i && x !== ring[i - 1]![0] && z !== ring[i - 1]![1]) rectangle = false
  }
  return { left, right, back, front, rectangle }
}

type Bounds = ReturnType<typeof projectionBounds>
type Cell = { polygon: Polygon; layers: number[] }

/** a、b 为投影包围盒，共边和共点没有覆盖面积，窄条不能按摆放容差忽略 */
function separatedBounds(a: Bounds, b: Bounds) {
  return a.right <= b.left || b.right <= a.left || a.front <= b.back || b.front <= a.back
}

/** left、right 是 X 边界，back、front 是 Z 边界。沿裁剪库的外环绕序从左后角闭合 */
function rectangleRing(left: number, right: number, back: number, front: number): Polygon {
  return [
    [
      [left, back],
      [right, back],
      [right, front],
      [left, front],
      [left, back],
    ],
  ]
}

/** a 为原分区，b 为裁剪面。交集贯穿任一轴时，差集至多为两条矩形，拐角和内孔交给通用裁剪 */
function cutRectangle(a: Bounds, b: Bounds) {
  const left = Math.max(a.left, b.left)
  const right = Math.min(a.right, b.right)
  const back = Math.max(a.back, b.back)
  const front = Math.min(a.front, b.front)
  const rest: Polygon[] = []
  if (back === a.back && front === a.front) {
    if (a.left < left) rest.push(rectangleRing(a.left, left, back, front))
    if (a.right > right) rest.push(rectangleRing(right, a.right, back, front))
  } else if (left === a.left && right === a.right) {
    if (a.back < back) rest.push(rectangleRing(left, right, a.back, back))
    if (a.front > front) rest.push(rectangleRing(left, right, front, a.front))
  } else return
  return { overlap: [rectangleRing(left, right, back, front)], rest }
}

/** 将 outline 按 surfaces 的覆盖关系拆分。分区只保存面序号，预览改变高度后仍用当前面方程 */
function partition(outline: Polygon, surfaces: Patch[]) {
  let cells: (Cell & { bounds: Bounds })[] = [
    { polygon: outline, layers: [], bounds: projectionBounds(outline) },
  ]
  for (const s of surfaces) {
    const b = projectionBounds(s.ring)
    const next: typeof cells = []
    for (const cell of cells) {
      const a = cell.bounds
      if (separatedBounds(a, b)) {
        next.push(cell)
        continue
      }
      const cut = a.rectangle && b.rectangle ? cutRectangle(a, b) : undefined
      const overlap = cut?.overlap ?? intersection(cell.polygon, s.ring)
      if (!overlap.length) {
        next.push(cell)
        continue
      }
      for (const polygon of overlap)
        next.push({ polygon, layers: [...cell.layers, s.layer], bounds: projectionBounds(polygon) })
      for (const polygon of cut?.rest ?? difference(cell.polygon, s.ring))
        next.push({ polygon, layers: cell.layers, bounds: projectionBounds(polygon) })
    }
    cells = next
  }
  return cells
}

/** 合并前每条路径属于同高同向的一组，合并后的每个连通区域仍指向原组的高度方程 */
type Projection = { up: boolean; paths: Polygon }
type Patch = { layer: number; ring: Polygon; up: boolean }

/** polygon 只接受无孔简单环，从最小 X、Z 的角点逆时针排列，消除上下表面起点和朝向差异 */
function orderedOutline(polygon: Polygon) {
  if (polygon.length !== 1) return
  const path = polygon[0]!.slice(0, -1)
  const winding = getSimpleRingWinding(path)
  if (!winding) return
  if (winding < 0) path.reverse()
  let start = 0
  for (const [i, [x, z]] of path.entries()) {
    const [left, back] = path[start]!
    if (x < left || (x === left && z < back)) start = i
  }
  return [...path.slice(start), ...path.slice(0, start), path[start]!]
}

/** a、b 已统一起点和绕序。比较完整点序，使包围盒相同的不同分片也能按轮廓配对 */
function compareOutlines(a: Polygon[0], b: Polygon[0]) {
  const count = Math.min(a.length, b.length)
  for (let i = 0; i < count; i++) {
    const order = a[i]![0] - b[i]![0] || a[i]![1] - b[i]![1]
    if (order) return order
  }
  return a.length - b.length
}

/** up、down 的分片若逐对同形且各对互不覆盖，分片本身就是分区。悬挑、内孔及错缝仍走通用裁剪 */
function pairedCells(up: Patch[], down: Patch[]): Cell[] | undefined {
  if (up.length !== down.length) return
  /** patches 按轮廓排序，首点的 X 同时是该片左边界，便于提前结束相交筛选 */
  function ordered(patches: Patch[]) {
    const result = []
    for (const patch of patches) {
      const path = orderedOutline(patch.ring)
      if (!path) return
      result.push({ patch, path, bounds: projectionBounds(patch.ring) })
    }
    return result.sort(/** a、b 同属上表面或下表面 */ (a, b) => compareOutlines(a.path, b.path))
  }
  const tops = ordered(up)
  const bottoms = ordered(down)
  if (!tops || !bottoms) return
  const cells: Cell[] = []
  for (const [i, { patch, path, bounds }] of tops.entries()) {
    const bottom = bottoms[i]!
    if (compareOutlines(path, bottom.path)) return
    for (let j = i + 1; j < tops.length; j++) {
      const next = tops[j]!
      if (next.bounds.left >= bounds.right) break
      /** 斜向分支可能只与邻面共边，但包围盒已相交。只有投影实际重叠才需要重新分层 */
      if (!separatedBounds(bounds, next.bounds) && intersection(patch.ring, next.patch.ring).length)
        return
    }
    cells.push({ polygon: [path], layers: [bottom.patch.layer, patch.layer] })
  }
  return cells
}

/** 每组连续候选只保留最近一次二维分区，既不保存三维顶点，也不持有高度函数 */
const projections = new WeakMap<object, { inputs: Projection[]; outline: Polygon; cells: Cell[] }>()

/** 比对上次分区 inputs 和当前 groups 的分组、方向及完整点序，坐标不取整也不引入容差 */
function sameProjection(inputs: Projection[], groups: Surface[][]) {
  if (inputs.length !== groups.length) return false
  for (const [i, { paths, up }] of inputs.entries()) {
    const group = groups[i]!
    if (up !== group[0]!.up || paths.length !== group.length) return false
    for (const [j, path] of paths.entries()) {
      const next = group[j]!.ring[0]!
      if (path.length !== next.length) return false
      for (let k = 0; k < path.length; k++) {
        if (!Object.is(path[k]![0], next[k]![0]) || !Object.is(path[k]![1], next[k]![1]))
          return false
      }
    }
  }
  return true
}

/** groups 由独立斜面和同高水平分片组成。key 只限定查找范围，分组或投影变化时重算并集与覆盖 */
function projectedCells(groups: Surface[][], key?: object) {
  const previous = key && projections.get(key)
  if (previous && sameProjection(previous.inputs, groups)) return previous
  const surfaces: Patch[] = []
  for (const [layer, group] of groups.entries()) {
    const first = group[0]!
    const merged =
      group.length === 1
        ? [first.ring]
        : union(first.ring, ...group.slice(1).map(/** part 是同层分片 */ (part) => part.ring))
    for (const ring of merged) surfaces.push({ layer, ring, up: first.up })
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
    : union(up[0]!.ring, ...up.slice(1).map(/** s 的投影属于实体 */ (s) => s.ring))
  if (outlines.length !== 1) throw new RangeError('实体投影未连成单个轮廓')
  const outline = outlines[0]!
  const cells = base
    ? opposite.map(
        /** s 与唯一对面围成一个占用层 */ (s) => ({
          polygon: s.ring,
          layers: [base.layer, s.layer],
        }),
      )
    : (pairedCells(up, down) ?? partition(outline, surfaces))
  if (key) {
    const inputs = groups.map(
      /** 合并前各面只有一个外环，投影点由本次计算独立创建 */ (group) => ({
        up: group[0]!.up,
        paths: group.map(/** s 对应一个原始面 */ (s) => s.ring[0]!),
      }),
    )
    projections.set(key, { inputs, outline, cells })
  }
  return { outline, cells }
}

/** faces 已通过实体校验，projectionKey 可选，只复用二维覆盖关系。每次按当前高度重新排序和配对 */
export function buildSolidColumns(faces: Point[][], projectionKey?: object) {
  const groups: Surface[][] = []
  /* 同高同向的水平分片共享高度方程，合并后避免上下分片互相切割 */
  const horizontal = new Map<string, Surface[]>()
  for (const points of faces) {
    const s = surface(points)
    if (!s) continue
    const y = points[0]![1]
    if (points.some(/* p 不等高时保留独立斜面 */ (p) => p[1] !== y)) {
      groups.push([s])
      continue
    }
    const key = String(y) + (s.up ? 'up' : 'down')
    const group = horizontal.get(key) ?? []
    group.push(s)
    horizontal.set(key, group)
  }
  for (const group of horizontal.values()) groups.push(group)
  const { outline, cells } = projectedCells(groups, projectionKey)
  /** 调用方可修改返回的占地顶点，避免污染下一帧的缓存 */
  const footprint = openPolygon(projectionKey ? structuredClone(outline) : outline)
  const parts: ConvexPolyhedron[] = []
  for (const { polygon, layers: indices } of cells) {
    const layers = indices.map(/** index 对应本帧同一组的高度方程 */ (index) => groups[index]![0]!)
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
