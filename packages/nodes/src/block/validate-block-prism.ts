/** 提取并校验单个无孔竖直拉伸体的底面外环和高度，允许端面与侧面由多个共面分片组成 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { cornerTurn, getSimpleRingWinding } from '@gl/core'
import { z } from 'zod'
import type { BlockTopology } from './topology.js'
import { scaledPositions, validateBlockOrientation } from './validate-block-orientation.js'

type Point = BlockTopology['vertices'][number]['position']
type PlanPoint = [number, number]

/* index 指向原拓扑中的面，无法归属到单个面的轮廓错误只标记面集 */
function rejectPrism(message: string, index?: number) {
  const path = index === undefined ? ['faces'] : ['faces', index, 'vertexIds']
  return { success: false as const, error: new z.ZodError([{ code: 'custom', path, message }]) }
}

/* 将三维 point 投影到局部 XZ 平面 */
function project([x, , z]: Point): PlanPoint {
  return [x, z]
}

/* faces 已验证共面，非水平面在 XZ 上投影成线时为竖直面，positions 由校验和占用派生共用 */
export function hasSlopedFace(faces: BlockTopology['faces'], positions: Map<string, Point>) {
  for (const { vertexIds } of faces) {
    const first = positions.get(vertexIds[0]!)!
    const a = project(first)
    let b: PlanPoint | undefined
    let horizontal = true
    let hasArea = false
    for (const id of vertexIds) {
      const point = positions.get(id)!
      if (point[1] !== first[1]) horizontal = false
      const p = project(point)
      if (!b) {
        if (p[0] !== a[0] || p[1] !== a[1]) b = p
      } else if (cornerTurn(a, b, p) !== 0) hasArea = true
      if (!horizontal && hasArea) return true
    }
  }
  return false
}

/* next 记录侧面与底面的交线，沿顶点 ID 走完唯一外环，内部端面分片的接缝不会参与 */
function readPerimeter(next: Map<string, string>, positions: Map<string, Point>) {
  const start = next.keys().next().value
  if (start === undefined) return rejectPrism('缺少竖直拉伸体的底面外环')
  const ring: PlanPoint[] = []
  const visited = new Set<string>()
  let id = start
  while (!visited.has(id)) {
    visited.add(id)
    ring.push(project(positions.get(id)!))
    const end = next.get(id)
    if (end === undefined) return rejectPrism('底面外环没有闭合')
    id = end
  }
  if (id !== start) return rejectPrism('底面外环存在分叉')
  if (visited.size !== next.size) return rejectPrism('底面含孔洞或多个分离的轮廓')

  /* 合并同一直边上的分片端点，允许上下端面和侧面的分片方式不同 */
  const corners = ring.filter(
    /* point 与相邻两点不共线时才是外轮廓的转角 */
    (point, i) =>
      cornerTurn(
        ring[(i + ring.length - 1) % ring.length]!,
        point,
        ring[(i + 1) % ring.length]!,
      ) !== 0,
  )
  return { success: true as const, ring, corners }
}

/* 检查 side 的全部顶点是否落在由底边 a 到 b 竖直展开的有限平面内 */
function supportsSide(a: PlanPoint, b: PlanPoint, side: Point[]) {
  const axis = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 0 : 1
  const min = Math.min(a[axis], b[axis])
  const max = Math.max(a[axis], b[axis])
  const ring: PlanPoint[] = []
  for (const point of side) {
    const p = project(point)
    if (p[axis] < min || p[axis] > max || cornerTurn(a, b, p) !== 0) return false
    ring.push([p[axis], point[1]])
  }
  /* 侧面沿底边的方向与底面相反，按所选坐标轴的方向修正投影绕向 */
  return getSimpleRingWinding(ring) === Math.sign(a[axis] - b[axis])
}

/* positions 提供当前计算使用的坐标，faces 的端面内缝不参与底面轮廓 */
function collectPrism(faces: BlockTopology['faces'], positions: Map<string, Point>) {
  let minY = Infinity
  let maxY = -Infinity
  for (const [, y] of positions.values()) {
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }

  const next = new Map<string, string>()
  const sides = new Map<number, Point[]>()
  const caps = new Map<number, Point[]>()
  for (const [index, { vertexIds }] of faces.entries()) {
    const points = vertexIds.map(/* id 已经过连接校验 */ (id) => positions.get(id)!)
    const height = points[0]![1]
    if (points.every(/* point 与首点等高时属于水平面 */ (point) => point[1] === height)) {
      caps.set(index, points)
      continue
    }

    sides.set(index, points)
    for (const [i, point] of points.entries()) {
      const j = (i + 1) % points.length
      if (point[1] !== minY || points[j]![1] !== minY) continue
      const start = vertexIds[j]!
      if (next.has(start)) return rejectPrism('底面外环在同一顶点分叉', index)
      next.set(start, vertexIds[i]!)
    }
  }
  const perimeter = readPerimeter(next, positions)
  if (!perimeter.success) return perimeter
  return { ...perimeter, minY, maxY, caps, sides }
}

/* topology 已通过实体校验，用原始米制坐标保留局部偏移。按最小 X、再最小 Z 固定起角 */
export function getBlockPrismProfile(topology: BlockTopology) {
  const positions = new Map<string, Point>()
  for (const vertex of topology.vertices) positions.set(vertex.id, vertex.position)
  const prism = collectPrism(topology.faces, positions)
  if (!prism.success) throw prism.error
  const { corners, minY, maxY } = prism
  let start = 0
  for (const [i, [x, z]] of corners.entries()) {
    const [firstX, firstZ] = corners[start]!
    if (x < firstX || (x === firstX && z < firstZ)) start = i
  }
  const outer = start === 0 ? corners : [...corners.slice(start), ...corners.slice(0, start)]
  return { outer, minY, maxY }
}

/* input 先通过连接和整体朝向检查，再检查端面与侧面是否共同围成首版支持的实体 */
export function validateBlockPrism(input: unknown) {
  const result = validateBlockOrientation(input)
  if (!result.success) return result
  return checkPrismFaces(result.data, scaledPositions(result.data.vertices))
}

/* topology 已通过连接与朝向检查，positions 按各轴缩放后用于检查拉伸体边界 */
export function checkPrismFaces(topology: BlockTopology, positions: Map<string, Point>) {
  const prism = collectPrism(topology.faces, positions)
  if (!prism.success) return prism
  const { minY, maxY, ring, corners, caps, sides } = prism
  for (const [index, points] of caps) {
    const height = points[0]![1]
    if (height !== minY && height !== maxY) return rejectPrism('实体中间存在台阶或悬挑', index)
    const direction = getSimpleRingWinding(points.map(project))
    if (!direction) return rejectPrism('水平面轮廓自交或重合', index)
    if (direction !== (height === minY ? 1 : -1)) return rejectPrism('水平面朝向错误', index)
  }
  if (getSimpleRingWinding(ring) !== 1) return rejectPrism('底面外环自交、重合或方向错误')
  for (const [index, side] of sides) {
    const supported = corners.some(
      /* a 是第 i 条底边的起点，侧面必须完整落在同一条底边上方 */
      (a, i) => supportsSide(a, corners[(i + 1) % corners.length]!, side),
    )
    if (!supported) return rejectPrism('侧面自交、朝向错误或未沿底面外环竖直展开', index)
  }
  return { success: true as const, data: topology }
}
