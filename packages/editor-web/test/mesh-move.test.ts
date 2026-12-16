/** 回归组件位移的活动分量、距离与相对步进 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { resolveMeshMove, resolveMeshScale } from '../src/tools/snapping/mesh-move'
import { snapRotationAngle } from '../src/tools/snapping/snapping-shortcuts'

/* 跨过半圈后仍按累计角吸附，Alt 释放时直接使用当前测量 */
test('旋转步进为 15°，自由模式保留原始弧度', () => {
  for (const degrees of [11, -11, 191, -191, 371]) {
    const raw = (degrees * Math.PI) / 180
    expect(snapRotationAngle(raw, true)).toBe(raw)
    expect((snapRotationAngle(raw, false) * 180) / Math.PI).toBeCloseTo(
      Math.round(degrees / 15) * 15,
      10,
    )
  }
})

/* 位移相对抓取点计算，倍率切档与临时自由缩放不能沿用上一档取整结果 */
test('局部缩放倍率保留未选轴，回零恢复 100%，零和负倍率交给命令拒绝', () => {
  const drag = { constraint: 'scale-x', scaleLength: 0.35 } as const
  expect(resolveMeshScale(drag, 0, 0.5)?.factors).toEqual([1, 1, 1])
  expect(resolveMeshScale(drag, 0.21, 0.5)?.factors).toEqual([1.5, 1, 1])
  expect(resolveMeshScale(drag, 0.21, 0.1)?.factor).toBe(1.6)
  expect(resolveMeshScale(drag, 0.21)?.factor).toBeCloseTo(1.6)
  expect(resolveMeshScale({ ...drag, constraint: 'scale-y' }, -0.175)?.factors).toEqual([1, 0.5, 1])
  expect(resolveMeshScale({ ...drag, constraint: 'scale-z' }, 0.175)?.factors).toEqual([1, 1, 1.5])
  expect(resolveMeshScale(drag, -0.35, 0.5)?.factor).toBe(0)
  expect(resolveMeshScale(drag, -0.7)?.factor).toBe(-1)
  expect(resolveMeshScale({ ...drag, constraint: 'rotate-x' }, 0.1)).toBeNull()
})

/* 同一份原始向量在三个局部平面分别锁定不同分量 */
test('平面距离只包含约束开放的分量', () => {
  const raw = { local: [1, 2, 3], distance: Math.sqrt(14) } as const
  for (const [plane, expected] of [
    ['xy', [1, 2, 0]],
    ['xz', [1, 0, 3]],
    ['yz', [0, 2, 3]],
  ] as const) {
    expect(resolveMeshMove(plane, raw)).toEqual({
      local: expected,
      distance: Math.hypot(...expected),
    })
  }
})

/* 与整件网格及 Pascal 一致，半档沿数轴正向舍入 */
test('正负半档遵循同一网格舍入规则', () => {
  const raw = { local: [-0.25, 0, 0.25], distance: Math.hypot(0.25, 0.25) } as const
  expect(resolveMeshMove('xz', raw, 0.5).local).toEqual([0, 0, 0.5])
})

/* 先切换步长再临时自由移动，不得用上次取整的结果继续计算 */
test('负位移、离网抓取、切档和归零始终从累计位移求解', () => {
  const raw = { local: [-0.36, 0, 0.29], distance: Math.hypot(-0.36, 0.29) } as const
  expect(resolveMeshMove('xz', raw, 0.5).local).toEqual([-0.5, 0, 0.5])
  expect(resolveMeshMove('xz', raw, 0.25).local).toEqual([-0.25, 0, 0.25])
  expect(resolveMeshMove('xz', raw)).toEqual(raw)
  expect(resolveMeshMove('x', raw, 0.1)).toEqual({ local: [-0.4, 0, 0], distance: -0.4 })
  expect(resolveMeshMove('yz', { local: [0, -0.01, 0.01], distance: 0.014 }, 0.05)).toEqual({
    local: [0, 0, 0],
    distance: 0,
  })
})
