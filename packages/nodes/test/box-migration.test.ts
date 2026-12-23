/** 验证旧 Box 单节点迁移、拓扑往返、输入隔离与拒绝路径 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import { SceneDocumentSchema } from '@gl/core/schema'
import { expect, test } from 'vitest'
import { BoxNodeSchema } from '../src/block/box-schema.js'
import { migrateBoxNode } from '../src/block/migrate-box-node.js'
import { createBoxTopology } from '../src/block/topology.js'
import { validateBlockPrism } from '../src/block/validate-block-prism.js'

const identity = { id: 'box_old', type: 'primitive:box', parentId: 'level_upper' }

/* input 是独立的节点样例，迁移失败时让测试直接展示原始诊断 */
function migrate(input: Record<string, unknown>) {
  const result = migrateBoxNode(input)
  if (!result.success) throw result.error
  return result.data
}

/* input 必须保持原样，path 指向节点内应报告的错误字段 */
function expectFailure(input: Record<string, unknown>, path: (string | number)[]) {
  const original = structuredClone(input)
  const result = migrateBoxNode(input)
  if (result.success) throw new Error('错误节点通过迁移')
  expect(result.error.issues).toContainEqual(expect.objectContaining({ path }))
  expect(input).toEqual(original)
}

/* 旧尺寸按局部坐标展开，楼层、节点放置和旋转不烘焙进顶点 */
test('上层非默认 Box 迁移后只保留拓扑，位置、旋转、颜色和扩展数据不丢失', () => {
  const old = {
    ...identity,
    position: [12, 0.75, -7],
    rotation: Math.PI / 3,
    size: [2, 3, 4] as const,
    color: '#39AbE1',
    custom: { tags: ['二层', '设备'], size: [9, 8, 7], enabled: false },
  }
  const original = structuredClone(old)
  const block = migrate(old)
  const { size, ...kept } = original
  expect(block).toEqual({
    ...kept,
    blockVersion: 1,
    topology: createBoxTopology(size),
  })
  expect(block).not.toHaveProperty('size')
  expect(block.topology.vertices).toContainEqual(expect.objectContaining({ position: [1, 3, 2] }))
  expect(validateBlockPrism(block.topology).success).toBe(true)
  expect(block.custom).not.toBe(old.custom)
  block.position[0] += 1
  expect(old).toEqual(original)
})

/* 在独立文档样例中验证楼层标高与局部 Y 分离，不通过旧注册表写入正式 Store */
test('非零楼层中的节点迁移不改变文档版本、楼层或原始输入', () => {
  const upper = {
    id: identity.parentId,
    type: 'architecture:level',
    parentId: 'building',
    elevation: 4,
  }
  const old = { ...identity, size: [2, 3, 4], position: [1, 0.5, 2] }
  const source = SceneDocumentSchema.parse({
    schemaVersion: 2,
    units: 'meters',
    rootNodeIds: ['site'],
    nodes: {
      site: { id: 'site', type: 'architecture:site', parentId: null },
      building: { id: 'building', type: 'architecture:building', parentId: 'site' },
      [upper.id]: upper,
      [old.id]: old,
    },
  })
  const candidate = structuredClone(source)
  candidate.nodes[old.id] = migrate(source.nodes[old.id]!)
  const restored = SceneDocumentSchema.parse(JSON.parse(JSON.stringify(candidate)))
  expect(restored.schemaVersion).toBe(source.schemaVersion)
  expect(restored.nodes[upper.id]).toEqual(upper)
  expect(restored.nodes[old.id]).toMatchObject({
    ...identity,
    blockVersion: 1,
    position: old.position,
  })
  expect(restored.nodes[old.id]).not.toHaveProperty('size')
  expect(source.nodes[old.id]).toEqual(old)
})

/* 默认值复用原 Box 定义，迁移不调用生成新节点 ID 的创建入口 */
test('无尺寸的历史对象沿用一米立方体及旧字段默认值', () => {
  const old = BoxNodeSchema.parse(identity)
  const block = migrate(identity)
  expect(block).toMatchObject({
    ...identity,
    blockVersion: 1,
    position: old.position,
    rotation: old.rotation,
    color: old.color,
    topology: createBoxTopology([1, 1, 1]),
  })
  expect(block).not.toHaveProperty('size')
  expect(old.size).toEqual([1, 1, 1])
})

/* 局部编辑过的顶点和面 ID 不能在再次迁移时被初始几何覆盖 */
test('重复迁移与 JSON 往返保持已编辑拓扑和组件扩展，副本独立', () => {
  const first = migrate({ ...identity, size: [2, 3, 4] })
  for (const vertex of first.topology.vertices) {
    if (vertex.position[0] > 0) vertex.position[0] += 2
  }
  const face = first.topology.faces[0]!
  face.id = 'edited-face'
  Object.assign(face, { custom: { label: '侧面' } })
  const restored = migrate(JSON.parse(JSON.stringify(first)))
  const repeated = migrate(restored)
  expect(restored).toEqual(first)
  expect(repeated).toEqual(first)
  repeated.topology.faces[0]!.vertexIds.reverse()
  expect(restored.topology.faces[0]).toEqual(face)
})

/* 旧尺寸不合法或折半下溢时应返回诊断，不能静默创建默认形状 */
test('非法旧尺寸、放置字段和节点类型均被拒绝', () => {
  expectFailure({ ...identity, size: [1, 0, 3] }, ['size', 1])
  expectFailure({ ...identity, size: [Number.MIN_VALUE, 1, 1] }, ['size'])
  expectFailure({ ...identity, size: null }, ['size'])
  expectFailure({ ...identity, rotation: Infinity }, ['rotation'])
  expectFailure({ ...identity, position: [0, 1, Number.NaN] }, ['position', 2])
  expectFailure({ ...identity, type: 'architecture:wall' }, ['type'])
  expectFailure({ ...identity, parentId: null }, ['parentId'])
})

/* 最小正数的奇数倍折半会舍入，偶数倍仍可准确表示，不能一概设置最小尺寸 */
test('拒绝折半后无法还原的宽深，能精确还原的极小尺寸仍可迁移', () => {
  const unit = Number.MIN_VALUE
  expectFailure({ ...identity, size: [3 * unit, 1, 1] }, ['size'])
  expectFailure({ ...identity, size: [1, 1, 5 * unit] }, ['size'])
  const block = migrate({ ...identity, size: [2 * unit, 1, 4 * unit] })
  expect(block.topology.vertices[0]!.position).toEqual([-unit, 0, -2 * unit])
  expect(migrate(JSON.parse(JSON.stringify(block)))).toEqual(block)
})

/* 在执行旧尺寸默认值前区分格式，避免损坏的新节点被当作旧 Box 修复 */
test('拒绝未知版本、无版本拓扑、双份形状与缺失拓扑', () => {
  const topology = createBoxTopology([2, 3, 4])
  expectFailure({ ...identity, blockVersion: 2, topology }, ['blockVersion'])
  expectFailure({ ...identity, blockVersion: null }, ['blockVersion'])
  expectFailure({ ...identity, topology }, ['blockVersion'])
  expectFailure({ ...identity, blockVersion: 1, topology, size: [2, 3, 4] }, ['size'])
  expectFailure({ ...identity, blockVersion: 1 }, ['topology'])
  expectFailure({ ...identity, blockVersion: 1, topology: null }, ['topology'])
})

/* 版本 1 保留斜柱体的原始面环，损坏的引用和非共面变形仍然拒绝 */
test('斜柱体原样往返，坏拓扑不会回退成长方体', () => {
  const bad = migrate(identity)
  bad.topology.faces[0]!.vertexIds[0] = 'missing'
  expectFailure(bad, ['topology', 'faces', 0, 'vertexIds', 0])
  const slanted = migrate(identity)
  for (const { position } of slanted.topology.vertices) {
    if (position[1] > 0) position[0] += 1
  }
  expect(migrate(JSON.parse(JSON.stringify(slanted)))).toEqual(slanted)
  slanted.topology.vertices[1]!.position[2] += 0.25
  expectFailure(slanted, ['topology', 'faces', 0, 'vertexIds'])
})
