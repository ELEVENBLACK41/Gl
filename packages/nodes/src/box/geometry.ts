/** 将 Block 面环转换为三维显示几何，并关联射线命中的三角形与拓扑面 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { BaseNode } from '@gl/core/schema'
import {
  Box3,
  BufferGeometry,
  Float32BufferAttribute,
  ShapeUtils,
  Sphere,
  Vector2,
  Vector3,
} from 'three'
import { BoxNodeSchema } from './schema.js'
import { type BlockTopology, createBoxTopology } from './topology.js'

/* ring 是按外侧绕向排列的局部角点，累加整个面环的法线，允许凹角和连续共线点 */
function faceNormal(ring: Vector3[]) {
  const normal = new Vector3()
  const a = new Vector3()
  const b = new Vector3()
  const cross = new Vector3()
  for (let i = 1; i < ring.length - 1; i++) {
    a.subVectors(ring[i]!, ring[0]!)
    b.subVectors(ring[i + 1]!, ring[0]!)
    normal.add(cross.crossVectors(a, b))
  }
  return normal.normalize()
}

/* 沿 normal 绝对分量最大的轴投影 ring，保留最大投影面积用于凹面三角化 */
function projectFace(ring: Vector3[], normal: Vector3) {
  const x = Math.abs(normal.x)
  const y = Math.abs(normal.y)
  const z = Math.abs(normal.z)
  return ring.map(
    /* point 的投影下标与原面环保持一致 */
    (point) => {
      if (x >= y && x >= z) return new Vector2(point.y, point.z)
      if (y >= z) return new Vector2(point.z, point.x)
      return new Vector2(point.x, point.y)
    },
  )
}

/* topology 已通过领域校验。局部角点使用双精度完成三角化，origin 只供显示层补偿 */
export function buildBlockGeometry(topology: BlockTopology) {
  const bounds = new Box3()
  const points = new Map<string, Vector3>()
  for (const { id, position } of topology.vertices) {
    const point = new Vector3(...position)
    bounds.expandByPoint(point)
    points.set(id, point)
  }
  const origin = bounds.getCenter(new Vector3())
  for (const point of points.values()) {
    point.sub(origin)
    const extent = Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z))
    if (!Number.isFinite(Math.fround(extent))) return null
  }

  const positions: number[] = []
  const normals: number[] = []
  const faceIds: string[] = []
  const ab = new Vector3()
  const ac = new Vector3()
  for (const face of topology.faces) {
    const ring = face.vertexIds.map(/* id 引用原面环的角点 */ (id) => points.get(id)!)
    const normal = faceNormal(ring)
    const contour = projectFace(ring, normal)
    const triangles = ShapeUtils.triangulateShape(contour, [])
    if (!triangles.length) return null
    for (const indices of triangles) {
      const a = ring[indices[0]!]!
      const b = ring[indices[1]!]!
      const c = ring[indices[2]!]!
      /* 三角化按投影平面的方向输出，恢复原面绕向以保证正面拾取与光照一致 */
      const direction = ab.subVectors(b, a).cross(ac.subVectors(c, a)).dot(normal)
      if (direction === 0) return null
      for (const point of direction > 0 ? [a, b, c] : [a, c, b]) {
        positions.push(point.x, point.y, point.z)
        normals.push(normal.x, normal.y, normal.z)
      }
      faceIds.push(face.id)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.userData.blockFaceIds = faceIds
  /* 包围体和射线都保留三角化精度，避免单精度舍入封住窄凹口 */
  geometry.boundingBox = bounds.translate(origin.clone().negate())
  geometry.boundingSphere = bounds.getBoundingSphere(new Sphere())

  /* index 是非索引网格的顶点序号，target 由 Three.js 射线检测复用 */
  function getVertexPosition(index: number, target: Vector3) {
    return target.fromArray(positions, index * 3)
  }
  return { geometry, origin, getVertexPosition }
}

/* 正式数据切换前，node 仍按原 Box 定义解释，历史扩展字段不参与渲染格式判断 */
export function buildBoxRenderModel(node: Readonly<BaseNode>) {
  const box = BoxNodeSchema.parse(node)
  try {
    const shape = buildBlockGeometry(createBoxTopology(box.size))
    return shape && { ...shape, node: box }
  } catch (error) {
    if (error instanceof RangeError) return null
    throw error
  }
}

/* geometry 属于命中的网格，faceIndex 是 Three.js 在该几何上的三角形序号 */
export function getBlockFaceId(
  geometry: BufferGeometry,
  faceIndex: number | null | undefined,
): string | undefined {
  if (faceIndex == null) return undefined
  return geometry.userData.blockFaceIds?.[faceIndex]
}
