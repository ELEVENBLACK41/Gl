/** 对照正式接角轮廓验证两侧墙面尺寸、测量端点与墙轴方向 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import { expect, test } from 'vitest'
import {
  buildJoinedWallPlans,
  createWallNode,
  getWallIndependence,
  type WallNode,
} from '../src/index.js'
import { getWallSelection } from '../src/wall/selection.js'

/** start、end 是墙轴两端，thickness 为实际墙厚 */
function wall(start: FloorPlanPoint, end: FloorPlanPoint, thickness = 0.2) {
  return createWallNode({ start, end, thickness, height: 3, parentId: 'level' })
}

/** target 和 neighbors 共同生成实际显示轮廓，只读取目标墙的尺寸 */
function measure(target: WallNode, ...neighbors: WallNode[]) {
  const walls = [target, ...neighbors]
  const footprint = buildJoinedWallPlans(walls).get(target.id)
  const relation = getWallIndependence(target, new Map([[target.parentId, walls]]))
  return getWallSelection(target, footprint, relation.connectedWallIds)!
}

const main = wall([0, 0], [3, 0])
const left = wall([0, 0], [0, 2])
const right = wall([3, 0], [3, 2])

test('两端已接角但墙身还有异高 T 接时不能把整条侧边当作净长', /** 保留轴长和选中轮廓 */ () => {
  const selection = measure(main, left, right, { ...wall([1, 0], [1, 2]), height: 1 })
  expect(selection.length).toBe(3)
  expect(selection.faces).toHaveLength(0)
})

test('平端墙两侧与轴长相等', /** 保留米制墙面端点 */ () => {
  const { sideA, sideB } = measure(main)
  expect(sideA).toMatchObject([{ start: [0, 0.1], end: [3, 0.1], length: 3 }])
  expect(sideB).toMatchObject([{ start: [0, -0.1], end: [3, -0.1], length: 3 }])
})

test('两端直角分别从内外角量测，反向绘墙交换 A/B 面', /** 保留正式中心线 */ () => {
  const { length, sideA, sideB } = measure(main, left, right)
  expect(length).toBe(3)
  expect(sideA[0]!.length).toBeCloseTo(2.8, 10)
  expect(sideB[0]!.length).toBeCloseTo(3.2, 10)
  expect(sideA[0]!.start).toEqual([0.1, 0.1])
  expect(sideA[0]!.end).toEqual([2.9, 0.1])
  const reversed = measure(wall(main.end, main.start), left, right)
  expect(reversed.sideA[0]!.length).toBeCloseTo(3.2, 10)
  expect(reversed.sideB[0]!.length).toBeCloseTo(2.8, 10)
})

test('斜接与异厚直角按实际交点取长', /** 左侧 60 度，右侧墙厚 0.4 m */ () => {
  const { sideA, sideB } = measure(main, wall([0, 0], [1, Math.sqrt(3)]), wall([3, 0], [3, 2], 0.4))
  expect(sideA[0]!.length).toBeCloseTo(3 - Math.sqrt(3) * 0.1 - 0.2, 10)
  expect(sideB[0]!.length).toBeCloseTo(3 + Math.sqrt(3) * 0.1 + 0.2, 10)
})

test('T 接只拆支墙一侧，贯通侧合并临时分段', /** 支墙中心不在主墙中点 */ () => {
  const { sideA, sideB } = measure(main, wall([1, 0], [1, 2]))
  expect(sideA).toHaveLength(2)
  expect(sideA[0]!.length).toBeCloseTo(0.9, 10)
  expect(sideA[1]!.length).toBeCloseTo(1.9, 10)
  expect(sideB).toMatchObject([{ length: 3 }])
})

test('十字交叉排除两个墙面的交接区', /** 两侧都按原墙起点向终点排序 */ () => {
  const { sideA, sideB } = measure(main, wall([1, -2], [1, 2]))
  for (const spans of [sideA, sideB]) {
    expect(spans).toHaveLength(2)
    expect(spans[0]!.length).toBeCloseTo(0.9, 10)
    expect(spans[1]!.length).toBeCloseTo(1.9, 10)
  }
})
