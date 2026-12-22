/** 验证独立墙的有向弓高、有限弧投影、墙带几何和可视采样精度 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, getSimpleRingWinding } from '@gl/core'
import { expect, test } from 'vitest'
import { getWallGeometry } from '../src/wall/geometry.js'
import { buildWallRing } from '../src/wall/plan.js'
import {
  buildWallCurveRing,
  getWallCurveFrame,
  getWallCurveGeometry,
  getWallCurveOffset,
  projectToWallCurve,
} from '../src/wall/wall-curve.js'

const wall = { start: [0, 0], end: [4, 0], thickness: 0.2 } as const

/** actual 和 expected 为楼层局部坐标或方向，允许三角函数的浮点尾差 */
function expectPoint(actual: FloorPlanPoint, expected: FloorPlanPoint) {
  expect(actual[0]).toBeCloseTo(expected[0], 12)
  expect(actual[1]).toBeCloseTo(expected[1], 12)
}

test('四米弦的正负弓高镜像，弦向偏移不改变弓高', /** 核对实施计划的半米弓高基准 */ () => {
  for (const sign of [1, -1]) {
    const offset = sign * 0.5
    const curve = getWallCurveGeometry(wall, offset)!
    expect(getWallCurveOffset(wall, [9, -offset])).toBe(offset)
    expect(curve.chord.length).toBe(4)
    expect(curve.midpoint).toEqual([2, -offset])
    expect(curve.length).toBeCloseTo(4.164637273156693, 12)
    expect(curve.arc).toMatchObject({
      center: [2, sign * 3.75],
      radius: 4.25,
      innerRadius: 4.15,
      outerRadius: 4.35,
    })
    const start = getWallCurveFrame(curve, 0)!
    const end = getWallCurveFrame(curve, 1)!
    expect(start.point).toBe(wall.start)
    expect(end.point).toBe(wall.end)
    expectPoint(start.tangent, [15 / 17, (-sign * 8) / 17])
    expectPoint(end.normal, [(-sign * 8) / 17, 15 / 17])
    expectPoint(getWallCurveFrame(curve, 0.5)!.point, curve.midpoint)
  }
})

test('缺省和零弓高沿用直墙几何，忽略旧节点同名扩展字段', /** 直线投影也限制在端点之间 */ () => {
  const legacy = { ...wall, curveOffset: 0.5 }
  const curve = getWallCurveGeometry(legacy)!
  expect(curve).toEqual(getWallCurveGeometry(wall, 0))
  expect(curve.arc).toBeNull()
  expect(curve.length).toBe(4)
  expect(buildWallCurveRing(curve)).toEqual(
    buildWallRing(wall.start, wall.end, getWallGeometry(wall)!),
  )
  expect(projectToWallCurve(curve, [1, 3])).toMatchObject({
    point: [1, 0],
    station: 1,
    distance: 3,
  })
  expect(projectToWallCurve(curve, [6, 0])?.point).toEqual(wall.end)
})

test('反向斜墙同时反转弓高，物理轮廓不变，弧长站位互补', /** 内外偏移点都投回同一中心线 */ () => {
  const segment = { start: [-2, 7], end: [1, 11], thickness: 0.4 } as const
  const forward = getWallCurveGeometry(segment, 1)!
  const reverse = getWallCurveGeometry({ ...segment, start: segment.end, end: segment.start }, -1)!
  expect(getWallCurveOffset(segment, forward.midpoint)).toBeCloseTo(1, 12)
  const ring = buildWallCurveRing(forward)!
  const reversed = buildWallCurveRing(reverse)!
  expect(reversed.length).toBe(ring.length)
  for (let i = 0; i < ring.length; i++) {
    expectPoint(reversed[(i + ring.length / 2) % ring.length]!, ring[i]!)
  }
  for (const t of [0, 0.125, 0.5, 0.8, 1]) {
    const { point, tangent, normal } = getWallCurveFrame(forward, t)!
    const opposite = getWallCurveFrame(reverse, 1 - t)!
    expectPoint(opposite.point, point)
    expectPoint(opposite.tangent, [-tangent[0], -tangent[1]])
    expectPoint(opposite.normal, [-normal[0], -normal[1]])
    for (const side of [-0.2, 0.2]) {
      const hit: FloorPlanPoint = [point[0] + side * normal[0], point[1] + side * normal[1]]
      const projected = projectToWallCurve(forward, hit)!
      expectPoint(projected.point, point)
      expect(projected.t).toBeCloseTo(t, 12)
      expect(projected.distance).toBeCloseTo(0.2, 12)
      expect(projected.station + projectToWallCurve(reverse, hit)!.station).toBeCloseTo(
        forward.length,
        12,
      )
    }
  }
})

test('极浅弧保留非零弓高和四分点，投影不退化为圆心相减', /** 绝对圆心已远超弓高所在的精度范围 */ () => {
  const curve = getWallCurveGeometry(wall, 1e-12)!
  const sample = getWallCurveFrame(curve, 0.25)!
  expect(sample.point[0]).toBeCloseTo(1, 12)
  expect(sample.point[1]).toBeCloseTo(-7.5e-13, 22)
  expect(projectToWallCurve(curve, sample.point)?.t).toBeCloseTo(0.25, 12)
  expect(buildWallCurveRing(curve)).toHaveLength(6)
})

test('半圆包含两端和弧顶，背面投影取最近端点', /** 厚墙在内半径仍为正时形成简单环 */ () => {
  const curve = getWallCurveGeometry({ ...wall, thickness: 3.99 }, 2)!
  expect(curve.arc?.angle).toBe(Math.PI)
  expect(curve.length).toBeCloseTo(2 * Math.PI, 12)
  expectPoint(getWallCurveFrame(curve, 0)!.tangent, [0, -1])
  expectPoint(getWallCurveFrame(curve, 1)!.tangent, [0, 1])
  expect(getSimpleRingWinding(buildWallCurveRing(curve)!)).toBe(1)
  expect(projectToWallCurve(curve, [2, 0])?.point).toEqual(wall.start)
  expect(projectToWallCurve(curve, [1, 5])?.point).toEqual(wall.start)
  expect(projectToWallCurve(curve, [3, 5])?.point).toEqual(wall.end)
  expect(projectToWallCurve(curve, [2, -3])?.point).toEqual(curve.midpoint)
})

test('自适应采样保留弧中点，内外侧每段的径向误差不超过半毫米', /** 直接量取弦中点与圆心的距离 */ () => {
  for (const offset of [0.5, -0.5, 2, -2]) {
    const curve = getWallCurveGeometry(wall, offset)!
    const { center, innerRadius, outerRadius } = curve.arc!
    const ring = buildWallCurveRing(curve)!
    const count = ring.length / 2 - 1
    expect(count % 2).toBe(0)
    expect(getSimpleRingWinding(ring)).toBe(1)
    expectPoint(ring[count / 2]!, [2, -offset - 0.1])
    expectPoint(ring[ring.length - 1 - count / 2]!, [2, -offset + 0.1])
    for (const right of [true, false]) {
      const outer = offset > 0 ? right : !right
      const radius = outer ? outerRadius : innerRadius
      const first = right ? 0 : count + 1
      for (let i = first; i < first + count; i++) {
        const [x, z] = ring[i]!
        const [u, v] = ring[i + 1]!
        expect(Math.hypot(x - center[0], z - center[1])).toBeCloseTo(radius, 12)
        const distance = Math.hypot((x + u) / 2 - center[0], (z + v) / 2 - center[1])
        expect(Math.abs(radius - distance)).toBeLessThanOrEqual(0.0005)
      }
    }
  }
})

test('非整数斜墙的正式端点投影保持精确坐标', /** 避免极角尾差把端点误判成墙身 */ () => {
  const curve = getWallCurveGeometry({ ...wall, start: [0.1, 0.2], end: [3.3, 8.4] }, 0.26)!
  expect(projectToWallCurve(curve, [...curve.start])).toMatchObject({
    point: curve.start,
    station: 0,
    distance: 0,
  })
  expect(projectToWallCurve(curve, [...curve.end])).toMatchObject({
    point: curve.end,
    station: curve.length,
    distance: 0,
  })
})

test('取样拒绝非有限比例，坐标精度不足时不返回退化墙带', /** 极大平移使厚度偏移无法表达 */ () => {
  for (const offset of [0, 0.5]) {
    const curve = getWallCurveGeometry(wall, offset)!
    for (const t of [NaN, Infinity, -Infinity]) expect(getWallCurveFrame(curve, t)).toBeNull()
    const far = getWallCurveGeometry({ ...wall, start: [0, 1e16], end: [4, 1e16] }, offset)!
    expect(buildWallCurveRing(far)).toBeNull()
  }
})

test('大坐标舍入超过可视误差或所需分段过多时拒绝生成', /** 两种情况都不能静默返回粗略轮廓 */ () => {
  const far = getWallCurveGeometry({ ...wall, start: [1e13, 1e13], end: [1e13 + 4, 1e13] }, 0.5)!
  expect(buildWallCurveRing(far)).toBeNull()
  const huge = getWallCurveGeometry({ ...wall, end: [1e6, 0] }, 5e5)!
  expect(buildWallCurveRing(huge)).toBeNull()
})

test('拒绝零弦、非法数值、超过半圆和退化内弧', /** 精确输入不自动拉直或截断 */ () => {
  expect(getWallCurveGeometry({ ...wall, end: wall.start }, 0.1)).toBeNull()
  expect(getWallCurveGeometry({ ...wall, end: [NaN, 1] }, 0.1)).toBeNull()
  for (const thickness of [0, -1, 4, 5, Infinity, NaN]) {
    expect(getWallCurveGeometry({ ...wall, thickness }, 2)).toBeNull()
  }
  for (const offset of [2.00001, -2.00001, NaN, Infinity, -Infinity]) {
    expect(getWallCurveGeometry(wall, offset)).toBeNull()
  }
  expect(getWallCurveOffset(wall, [Infinity, 0])).toBeNull()
  expect(projectToWallCurve(getWallCurveGeometry(wall, 0.5)!, [NaN, 0])).toBeNull()
})
