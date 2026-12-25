/** 将同一条弧墙的平面墙带连接成一个带连续侧面法线和独立封边的索引网格 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, intersectArcBand } from '@gl/core'
import { BufferAttribute, BufferGeometry, Matrix4, type Mesh, Ray, Vector3 } from 'three'
import { getWallCurveFrame, type WallCurveFootprint } from './wall-curve.js'

/** footprint 和 height 与显示网格同源，射线在以弦中点为原点的局部空间求交 */
export function createWallCurveRaycast(
  footprint: WallCurveFootprint,
  height: number,
): Mesh['raycast'] {
  const { curve, arcBand } = footprint
  const [nx, nz] = curve.chord.normal
  const midpoint: FloorPlanPoint = [-nx * curve.curveOffset, -nz * curve.curveOffset]
  const local = { ...arcBand!, midpoint }
  const inverse = new Matrix4()
  const ray = new Ray()
  /** raycaster 提供世界射线和裁剪范围，hits 接收原网格及世界命中坐标 */
  return function (this: Mesh, raycaster, hits) {
    inverse.copy(this.matrixWorld).invert()
    ray.copy(raycaster.ray).recast(raycaster.near).applyMatrix4(inverse)
    const t = intersectArcBand(local, height, ray.origin.toArray(), ray.direction.toArray())
    if (t === null) return
    const point = ray.at(t, new Vector3()).applyMatrix4(this.matrixWorld)
    const distance = point.distanceTo(raycaster.ray.origin)
    if (distance <= raycaster.far) hits.push({ distance, point, object: this })
  }
}

/** footprint 按右侧正序、左侧逆序排列，height 为墙高，slots 沿用墙渲染器的材质槽 */
export function buildWallCurveMesh(
  { outer, curve, arcBand }: WallCurveFootprint,
  height: number,
  slots: { cap: number; a: number; b: number },
) {
  const [cx, cz] = curve.chord.center
  const count = outer.length / 2
  const segments = count - 1
  const mesh = new BufferGeometry()
  /* 每个截面在两个侧面和顶底各用一对顶点，两个端盖再独立使用八个顶点 */
  const positions = new Float32Array((8 * count + 8) * 3)
  const normals = new Float32Array(positions.length)
  const indices = new Uint16Array((4 * segments + 2) * 6)
  let vertex = 0
  let index = 0

  /** point 是墙带上的楼层点，y 是相对楼层的高度，nx、ny、nz 是外法向分量 */
  function add(point: FloorPlanPoint, y: number, nx: number, ny: number, nz: number) {
    const offset = vertex++ * 3
    positions[offset] = point[0] - cx
    positions[offset + 1] = y
    positions[offset + 2] = point[1] - cz
    normals[offset] = nx
    normals[offset + 1] = ny
    normals[offset + 2] = nz
  }

  /** a、b、c、d 为从墙外观察时逆时针排列的四个顶点索引 */
  function quad(a: number, b: number, c: number, d: number) {
    indices[index++] = a
    indices[index++] = b
    indices[index++] = c
    indices[index++] = a
    indices[index++] = c
    indices[index++] = d
  }

  /* A 面沿正法向，B 面沿负法向。相邻段共享两点，弧面照明不会出现竖缝 */
  for (const sign of [1, -1]) {
    const first = index
    for (let i = 0; i < count; i++) {
      const point = outer[sign > 0 ? outer.length - 1 - i : i]!
      /* 斜接后同一截面的两个顶点不再共用径向，从弧中点计算各自的法线 */
      let [nx, nz] = getWallCurveFrame(curve, i / segments)!.normal
      if (arcBand?.ends) {
        const arc = curve.arc!
        const r = arc.radius - sign * arc.sign * curve.chord.halfThickness
        nx = (arc.radius * curve.chord.normal[0] - arc.sign * (point[0] - curve.midpoint[0])) / r
        nz = (arc.radius * curve.chord.normal[1] - arc.sign * (point[1] - curve.midpoint[1])) / r
      }
      const base = vertex
      add(point, sign > 0 ? 0 : height, sign * nx, 0, sign * nz)
      add(point, sign > 0 ? height : 0, sign * nx, 0, sign * nz)
      if (i) quad(base - 2, base, base + 1, base - 1)
    }
    mesh.addGroup(first, index - first, sign > 0 ? slots.a : slots.b)
  }

  const caps = index
  /* 顶底逐段封口，避免凹形墙带在弦上生成跨越空白的三角形 */
  for (const sign of [1, -1]) {
    const y = sign > 0 ? height : 0
    for (let i = 0; i < count; i++) {
      const base = vertex
      const left = outer[outer.length - 1 - i]!
      const right = outer[i]!
      add(sign > 0 ? left : right, y, 0, sign, 0)
      add(sign > 0 ? right : left, y, 0, sign, 0)
      if (i) quad(base - 2, base, base + 1, base - 1)
    }
  }
  /* 端盖沿实际接缝计算法线，不与弧面共用顶点 */
  for (const i of [0, segments]) {
    const sign = i === 0 ? -1 : 1
    const left = outer[outer.length - 1 - i]!
    const right = outer[i]!
    const length = Math.hypot(left[0] - right[0], left[1] - right[1])
    const tx = (left[1] - right[1]) / length
    const tz = (right[0] - left[0]) / length
    const base = vertex
    add(right, 0, sign * tx, 0, sign * tz)
    add(left, 0, sign * tx, 0, sign * tz)
    add(left, height, sign * tx, 0, sign * tz)
    add(right, height, sign * tx, 0, sign * tz)
    if (i === 0) quad(base, base + 1, base + 2, base + 3)
    else quad(base, base + 3, base + 2, base + 1)
  }
  mesh.addGroup(caps, index - caps, slots.cap)
  mesh.setAttribute('position', new BufferAttribute(positions, 3))
  mesh.setAttribute('normal', new BufferAttribute(normals, 3))
  mesh.setIndex(new BufferAttribute(indices, 1))
  return mesh
}
