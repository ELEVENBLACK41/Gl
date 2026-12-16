/** 检查 Block 面环的面积、共面性和闭合网格的整体朝向 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { z } from 'zod'
import type { BlockTopology } from './topology.js'
import { validateBlockTopologyLinks } from './validate-block-topology.js'

type Point = BlockTopology['vertices'][number]['position']

/* 叉积和点积包含多次乘加，按参与运算的量级估计舍入误差 */
export const relativeTolerance = 64 * Number.EPSILON
const axes = [0, 1, 2] as const
/* 依右手系排列叉积的结果轴和两个输入轴 */
const crossAxes = [
  [0, 1, 2],
  [1, 2, 0],
  [2, 0, 1],
] as const

/* 按 vertices 各轴最大绝对值选取 2 的幂作为单位，保持朝向与共面关系，减少乘积溢出或下溢 */
export function scaledPositions(vertices: BlockTopology['vertices']) {
  const units: Point = [0, 0, 0]
  for (const { position } of vertices) {
    for (const axis of axes) {
      units[axis] = Math.max(units[axis], Math.abs(position[axis]))
    }
  }
  for (const axis of axes) {
    /* 最大有限数的 log2 可能舍入到 1024，指数须限制在可表示的范围内 */
    const exponent = Math.floor(Math.log2(units[axis] || 1))
    units[axis] = 2 ** Math.min(1023, exponent)
  }
  const positions = new Map<string, Point>()
  for (const { id, position } of vertices) {
    const [x, y, z] = position
    positions.set(id, [x / units[0], y / units[1], z / units[2]])
  }
  return positions
}

/* 将 point 换算为相对 origin 的偏移，减少远离原点时的面积和体积计算误差 */
function offset(point: Point, origin: Point): Point {
  return [point[0] - origin[0], point[1] - origin[1], point[2] - origin[2]]
}

/* a 和 b 为局部向量，点积用于判断面内偏移和法线的关系 */
function dot(a: Point, b: Point) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/* scale 为叉积各分量的绝对乘积之和，delta 为点积使用的偏移向量 */
function dotScale(scale: Point, delta: Point) {
  return (
    scale[0] * Math.abs(delta[0]) + scale[1] * Math.abs(delta[1]) + scale[2] * Math.abs(delta[2])
  )
}

/* 在 face 中选靠近包围盒中心的顶点，等距时按 ids 决定起点，避免循环移位改变计算顺序 */
function faceOrigin(face: Point[], ids: string[]) {
  const min: Point = [Infinity, Infinity, Infinity]
  const max: Point = [-Infinity, -Infinity, -Infinity]
  for (const point of face) {
    for (const axis of axes) {
      min[axis] = Math.min(min[axis], point[axis])
      max[axis] = Math.max(max[axis], point[axis])
    }
  }
  const center: Point = [0, 0, 0]
  for (const axis of axes) center[axis] = (min[axis] + max[axis]) / 2
  let nearest = 0
  let distance = Infinity
  for (const [index, point] of face.entries()) {
    const delta = offset(point, center)
    const squared = dot(delta, delta)
    if (squared < distance || (squared === distance && ids[index]! < ids[nearest]!)) {
      nearest = index
      distance = squared
    }
  }
  return nearest
}

/* ring 以面首点为原点，累加各三角形的有向面积向量，凹角处保留负贡献 */
function faceAreaVector(ring: Point[]) {
  const normal: Point = [0, 0, 0]
  const scale: Point = [0, 0, 0]
  for (let i = 1; i < ring.length - 1; i++) {
    const a = ring[i]!
    const b = ring[i + 1]!
    /* 每个分量同时累加相减前的乘积绝对值，保留近共线时的误差尺度 */
    for (const [axis, u, v] of crossAxes) {
      const forward = a[u] * b[v]
      const backward = a[v] * b[u]
      normal[axis] += forward - backward
      scale[axis] += Math.abs(forward) + Math.abs(backward)
    }
  }
  return { normal, scale }
}

/* ids 为已连接的面环，positions 为缩放后的顶点表，共面与凸性判断共用同一参考点和误差尺度 */
export function blockFacePlane(ids: string[], positions: Map<string, Point>) {
  const points = ids.map(/* id 已通过连接校验 */ (id) => positions.get(id)!)
  const start = faceOrigin(points, ids)
  const first = points[start]!
  const ring: Point[] = []
  for (let i = 0; i < ids.length; i++) {
    ring.push(offset(points[(start + i) % ids.length]!, first))
  }
  const { normal, scale } = faceAreaVector(ring)

  /* point 与面使用同一缩放坐标，外侧为正，误差范围内视为共面 */
  function side(point: Point) {
    const delta = offset(point, first)
    const distance = dot(normal, delta)
    return Math.abs(distance) <= relativeTolerance * dotScale(scale, delta)
      ? 0
      : Math.sign(distance)
  }
  return { points, first, normal, scale, side }
}

/* path 指向有问题的边、面或整个面集，message 说明几何失败原因 */
function reject(path: (string | number)[], message: string) {
  return { success: false as const, error: new z.ZodError([{ code: 'custom', path, message }]) }
}

/* input 为待检查的拓扑，先验证连接，再判断非退化面与整体绕向，不判定实体支持范围 */
export function validateBlockOrientation(input: unknown) {
  const result = validateBlockTopologyLinks(input)
  if (!result.success) return result

  const { vertices, edges, faces } = result.data
  const positions = scaledPositions(vertices)
  for (const [index, edge] of edges.entries()) {
    const [start, end] = edge.vertexIds
    const a = positions.get(start)!
    const b = positions.get(end)!
    if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) {
      return reject(['edges', index, 'vertexIds'], '边的两个端点重合')
    }
  }

  const origin = positions.get(vertices[0]!.id)!
  let sixVolume = 0
  let volumeScale = 0
  for (const [index, face] of faces.entries()) {
    const path = ['faces', index, 'vertexIds']
    const ids = face.vertexIds
    const { points, first, normal, scale, side } = blockFacePlane(ids, positions)
    const twiceArea = Math.hypot(...normal)
    if (!Number.isFinite(twiceArea) || twiceArea <= relativeTolerance * Math.hypot(...scale)) {
      return reject(path, '面环的有向面积为零或超出数值范围')
    }

    /* 非退化三角形天然共面，多边形按叉积与点积的计算尺度判断共面性 */
    if (points.length > 3) {
      for (const point of points) {
        if (side(point) !== 0) {
          return reject(path, '面环的顶点不共面')
        }
      }
    }
    /* 各面与同一参考点组成的有向棱锥体积之和，保留六倍体积判断符号 */
    const delta = offset(first, origin)
    sixVolume += dot(normal, delta)
    volumeScale += dotScale(scale, delta)
  }

  if (!Number.isFinite(sixVolume) || Math.abs(sixVolume) <= relativeTolerance * volumeScale) {
    return reject(['faces'], '闭合网格的有向体积为零或超出数值范围')
  }
  if (sixVolume < 0) return reject(['faces'], '闭合网格的面整体朝内')
  return result
}
