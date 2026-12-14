/** 验证场景加载和正式提交的节点索引完整性与快照引用 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { expect, test, vi } from 'vitest'
import { createSceneStore, NodeRegistry, validateSceneDocument } from '../src/index.js'
import { BaseNodeSchema } from '../src/schema/index.js'

const registry = new NodeRegistry()
registry.register({ type: 'test', schema: BaseNodeSchema })
const ids = ['root', 'constructor', 'toString', 'hasOwnProperty']
const invalid = { id: '__proto__', type: 'test', parentId: 'root' }
const issue = {
  path: ['nodes', invalid.id],
  params: { code: 'invalid_node_id', nodeId: invalid.id },
}

/* 从 JSON 读取 nodeIds 对应的节点，确保特殊键是索引的自有属性 */
function readScene(nodeIds: string[]) {
  const nodes = nodeIds.map(
    /* id 为索引和节点共用的标识，非根节点都挂在 root 下 */
    (id) => [id, { id, type: 'test', parentId: id === 'root' ? null : 'root' }],
  )
  const scene = {
    schemaVersion: 1,
    units: 'meters',
    rootNodeIds: ['root'],
    nodes: Object.fromEntries(nodes),
  }
  return JSON.parse(JSON.stringify(scene))
}

/* 出错节点没有子节点，单靠父链和根节点检查无法发现它被过滤 */
test('加载时报告丢失的节点 ID 和路径，原始五节点文档不变', () => {
  const input = readScene([...ids, invalid.id])
  const result = validateSceneDocument(input, registry)
  expect(result.success).toBe(false)
  if (!result.success) expect(result.error.issues).toContainEqual(expect.objectContaining(issue))
  expect(Object.keys(input.nodes)).toEqual([...ids, invalid.id])
  expect(() => createSceneStore(input, registry)).toThrow()
})

/* 保留可以正常往返的特殊名称，同批新增失败时不发布任何节点 */
test('合法 ID 完整往返，拒绝丢键的批量提交并保留原快照', () => {
  const store = createSceneStore(readScene(ids), registry)
  const before = store.getState()
  expect(Object.keys(before.nodes)).toEqual(ids)
  const publish = vi.fn()
  store.subscribe(publish)
  const result = store.addNodes([{ ...invalid, id: 'valid' }, invalid])
  expect(result.success).toBe(false)
  if (!result.success) expect(result.error.issues).toContainEqual(expect.objectContaining(issue))
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()
})

/* 在六节点场景中依次新增、等值替换和修改嵌套字段，检查每次发布的节点身份 */
test('只复用校验后内容相同的节点，已发布的快照保持不可变', () => {
  const store = createSceneStore(readScene([...ids, 'a', 'b']), registry)
  const before = store.getState()
  const child = { id: 'child', type: 'test', parentId: 'root', custom: { points: [1, 2] } }
  expect(store.addNode(child).success).toBe(true)
  const added = store.getState()
  for (const id of Object.keys(before.nodes)) expect(added.nodes[id]).toBe(before.nodes[id])

  expect(store.applyNodeChanges([], [structuredClone(child)]).success).toBe(true)
  expect(store.getState().nodes.child).toBe(added.nodes.child)
  expect(store.updateNode(child.id, { custom: { points: [1, 3] } })).toBe(true)
  const updated = store.getState()
  expect(updated.nodes.child).not.toBe(added.nodes.child)
  expect(updated.nodes.root).toBe(before.nodes.root)
  expect(updated.nodes.child?.custom).toEqual({ points: [1, 3] })
  expect(added.nodes.child?.custom).toEqual({ points: [1, 2] })
  expect(Object.isFrozen((added.nodes.child?.custom as typeof child.custom).points)).toBe(true)
})
