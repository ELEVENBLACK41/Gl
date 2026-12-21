/** 验证局部平面拖动的方向、累计位移、失效帧与最终释放 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { Matrix4, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { createPlaneDrag } from '../src/canvas/plane-drag'

const bounds = { left: 180, top: 72, width: 960, height: 540 }
const center = { clientX: 660, clientY: 342 }

for (const [plane, locked] of [
  ['xy', 2],
  ['xz', 1],
  ['yz', 0],
] as const) {
  /* 非零标高与旋转叠加后，指针始终从同一离网位置开始 */
  test(`${plane} 平面保留两条局部轴，锁定轴严格归零`, () => {
    const world = new Matrix4().makeRotationY(Math.PI / 2).setPosition(12, 6.5, -8)
    const origin = new Vector3().setFromMatrixPosition(world)
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 200)
    camera.position.copy(origin).add(new Vector3(6, 7, 9))
    camera.lookAt(origin)
    camera.updateMatrixWorld()
    const grab = new Vector3(0.0875, 0.0875, 0.0875).setComponent(locked, 0)
    const delta = new Vector3(1, 2, 3).setComponent(locked, 0)
    /* factor 控制局部位移倍数，投影后还原为客户端坐标 */
    function at(factor: number) {
      const p = grab.clone().addScaledVector(delta, factor).applyMatrix4(world).project(camera)
      return {
        clientX: center.clientX + (p.x * bounds.width) / 2,
        clientY: center.clientY - (p.y * bounds.height) / 2,
      }
    }
    const start = at(0)
    const end = at(1)
    const drag = createPlaneDrag(plane, world, camera, bounds, start)
    const direct = drag.measure(end)!
    expect(direct.local[locked]).toBe(0)
    for (const factor of [-1, -0.2, 0.5, 1]) {
      const result = drag.measure(at(factor))!
      for (const i of [0, 1, 2] as const)
        expect(result.local[i]).toBeCloseTo(delta.getComponent(i) * factor, 10)
      expect(result.distance).toBeCloseTo(delta.length() * Math.abs(factor), 10)
    }
    world.identity()
    camera.position.set(0, 0, 0)
    camera.updateMatrixWorld()
    expect(drag.measure(end)).toEqual(direct)
    expect(drag.measure(start)).toEqual({ local: [0, 0, 0], distance: 0 })
  })
}

/* 相机沿 −Z，YZ 平面位于右侧。中心射线平行，左半屏只能反向相交 */
test('平行、背向、越过远裁面及无效抓取不能复用前一帧', () => {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 10)
  const world = new Matrix4().makeTranslation(2, 0, -5)
  const start = { ...center, clientX: 850 }
  const drag = createPlaneDrag('yz', world, camera, bounds, start)
  expect(drag.measure({ ...start, clientY: 320 })?.distance).toBeGreaterThan(0)
  for (const clientX of [660, 659, 680, 710, 440, NaN]) {
    const invalid = { ...center, clientX }
    expect(drag.measure(invalid)).toBeNull()
    expect(createPlaneDrag('yz', world, camera, bounds, invalid).measure(start)).toBeNull()
  }
  expect(drag.measure(start)?.distance).toBe(0)
})

/* 正对平面时，沿任一方向移动一个像素的位移等于正交跨度除以像素数 */
test('平面精度按单位像素方向判断，不把横纵独立位移叠加', () => {
  const frame = { left: 0, top: 0, width: 100, height: 100 }
  const world = new Matrix4().makeTranslation(0, 0, -5)
  const start = { clientX: 50, clientY: 50 }
  const end = { clientX: 51, clientY: 50 }
  const valid = new OrthographicCamera(-7.5, 7.5, 7.5, -7.5, 0.1, 100)
  const precise = createPlaneDrag('xy', world, valid, frame, start)
  expect(precise.measure(end)?.distance).toBeCloseTo(0.15)
  expect(precise.directionAt(end)?.toArray()).toEqual([1, 0, 0])
  const coarse = new OrthographicCamera(-10.5, 10.5, 10.5, -10.5, 0.1, 100)
  const drag = createPlaneDrag('xy', world, coarse, frame, start)
  expect(drag.measure(end)?.distance).toBeCloseTo(0.21)
  expect(drag.directionAt(end)).toBeNull()
})

/** 正交视图跨度不变时，几乎侧看的平面仍会把单像素位移放大过多 */
test('正交远景保留斜视保护，放大后使用新的像素尺度', () => {
  const camera = new OrthographicCamera(-480, 480, 270, -270, 0.1, 1e6)
  const world = new Matrix4().makeRotationY((85 * Math.PI) / 180).setPosition(0, 0, -500)
  const end = { ...center, clientX: center.clientX + 1 }
  expect(createPlaneDrag('xy', world, camera, bounds, center).measure(end)).toBeNull()
  camera.zoom = 2
  camera.updateProjectionMatrix()
  const front = new Matrix4().makeTranslation(0, 0, -500)
  expect(createPlaneDrag('xy', front, camera, bounds, center).measure(end)?.distance).toBeCloseTo(
    0.5,
  )
})

/* 正交投影一米对应 100 px，越出画布仍按同一投影测量 */
test('正交平面拖动保留有符号分量，空画布无有效交点', () => {
  const camera = new OrthographicCamera(-4.8, 4.8, 2.7, -2.7, 0.1, 100)
  const world = new Matrix4().makeTranslation(0, 0, -5)
  const drag = createPlaneDrag('xy', world, camera, bounds, center)
  const result = drag.measure({ clientX: 60, clientY: 642 })!
  expect(result.local[0]).toBeCloseTo(-6)
  expect(result.local[1]).toBeCloseTo(-3)
  expect(result.local[2]).toBe(0)
  expect(
    createPlaneDrag('xy', world, camera, { ...bounds, width: 0 }, center).measure(center),
  ).toBeNull()
})
