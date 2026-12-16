/** 在固定的局部旋转平面上计算从抓取方向开始的连续有向角 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { type Camera, type Matrix4, Vector3 } from 'three'
import type { DragBounds, DragPointer } from './drag-projection'
import { createPlaneDrag } from './plane-drag'

/* axis 是局部旋转轴，world 固定锚点及朝向，camera、bounds 和 start 均取自按下帧 */
export function createRotationDrag(
  axis: 'x' | 'y' | 'z',
  world: Matrix4,
  camera: Camera,
  bounds: DragBounds,
  start: DragPointer,
) {
  const plane = axis === 'x' ? 'yz' : axis === 'y' ? 'xz' : 'xy'
  const { directionAt } = createPlaneDrag(plane, world, camera, bounds, start)
  const initial = directionAt(start)
  const cross = new Vector3()
  let previous = 0
  let turns = 0

  /* pointer 可来自移动或释放。只累积跨越 ±π 的圈数，圈内角度始终相对初始方向 */
  function measure(pointer: DragPointer) {
    if (!initial) return null
    const current = directionAt(pointer)
    if (!current) return null
    const wrapped = Math.atan2(cross.crossVectors(initial, current)[axis], initial.dot(current))
    if (wrapped - previous > Math.PI) turns--
    else if (wrapped - previous < -Math.PI) turns++
    previous = wrapped
    return { axis, angle: wrapped + turns * 2 * Math.PI }
  }

  return { measure }
}
