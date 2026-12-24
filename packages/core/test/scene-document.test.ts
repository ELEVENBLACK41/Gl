/** 验证场景加载、正式提交、快照引用与文档历史 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

import { expect, test, vi } from 'vitest'
import {
  createSceneStore,
  getFloorContext,
  NodeRegistry,
  validateSceneDocument,
} from '../src/index.js'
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
    schemaVersion: 2,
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

/* 等值替换不能使订阅和空间缓存失效，混合批次仍然只发布一次 */
test('整批等值时保留快照和订阅，实际修改只替换变化的节点', () => {
  const store = createSceneStore(readScene(['root', 'a']), registry)
  const before = store.getState()
  const publish = vi.fn()
  store.subscribe(publish)
  const root = { ...before.nodes.root! }
  const a = { ...before.nodes.a! }
  expect(store.applyNodeChanges([], [root, a])).toMatchObject({ success: true, data: before })
  expect(store.updateNode('a', { parentId: 'root' })).toBe(true)
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()
  expect(store.applyNodeChanges([], [root, { ...a, label: '新值' }]).success).toBe(true)
  expect(store.getState().nodes.root).toBe(before.nodes.root)
  expect(store.getState().nodes.a?.label).toBe('新值')
  expect(publish).toHaveBeenCalledTimes(1)
})

/* 模拟扩展回调在通用校验结束后尝试改写根列表、父链和嵌套字段 */
test('领域校验只能读取候选，不能改写待发布的文档', () => {
  const local = new NodeRegistry(
    /* document 的根列表和节点字典都参与通用关系校验 */
    (document) => {
      expect(Reflect.set(document.rootNodeIds, 0, 'missing')).toBe(false)
      expect(Reflect.deleteProperty(document.nodes, 'root')).toBe(false)
    },
  )
  local.register({
    type: 'test',
    schema: BaseNodeSchema,
    /* node 与文档索引中的节点共用深只读数据 */
    validateRelations(node, document) {
      expect(Reflect.set(node, 'parentId', 'missing')).toBe(false)
      const custom = document.nodes[node.id]?.custom
      if (custom && typeof custom === 'object') expect(Reflect.set(custom, 'x', 2)).toBe(false)
    },
  })
  const store = createSceneStore(readScene(['root']), local)
  expect(store.updateNode('root', { custom: { x: 1 } })).toBe(true)
  expect(store.getState().nodes.root).toMatchObject({ parentId: null, custom: { x: 1 } })
})

/* 加载和更新均不能静默过滤嵌套数组中的扩展键 */
test('拒绝会丢失的扩展字段，错误路径指向原始键', () => {
  const document = readScene(ids)
  const store = createSceneStore(document, registry)
  const before = store.getState()
  const custom = JSON.parse('[{"__proto__":{"label":2}}]')
  document.nodes.root.custom = custom
  const result = validateSceneDocument(document, registry)
  expect(result.success).toBe(false)
  if (!result.success)
    expect(result.error.issues[0]?.path).toEqual(['nodes', 'root', 'custom', 0, '__proto__'])
  expect(store.updateNode('root', { custom })).toBe(false)
  expect(store.getState()).toBe(before)
})

/* 缓存只复用字段，所有关系仍需在每次正式提交时检查 */
test('冻结节点复用不跳过跨节点约束，失败后不改变原快照', () => {
  const local = new NodeRegistry()
  const parse = vi.fn(/* 保留字段值并记录实际字段校验次数 */ (value) => value)
  local.register({
    type: 'test',
    schema: BaseNodeSchema.transform(parse),
    /* 由未修改的子节点观察父级字段，验证跨节点关系 */
    validateRelations(node, document, context) {
      if (node.parentId && document.nodes[node.parentId]?.disabled) {
        context.addIssue({ code: 'custom', message: '父节点已停用' })
      }
    },
  })
  const store = createSceneStore(readScene(ids), local)
  const original = store.getState()
  parse.mockClear()
  expect(store.updateNode('root', { disabled: true })).toBe(false)
  expect(parse).toHaveBeenCalledTimes(1)
  expect(store.getState()).toBe(original)
  expect(store.updateNode('root', { label: 'ok' })).toBe(true)
  expect(store.getState().nodes.constructor).toBe(original.nodes.constructor)
})

/* 任意加载输入都不能通过自行冻结对象绕开注册定义 */
test('拒绝伪造的冻结节点、父链环和非法索引', () => {
  const input = readScene(ids)
  input.nodes.constructor.parentId = 'toString'
  input.nodes.toString.parentId = 'constructor'
  expect(validateSceneDocument(input, registry).success).toBe(false)
  input.nodes.constructor = Object.freeze({ id: 'other', type: 'test', parentId: 'root' })
  expect(validateSceneDocument(input, registry).success).toBe(false)
})

/* 对外校验始终返回独立可写数据，Store 内部的引用复用不能泄漏 */
test('对已发布快照再次校验返回可独立编辑的文档', () => {
  const store = createSceneStore(readScene(ids), registry)
  const before = store.getState()
  const result = validateSceneDocument(before, registry)
  if (!result.success) throw result.error
  expect(result.data.nodes.root).not.toBe(before.nodes.root)
  result.data.nodes.root!.label = '修改'
  expect(before.nodes.root?.label).toBeUndefined()
})

/** 新构件只注册数据定义，新增和已有节点的关联修改共用同一步历史 */
test('跨类型批量提交、撤销和重做同步发布原始快照与历史状态', () => {
  const local = new NodeRegistry()
  local.register({ type: 'test', schema: BaseNodeSchema })
  local.register({ type: 'extension', schema: BaseNodeSchema })
  const store = createSceneStore(readScene(['root', 'child']), local)
  const before = store.getState()
  const context = getFloorContext(before, local)
  const initial = store.getHistoryState()
  expect(initial).toEqual({ canUndo: false, canRedo: false, revision: 0 })
  const notify = vi.fn()
  const unsubscribe = store.subscribe(
    /** 在通知期间同时读取 current、previous 对应的文档与本次发布的历史状态 */
    (current, previous) => {
      expect(store.getState()).toBe(current)
      notify(current, previous, store.getHistoryState())
    },
  )
  expect(store.undo()).toBe(false)
  expect(store.redo()).toBe(false)
  expect(store.getHistoryState()).toBe(initial)
  const result = store.applyNodeChanges(
    [{ id: 'new', type: 'extension', parentId: 'root' }],
    [{ ...before.nodes.root!, linked: 'new' }],
  )
  if (!result.success) throw result.error
  const after = result.data
  expect(after.nodes.child).toBe(before.nodes.child)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(getFloorContext(store.getState(), local)).toBe(context)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(after)
  expect(store.getInitialState()).toBe(before)
  expect(Object.isFrozen(after)).toBe(true)
  expect(Object.keys(after).sort()).toEqual(['nodes', 'rootNodeIds', 'schemaVersion', 'units'])
  expect(notify.mock.calls).toEqual([
    [after, before, { canUndo: true, canRedo: false, revision: 1 }],
    [before, after, { canUndo: false, canRedo: true, revision: 2 }],
    [after, before, { canUndo: true, canRedo: false, revision: 3 }],
  ])
  unsubscribe()
  store.undo()
  expect(notify).toHaveBeenCalledTimes(3)
})

/** 未改动的节点也要按最终候选核对引用，模拟领域注册的关联规则 */
function createLinkedStore() {
  const local = new NodeRegistry()
  local.register({
    type: 'test',
    schema: BaseNodeSchema,
    /** node 的 linked 必须能在 document 定位，失效时交给 context 报错 */
    validateRelations(node, document, context) {
      if (typeof node.linked === 'string' && !Object.hasOwn(document.nodes, node.linked))
        context.addIssue({ code: 'custom', message: '关联节点不存在' })
    },
  })
  const input = readScene(['root', 'child', 'constructor'])
  input.nodes.child.linked = 'old'
  input.nodes.old = { id: 'old', type: 'test', parentId: null }
  input.rootNodeIds.unshift('old')
  return createSceneStore(input, local)
}

/** 同一批移除旧根、更新关联并增加新根，历史直接恢复对应快照 */
test('A9-3 增删改一次发布，撤销重做恢复根索引和节点引用', () => {
  const store = createLinkedStore()
  const before = store.getState()
  const notify = vi.fn()
  store.subscribe(notify)
  const result = store.applyNodeChanges(
    [{ id: 'new', type: 'test', parentId: null }],
    [{ ...before.nodes.child!, linked: 'new' }],
    ['old', 'constructor'],
  )
  if (!result.success) throw result.error
  const after = result.data
  expect(after.rootNodeIds).toEqual(['root', 'new'])
  expect(Object.keys(after.nodes).sort()).toEqual(['child', 'new', 'root'])
  expect(after.nodes.child?.linked).toBe('new')
  expect(after.nodes.root).toBe(before.nodes.root)
  expect(notify).toHaveBeenCalledTimes(1)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(after)
  expect(notify).toHaveBeenCalledTimes(3)
})

/** 删除必须显式列出子节点，不能隐式级联或跳过纯删除 */
test('A9-3 纯删除父子节点保留其他根，空批次不产生历史', () => {
  const store = createLinkedStore()
  const before = store.getState()
  expect(store.applyNodeChanges([], [], []).success).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.applyNodeChanges([], [], ['root', 'child', 'constructor']).success).toBe(true)
  expect(store.getState().rootNodeIds).toEqual(['old'])
  expect(Object.keys(store.getState().nodes)).toEqual(['old'])
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.undo()).toBe(false)
})

/** 失败时不发布中间结果，也不能清空之前的重做分支 */
test('A9-3 重复、互斥、缺失 ID 及孤儿和悬空引用均零写入', () => {
  const store = createLinkedStore()
  store.updateNode('child', { label: '待重做' })
  const future = store.getState()
  store.undo()
  const before = store.getState()
  const status = store.getHistoryState()
  const notify = vi.fn()
  store.subscribe(notify)
  const added = { id: 'new', type: 'test', parentId: 'root' }
  const changed = { ...before.nodes.child!, label: '修改' }
  for (const result of [
    store.applyNodeChanges([added], [changed], ['constructor', 'constructor']),
    store.applyNodeChanges([added], [changed], ['new']),
    store.applyNodeChanges([{ ...added, id: 'constructor' }], [changed], ['constructor']),
    store.applyNodeChanges([added], [changed], ['child']),
    store.applyNodeChanges([added], [changed], ['toString']),
    store.applyNodeChanges([], [], ['root']),
    store.applyNodeChanges([], [], ['old']),
  ]) expect(result.success).toBe(false)
  expect(notify).not.toHaveBeenCalled()
  expect(store.getState()).toBe(before)
  expect(store.getHistoryState()).toBe(status)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(future)
})

/** 同一回调沿用 Zustand 的去重规则，任一取消函数都能移除该订阅 */
test('重复订阅同一回调只通知一次，取消后可重新订阅', () => {
  const store = createSceneStore(readScene(['root']), registry)
  const notify = vi.fn()
  store.subscribe(notify)
  const off = store.subscribe(notify)
  store.updateNode('root', { label: 'A' })
  expect(notify).toHaveBeenCalledTimes(1)
  off()
  store.undo()
  expect(notify).toHaveBeenCalledTimes(1)
  store.subscribe(notify)
  store.redo()
  expect(notify).toHaveBeenCalledTimes(2)
})

/** 两个会话即使加载同一输入也不能共享历史，只有实际发布才分叉 */
test('空批次、等值和校验失败保留重做，另一文档独立推进', () => {
  const input = readScene(['root'])
  const a = createSceneStore(input, registry)
  const b = createSceneStore(input, registry)
  a.updateNode('root', { label: 'A' })
  const saved = a.getState()
  a.undo()
  const status = a.getHistoryState()
  const notify = vi.fn()
  a.subscribe(notify)
  b.updateNode('root', { label: 'B' })
  expect(a.addNodes([]).success).toBe(true)
  expect(a.updateNode('root', {})).toBe(true)
  expect(a.addNode({ id: 'orphan', type: 'test', parentId: 'missing' }).success).toBe(false)
  expect(a.getHistoryState()).toBe(status)
  expect(notify).not.toHaveBeenCalled()
  expect(a.redo()).toBe(true)
  expect(a.getState()).toBe(saved)
  a.undo()
  a.updateNode('root', { label: 'C' })
  expect(a.redo()).toBe(false)
  expect(a.getHistoryState()).toEqual({ canUndo: true, canRedo: false, revision: 5 })
  expect(b.getState().nodes.root?.label).toBe('B')
  expect(b.getHistoryState().revision).toBe(1)
  b.undo()
  expect(a.getState().nodes.root?.label).toBe('C')
})

/** 超过容量后逐步检查两端边界，空跳转不能增加序号或发布次数 */
test('仅保留最近 50 步，完整撤销重做复用各次提交的快照', () => {
  const store = createSceneStore(readScene(['root']), registry)
  const snapshots = [store.getState()]
  const notify = vi.fn()
  store.subscribe(notify)
  for (let i = 1; i <= 55; i++) {
    expect(store.updateNode('root', { value: i })).toBe(true)
    snapshots.push(store.getState())
  }
  for (let i = 54; i >= 5; i--) {
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(snapshots[i])
  }
  expect(store.undo()).toBe(false)
  expect(store.getHistoryState()).toEqual({ canUndo: false, canRedo: true, revision: 105 })
  for (let i = 6; i <= 55; i++) {
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(snapshots[i])
  }
  expect(store.redo()).toBe(false)
  expect(store.getHistoryState()).toEqual({ canUndo: true, canRedo: false, revision: 155 })
  expect(notify).toHaveBeenCalledTimes(155)
})
