/** 以组件锚点和锁定法向建立拖动平面，将交点差换回构件局部米制位移 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { type Camera, Matrix3, type Matrix4, Vector3 } from 'three'
import {
  createDragProjection,
  type DragBounds,
  type DragPointer,
  maxMetersPerPixel,
  minDragSin,
} from './drag-projection'

/* plane 指定活动分量，world 是包含楼层与节点变换的锚点矩阵，camera、bounds 与 start 固定按下帧 */
export function createPlaneDrag(
  plane: 'xy' | 'xz' | 'yz',
  world: Matrix4,
  camera: Camera,
  bounds: DragBounds,
  start: DragPointer,
) {
  const locked = plane === 'xy' ? 2 : plane === 'xz' ? 1 : 0
  const origin = new Vector3().setFromMatrixPosition(world)
  const inverse = new Matrix3().setFromMatrix4(world).invert()
  const normal = new Vector3()
    .setComponent(locked, 1)
    .applyNormalMatrix(inverse.clone().transpose())
  const { rayAt, inDepth, distanceLimit } = createDragProjection(camera, bounds, origin)
  const neighbor = new Vector3()
  const current = new Vector3()
  const horizontal = new Vector3()
  const vertical = new Vector3()

  /* 将 clientX、clientY 对应的正向射线与约束平面的交点写入 target */
  function intersect(clientX: number, clientY: number, target: Vector3) {
    const ray = rayAt(clientX, clientY)
    if (!ray) return false
    const cosine = normal.dot(ray.direction)
    if (Math.abs(cosine) < minDragSin) return false
    const depth = target.subVectors(origin, ray.origin).dot(normal) / cosine
    return depth > 0 && inDepth(ray.at(depth, target))
  }

  /** pointer 周围的交点同样需要稳定，target 保留中心交点，limit 限制单像素位移 */
  function stableHit({ clientX: x, clientY: y }: DragPointer, target: Vector3, limit: number) {
    if (!intersect(x, y, target)) return false
    /* dx、dy 指定屏幕方向，out 保留两侧较大的单像素位移向量 */
    function change(dx: number, dy: number, out: Vector3) {
      if (!intersect(x + dx, y + dy, out) || !intersect(x - dx, y - dy, neighbor)) return false
      out.sub(target)
      neighbor.sub(target)
      if (neighbor.lengthSq() > out.lengthSq()) out.copy(neighbor)
      return true
    }
    if (!change(1, 0, horizontal) || !change(0, 1, vertical)) return false
    /* 两个位移向量组成的雅可比矩阵，其最大奇异值是任意单位屏幕方向的最大放大率 */
    const a = horizontal.lengthSq()
    const b = horizontal.dot(vertical)
    const d = vertical.lengthSq()
    const maxSquared = (a + d + Math.hypot(a - d, 2 * b)) / 2
    return maxSquared <= limit ** 2
  }

  const initial = new Vector3()
  const valid = stableHit(start, initial, distanceLimit)

  /* pointer 每帧都相对原始抓取点计算，法向分量严格归零 */
  function measure(pointer: DragPointer) {
    if (!valid || !stableHit(pointer, current, distanceLimit)) return null
    current.sub(initial).applyMatrix3(inverse).setComponent(locked, 0)
    const distance = current.length()
    return Number.isFinite(distance) ? { local: current.toArray(), distance } : null
  }

  /** 旋转按固定精度命中，pointer 对应相对锚点的局部方向 */
  function directionAt(pointer: DragPointer) {
    if (!valid || !stableHit(pointer, current, maxMetersPerPixel)) return null
    current.sub(origin).applyMatrix3(inverse).setComponent(locked, 0)
    /* 距轴心不足一毫米时，微小指针噪声就会反转方向 */
    if (current.lengthSq() < 1e-6) return null
    return current.clone().normalize()
  }
  return { measure, directionAt }
}
