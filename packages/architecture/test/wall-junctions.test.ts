/** 验证直墙在墙身接入和交叉处共用分界，覆盖正式分段和未拆分的旧墙 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, getAxisAlignedBounds, overlapsFloorVolumes } from '@gl/core'
import { ShapeUtils, Vector2 } from 'three'
import { expect, test } from 'vitest'
import {
  buildJoinedWallPlans,
  buildRectangleWallSegments,
  createWallNode,
  type WallNode,
  wallDefinition,
} from '../src/index.js'

/* start、end 是楼层中心线端点，thickness 可覆盖默认墙厚 */
function wall(start: FloorPlanPoint, end: FloorPlanPoint, thickness = 0.2) {
  return createWallNode({ parentId: 'level', height: 3, thickness, start, end })
}

/* 对 walls 按原 ID 取回轮廓，核对碰撞不重叠并用三维封顶的三角剖分检查覆盖面积 */
function checkPlans(walls: WallNode[]) {
  const plans = buildJoinedWallPlans(walls)
  expect(plans.size).toBe(walls.length)
  const bounds = []
  let area = 0
  for (const node of walls) {
    const footprint = plans.get(node.id)!
    const volume = getAxisAlignedBounds({ footprint, minY: 0, maxY: node.height })
    for (const other of bounds) expect(overlapsFloorVolumes(other, volume)).toBe(false)
    bounds.push(volume)
    const points = footprint.outer.map(
      /* 将楼层 [x, z] 转到墙体拉伸平面 */
      ([x, z]) => new Vector2(x, -z),
    )
    for (const face of ShapeUtils.triangulateShape(points, [])) {
      area += Math.abs(ShapeUtils.area(face.map(/* i 是三角形顶点索引 */ (i) => points[i]!)))
    }
  }
  return area
}

/* base、height 为中心线三角形的底和高，perimeter 为周长，内缩半墙厚后按相似比求净空 */
function clearArea(base: number, height: number, perimeter: number) {
  const radius = (base * height) / perimeter
  return ((base * height) / 2) * Math.max(0, 1 - 0.1 / radius) ** 2
}

/* 两条对角线把外框分为四个三角形，窄边一侧仍有少量净空，长边一侧可能完全被墙占满 */
test.each([0.25, 0.4, 0.5, 4])('4 m × %s m 外框的八段墙无穿透，墙顶面积与净空互补', (depth) => {
  const a = [0, 0] as const
  const b = [4, 0] as const
  const c = [4, depth] as const
  const d = [0, depth] as const
  const o = [2, depth / 2] as const
  const frame = buildRectangleWallSegments(a, c).map(
    /* 将外框中心线 start、end 转成正式墙 */ ({ start, end }) => wall(start, end),
  )
  const diagonal = Math.hypot(4, depth)
  const envelope = 4.2 * (depth + 0.2)
  const expected =
    envelope - 2 * (clearArea(4, depth / 2, 4 + diagonal) + clearArea(depth, 2, depth + diagonal))
  const walls = [...frame, wall(a, o), wall(o, c), wall(d, o), wall(o, b)]
  expect(checkPlans(walls)).toBeCloseTo(expected, 9)
  expect(checkPlans([...frame, wall(a, c), wall(b, d)])).toBeCloseTo(expected, 9)
  /* 只保留一条对角线时，两侧净空随接角重新展开 */
  const remaining = envelope - 2 * clearArea(4, depth, 4 + depth + diagonal)
  expect(checkPlans([...frame, wall(a, c)])).toBeCloseTo(remaining, 9)
  /* 只移除左下半段时，原来相邻的两个小三角形合成一个大三角形 */
  expect(checkPlans([...frame, wall(a, o), wall(o, c), wall(o, b)])).toBeCloseTo(
    (expected + remaining) / 2,
    9,
  )
  /* 移除另一条对角线后，留下的两个半段仍有独立 ID */
  expect(checkPlans([...frame, wall(a, o), wall(o, c)])).toBeCloseTo(remaining, 9)
})

/* 两个斜向 T 接加中央 X 交叉，交叉部分和两处半交叉只能各计一次 */
test('三面墙保留原节点，斜接与中央交叉均无重复占地', () => {
  const walls = [wall([-4, 0], [4, 0]), wall([-2, 0], [2, 4]), wall([2, 0], [-2, 4])]
  const original = structuredClone(walls)
  const area = 0.2 * (8 + 8 * Math.SQRT2) - 0.04 * (1 + Math.SQRT2)
  expect(checkPlans(walls)).toBeCloseTo(area, 9)
  expect(walls).toEqual(original)
  expect(checkPlans(walls.reverse())).toBeCloseTo(area, 9)
})

/* 墙身有多个接点时须按中心线排序，移除支墙后还原贯通墙 */
test('异厚墙反向穿过两个交点，移除交叉墙后恢复原轮廓', () => {
  const main = wall([4, 0], [-4, 0], 0.4)
  const a = wall([-2, -2], [-2, 2])
  const b = wall([2, 2], [2, -2])
  expect(checkPlans([main, a, b])).toBeCloseTo(8 * 0.4 + 2 * 3.6 * 0.2, 9)
  expect(checkPlans([main, a])).toBeCloseTo(8 * 0.4 + 3.6 * 0.2, 9)
  expect(buildJoinedWallPlans([main]).size).toBe(0)
})

/* 只认同层有限中心线，墙带接近或延长线相交均不产生接角 */
test('异层、平行墙和未到达墙身的端点保持独立', () => {
  const walls = [
    wall([-2, 0], [2, 0]),
    wall([0, 0.01], [0, 2]),
    wall([-2, -1], [2, -1]),
    { ...wall([1, -2], [1, 2]), parentId: 'upper' },
  ]
  expect(buildJoinedWallPlans(walls).size).toBe(0)
})

/* 斜交点两侧只共用一点，剖分线不能跨过交点连接两个分支 */
test('20 度异厚斜交的共用边不算穿透', () => {
  const angle = Math.PI / 9
  const x = 4 * Math.cos(angle)
  const z = 4 * Math.sin(angle)
  const walls = [wall([-3, 4], [5, 4]), wall([1 - x, 4 - z], [1 + x, 4 + z], 0.32)]
  expect(checkPlans(walls)).toBeCloseTo(8 * 0.52 - (0.2 * 0.32) / Math.sin(angle), 9)
})

/* 单一拉伸轮廓不能表达高墙越过矮墙，墙端不足以容纳完整接角时也不挤压墙宽 */
test('异高、过短余段和过浅交角保留原始墙带', () => {
  const main = wall([-3, 0], [3, 0])
  const branch = wall([0, -2], [0, 2])
  expect(buildJoinedWallPlans([main, { ...branch, height: 1 }]).size).toBe(0)
  /* 矮墙端点恰好压在两面高墙的交点上，也不能分走高处的占地 */
  const low = { ...wall([0, 0], [2, 2]), height: 1 }
  const plans = buildJoinedWallPlans([main, branch, low])
  const box = getAxisAlignedBounds({
    position: [0.07, 1.5, 0.07],
    size: [0.02, 0.2, 0.02],
    rotation: 0,
  })
  expect(
    [main, branch].some(
      /* node 取高墙在交点处的实际占地 */
      (node) => {
        const volume = wallDefinition.getFloorPlacementVolume(node, plans.get(node.id))!
        return overlapsFloorVolumes(box, getAxisAlignedBounds(volume))
      },
    ),
  ).toBe(true)
  expect(buildJoinedWallPlans([wall([-2, 0], [0.04, 0]), branch]).size).toBe(0)
  expect(buildJoinedWallPlans([main, wall([-3, -0.1], [3, 0.1])]).size).toBe(0)
})

/* 两条对角线的计算交点可能略偏离精确端点，第三面墙仍须共用同一分界 */
test('支墙端点与两面斜墙的 X 交点重合时与输入次序无关', () => {
  const walls = [wall([-7, -7], [7, 7]), wall([-7, 7], [7, -7]), wall([0, 0], [0, 4])]
  const plans = buildJoinedWallPlans(walls)
  for (const node of walls) expect(plans.get(node.id)?.outer).toContainEqual([0, 0])
  const area = checkPlans(walls)
  expect(checkPlans(walls.reverse())).toBeCloseTo(area, 9)
})

/* 右端只有 5 mm 余量，无法收口的窄墙不能挤占左侧交点的可用墙长 */
test('过短余段回退不应使相邻的独立交点消失', () => {
  const main = wall([-2, 0], [0.005, 0])
  const left = wall([-0.15, -2], [-0.15, 2])
  const right = wall([0, -2], [0, 2], 0.04)
  const plans = buildJoinedWallPlans([main, left])
  expect(plans.size).toBe(2)
  expect(buildJoinedWallPlans([main, left, right])).toEqual(plans)
})
