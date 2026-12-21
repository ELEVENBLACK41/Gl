/** 回归单轴手柄的局部方向、偏心抓取、固定起点和退化射线 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { Matrix4, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { createAxisDrag } from '../src/canvas/axis-drag'

const bounds = { left: 180, top: 72, width: 960, height: 540 }
const center = { clientX: 660, clientY: 342 }

/** 以视口中心为面心，将各朝向外法线映射到挤出使用的局部 Z 轴 */
test('拉远相机后各方向仍可沿外法线挤出，保留米制距离和反拖方向', () => {
  const camera = new PerspectiveCamera(45, bounds.width / bounds.height, 0.1, 1e6)
  camera.position.set(0, 20, 14).setLength(500)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  for (const normal of [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]) {
    const world = new Matrix4().lookAt(normal, new Vector3(), new Vector3(1, 1, 0))
    const drag = createAxisDrag('z', world, camera, bounds, center)
    for (const distance of [8, 25, -2, 0]) {
      const end = pointer(camera, normal.clone().multiplyScalar(distance))
      expect(drag.measure(end)?.distance).toBeCloseTo(distance, 8)
    }
  }
})

/** 远景单轴移动可以跨米拖动，固定杆长的缩放不能把相同输入换成突变的倍率 */
test('远景位移和缩放使用各自的精度限制', () => {
  const camera = new OrthographicCamera(-480, 480, 270, -270, 0.1, 100)
  const world = new Matrix4().makeTranslation(0, 0, -5)
  const end = { ...center, clientX: center.clientX + 2 }
  expect(createAxisDrag('x', world, camera, bounds, center).measure(end)?.distance).toBeCloseTo(2)
  expect(createAxisDrag('x', world, camera, bounds, center, 'scale').measure(end)).toBeNull()
})

/** 视线和挤出轴仍有约 5.7° 夹角，但每个像素对应的轴向距离已放大约十倍 */
test('远景仍拒绝近轴放大，不能随指针离开起点恢复失效手势', () => {
  const camera = new PerspectiveCamera(45, bounds.width / bounds.height, 0.1, 1e6)
  const origin = new Vector3(50, 0, -500)
  const world = new Matrix4().setPosition(origin)
  const drag = createAxisDrag('z', world, camera, bounds, pointer(camera, origin))
  expect(drag.initialParameter).toBeNull()
  expect(drag.measure({ ...center, clientX: 920 })).toBeNull()
})

/* camera 投影世界点 world，按分屏画布的实际偏移生成原生指针坐标 */
function pointer(camera: PerspectiveCamera, world: Vector3) {
  const projected = world.clone().project(camera)
  return {
    clientX: center.clientX + (projected.x * bounds.width) / 2,
    clientY: center.clientY - (projected.y * bounds.height) / 2,
  }
}

for (const axis of ['x', 'y', 'z'] as const) {
  /* 旋转后的局部 +X 指向世界 −Z，顶面高度由楼层 4 m、节点 0.5 m 和局部 2 m 叠加 */
  test(`局部 ${axis} 轴只取有符号累计位移，帧数与抓取偏移不影响结果`, () => {
    const origin = new Vector3(12, 6.5, -8)
    const world = new Matrix4().makeRotationY(Math.PI / 2).setPosition(origin)
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 200)
    camera.position.copy(origin).add(new Vector3(6, 7, 9))
    camera.lookAt(origin)
    camera.updateMatrixWorld()
    /* distance 是距离手柄锚点的局部米数 */
    function at(distance: number) {
      const point = new Vector3()
      point[axis] = distance
      return pointer(camera, point.applyMatrix4(world))
    }
    const start = at(0.23)
    const end = at(1.23)
    const drag = createAxisDrag(axis, world, camera, bounds, start)
    expect(drag.initialParameter).toBeCloseTo(0.23, 10)
    expect(drag.measure(start)?.distance).toBe(0)
    const direct = drag.measure(end)
    expect(direct?.distance).toBeCloseTo(1, 10)
    for (const amount of [-1, -0.2, 0.1, 0.35, 0.8]) {
      const result = drag.measure(at(0.23 + amount))!
      expect(result.distance).toBeCloseTo(amount, 10)
      expect(result.local).toEqual(
        ['x', 'y', 'z'].map(
          /* 只有活动轴接收位移，其他分量严格为零 */
          (key) => (key === axis ? result.distance : 0),
        ),
      )
    }
    world.identity()
    camera.position.set(0, 0, 0)
    camera.updateMatrixWorld()
    expect(drag.measure(end)).toEqual(direct)
    expect(drag.measure(start)?.local).toEqual([0, 0, 0])
  })
}

/* 轴线接近视线、射线交点位于相机后方时均无解，不能沿用上一帧 */
test('无效按下和无效释放不会产生有效位移', () => {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 100)
  const world = new Matrix4().makeTranslation(1, 0, -5)
  const start = pointer(camera, new Vector3(1, 0, -5))
  const near = pointer(camera, new Vector3(0.001, 0, -5))
  const behind = pointer(camera, new Vector3(-1, 0, -5))
  const drag = createAxisDrag('z', world, camera, bounds, start)
  expect(drag.measure(pointer(camera, new Vector3(1, 0, -4)))?.distance).toBeCloseTo(1)
  for (const invalid of [center, near, behind, { ...center, clientX: NaN }]) {
    expect(drag.measure(invalid)).toBeNull()
    expect(createAxisDrag('z', world, camera, bounds, invalid).measure(start)).toBeNull()
  }
})

/* 两条射线都在 YZ 平面，最近点严格位于相机原点，不能因舍入差异得到正深度 */
test('射线最近点位于相机原点时相邻释放位置一致无效', () => {
  const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 1e6)
  const world = new Matrix4().makeTranslation(2, 0, -5)
  const drag = createAxisDrag('z', world, camera, bounds, { clientX: 932, clientY: 342 })
  expect(drag.initialParameter).not.toBeNull()
  for (const clientY of [100, 102]) {
    expect(drag.measure({ clientX: 660, clientY })).toBeNull()
  }
})

/* 指针远离轴投影后，轴上点可见也不能保证当前射线求解稳定 */
test('偏离投影轴后相邻像素产生米级跳变时拒绝测量', () => {
  const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 1e6)
  const world = new Matrix4().makeTranslation(2, 0, -5)
  const drag = createAxisDrag('z', world, camera, bounds, { clientX: 932, clientY: 342 })
  expect(drag.initialParameter).not.toBeNull()
  for (const clientX of [661, 662, 663]) {
    expect(drag.measure({ clientX, clientY: 365 })).toBeNull()
  }
})

/* 近轴远景下手柄投影不足一像素，旧的 2° 判断会让一像素产生一米以上的跳变 */
test('近轴视角还要按实际画布像素排除不稳定输入', () => {
  const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 1e6)
  const world = new Matrix4().makeTranslation(0.95, 0, -25)
  const drag = createAxisDrag('z', world, camera, bounds, { clientX: 685, clientY: 342 })
  expect(drag.measure({ clientX: 684, clientY: 342 })).toBeNull()
  expect(drag.initialParameter).toBeNull()
})

/* 指针落在轴杆边缘并横向偏离时，最近参数消除与轴垂直的分量 */
test('正交相机下偏离轴心抓取仍以按下位置为零', () => {
  const camera = new OrthographicCamera(-4.8, 4.8, 2.7, -2.7, 0.1, 100)
  const world = new Matrix4().makeTranslation(0, 0, -5)
  const drag = createAxisDrag('x', world, camera, bounds, { clientX: 680, clientY: 344 })
  expect(drag.measure({ clientX: 780, clientY: 385 })?.distance).toBeCloseTo(1)
  expect(createAxisDrag('z', world, camera, bounds, center).initialParameter).toBeNull()
})
