/** 验证独立墙编辑的同层接点、端部标记与挂载限制 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { expect, test } from 'vitest'
import { createWallNode, getWallIndependence } from '../src/index.js'

/** 用 start、end 构造同层墙，height 用于复现异高旧墙 */
function wall(start: FloorPlanPoint, end: FloorPlanPoint, height = 3) {
  return createWallNode({ parentId: 'level', start, end, height })
}

const target = wall([0, 0], [4, 0])

/** 将 nodes 按直接父级分组，与正式楼层上下文一致 */
function group(...nodes: BaseNode[]) {
  const groups = new Map<string, BaseNode[]>()
  for (const node of nodes) {
    const parent = node.parentId!
    const children = groups.get(parent) ?? []
    children.push(node)
    groups.set(parent, children)
  }
  return groups
}

test.each([
  ['共端', wall([4, 0], [4, 2])],
  ['共线续接', wall([7, 0], [4, 0])],
  ['异高 T 接', wall([2, 0], [2, 3], 2)],
  ['异高 X 交', wall([2, -2], [2, 2], 2)],
  ['反向包含', wall([3, 0], [1, 0])],
  ['部分重叠', wall([3, 0], [5, 0])],
  ['容差内接近', wall([2, 5e-9], [2, 2])],
] as const)(
  '%s 对两面墙都有限制',
  /** other 为另一面正式墙 */ (_, other) => {
    const groups = group(target, other)
    for (const node of [target, other]) {
      expect(getWallIndependence(node, groups)).toMatchObject({
        independent: false,
        connected: true,
      })
    }
  },
)

test('同 ID、异层、延长线相交和仅墙带重叠均不算接点', /** 检查有限中心线 */ () => {
  const groups = group(
    { ...target },
    { ...wall([2, -1], [2, 1]), parentId: 'other' },
    wall([5, -1], [5, 1]),
    wall([4 + 2e-8, 0], [6, 0]),
    wall([0, 0.01], [4, 0.01]),
    { id: 'box', type: 'box', parentId: 'level' },
  )
  expect(getWallIndependence(target, groups).independent).toBe(true)
})

test('斜墙按自身方向标记连接端，墙身交叉不占用端点', /** 检查多接点合并 */ () => {
  const a = wall([3, 3], [0, 0])
  const b = wall([4, 4], [2, 2])
  const c = wall([0, 2], [2, 0])
  expect(getWallIndependence(a, group(a, b, c))).toMatchObject({
    startConnected: true,
    endConnected: false,
  })
  expect(getWallIndependence(a, group(a, b, c, target)).endConnected).toBe(true)
})

test('直属子节点单独限制编辑，移除后恢复独立', /** 验证同一墙在不同分组下重新判定 */ () => {
  const child = { id: 'child', type: 'fixture', parentId: target.id }
  expect(getWallIndependence(target, group(target, child))).toMatchObject({
    independent: false,
    connected: false,
    hasAttachments: true,
  })
  expect(getWallIndependence(target, group(target)).independent).toBe(true)
})
