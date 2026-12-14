/** 验证 Polygon 接入墙身后，原墙扩展字段与整组变更的发布行为 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { createSceneStore, NodeRegistry } from '@gl/core'
import { buildingDefinition, createDefaultScene, levelDefinition, siteDefinition } from '@gl/nodes'
import { expect, test, vi } from 'vitest'
import {
  createWallNode,
  createWallPolygonChanges,
  createWallPolygonValidator,
  wallDefinition,
} from '../src/index.js'

/* 在已校验的默认场景内复现 Polygon 从墙外接入墙身中点的操作 */
test('T 接拆墙保留原墙扩展字段，失败不发布，成功仅发布一次', () => {
  const registry = new NodeRegistry()
  for (const definition of [siteDefinition, buildingDefinition, levelDefinition, wallDefinition]) {
    registry.register(definition)
  }
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const level = Object.values(scene.data.nodes).find(
    /* node 为默认场景节点，取首个楼层作为绘制工作面 */
    (node) => node.type === levelDefinition.type,
  )
  const parentId = level!.id
  const original = {
    ...createWallNode({ parentId, height: 3, thickness: 0.3, start: [-2, 0], end: [2, 0] }),
    custom: { label: 'keep' },
  }
  const store = createSceneStore(scene.data, registry)
  expect(store.addNode(original).success).toBe(true)
  const before = store.getState()
  const publish = vi.fn()
  store.subscribe(publish)

  const validate = createWallPolygonValidator(Object.values(before.nodes), parentId)
  const result = validate([[0, 2]], [0, 0])
  if (result.kind !== 'borrowed-close') throw new Error('墙身接入未生成分段方案')
  const { additions, replacements } = createWallPolygonChanges(parentId, 4, result)
  expect(additions).toHaveLength(2)
  expect(replacements).toHaveLength(1)
  const branch = additions[0]!
  const tail = additions[1]!
  expect(branch).toMatchObject({ start: [0, 2], end: [0, 0], height: 4, parentId })

  /* 整组中有一段非法时，原墙也不能被提前截短 */
  const rejected = store.applyNodeChanges([tail, { ...branch, height: 0 }], replacements)
  expect(rejected.success).toBe(false)
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()

  expect(store.applyNodeChanges(additions, replacements).success).toBe(true)
  expect(publish).toHaveBeenCalledTimes(1)
  const { nodes } = store.getState()
  expect(nodes[original.id]).toEqual({ ...original, end: [0, 0] })
  expect(new Set([original.id, tail.id, branch.id]).size).toBe(3)
  expect(nodes[tail.id]).toMatchObject({ start: [0, 0], end: [2, 0], height: 3, thickness: 0.3 })
  expect(nodes[tail.id]).not.toHaveProperty('custom')
})

/* 独立三角形闭合时只新增三段，不改动已有墙 */
test('普通闭合只生成新增墙', () => {
  const validate = createWallPolygonValidator([], 'level')
  const result = validate(
    [
      [0, 0],
      [2, 0],
      [0, 2],
    ],
    [0, 0],
  )
  if (result.kind !== 'close') throw new Error('三角形未闭合')
  const { additions, replacements } = createWallPolygonChanges('level', 4, result)
  expect(additions).toHaveLength(3)
  expect(replacements).toEqual([])
})

/* 草稿从右向左接入同一面墙，分段仍按原墙从左向右的方向继承 */
test('同墙两处切分只替换首段，其余两段继承原墙尺寸', () => {
  const wall = createWallNode({
    parentId: 'level',
    height: 3,
    thickness: 0.3,
    start: [-2, 0],
    end: [2, 0],
  })
  const validate = createWallPolygonValidator([wall], wall.parentId)
  const result = validate(
    [
      [1, 0],
      [1, 2],
      [-1, 2],
    ],
    [-1, 0],
  )
  if (result.kind !== 'borrowed-close') throw new Error('未接入原墙')
  const { additions, replacements } = createWallPolygonChanges(wall.parentId, 4, result)
  expect(replacements).toEqual([{ ...wall, end: [-1, 0] }])
  expect(additions).toHaveLength(5)
  expect(additions.slice(3)).toMatchObject([
    { start: [-1, 0], end: [1, 0], height: 3, thickness: 0.3 },
    { start: [1, 0], end: [2, 0], height: 3, thickness: 0.3 },
  ])
})
