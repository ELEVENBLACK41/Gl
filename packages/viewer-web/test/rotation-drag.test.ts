/** 验证局部旋转弧的轴向、跨圈连续性、反拖与无效射线 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { createRotationDrag } from '../src/canvas/rotation-drag'

const bounds = { left: 180, top: 72, width: 960, height: 540 }

for (const axis of ['x', 'y', 'z'] as const) {
  /* 楼层和节点组合后，沿世界射线测得的角度仍须服从局部右手系 */
  test(`局部 ${axis} 轴旋转越过正负半圈，回到原点不累计漂移`, () => {
    const world = new Matrix4().makeRotationY(0.7).setPosition(12, 6.5, -8)
    const origin = new Vector3().setFromMatrixPosition(world)
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 200)
    camera.position.copy(origin).add(new Vector3(3, 7, 9))
    camera.lookAt(origin)
    camera.updateMatrixWorld()
    const normal = new Vector3()
    normal[axis] = 1
    const grab = new Vector3(0.2, 0.2, 0.2)
    grab[axis] = 0
    /* degrees 为绕指定局部轴的绝对转角，radius 改变鼠标与轴心的距离 */
    function pointer(degrees: number, radius = 1) {
      const p = grab
        .clone()
        .multiplyScalar(radius)
        .applyAxisAngle(normal, (degrees * Math.PI) / 180)
        .applyMatrix4(world)
        .project(camera)
      return {
        clientX: bounds.left + ((1 + p.x) * bounds.width) / 2,
        clientY: bounds.top + ((1 - p.y) * bounds.height) / 2,
      }
    }
    const start = pointer(0)
    const drag = createRotationDrag(axis, world, camera, bounds, start)
    expect(drag.measure(start)?.angle).toBe(0)
    for (const degrees of [
      95, 179, 181, 270, 355, 370, 250, 155, 10, -90, -179, -185, -200, -105, 0,
    ]) {
      const result = drag.measure(pointer(degrees, 2))
      expect(result?.axis).toBe(axis)
      expect(result?.angle).toBeCloseTo((degrees * Math.PI) / 180, 9)
    }
    expect(drag.measure(pointer(0, 0))).toBeNull()
    expect(drag.measure(pointer(15))?.angle).toBeCloseTo(Math.PI / 12, 9)
    expect(createRotationDrag(axis, world, camera, bounds, pointer(0, 0)).measure(start)).toBeNull()
  })
}

/* 相机沿负 Z 正视 XY，视线与 YZ 平面平行时不能复用旧角度 */
test('侧视旋转平面时拒绝无效抓取', () => {
  const world = new Matrix4().makeTranslation(0, 0, -5)
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 100)
  const start = { clientX: 660, clientY: 300 }
  expect(createRotationDrag('x', world, camera, bounds, start).measure(start)).toBeNull()
})
