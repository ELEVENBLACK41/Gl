/** 管理场景文档的校验、不可变快照、编辑历史与原子发布 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

import { createHistoryAdapter, type HistoryState } from 'history-adapter'
import { freeze, type Immutable } from 'immer'
import { z } from 'zod'
import { createStore } from 'zustand/vanilla'
import type { NodeRegistry } from '../registry/registry.js'
import type { SceneDocument } from '../schema/index.js'
import { validateSceneDocument } from '../validation/scene-document.js'

/* 正式文档在读取、订阅和新增回执中使用同一种深只读快照 */
export type SceneSnapshot = Immutable<SceneDocument>
type SceneListener = (current: SceneSnapshot, previous: SceneSnapshot) => void

/** 从 history 派生可订阅的只读状态，revision 仅随发布递增，不随文档回退 */
function createStoreState(history: HistoryState<SceneSnapshot>, revision: number) {
  const status = Object.freeze({
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    revision,
  })
  return { history, status }
}

/* 仅记录 Store 真正发布的快照，外部可写文档和浅冻结对象不能共享空间缓存 */
const snapshots = new WeakSet<SceneSnapshot>()

/* 判断 snapshot 能否按对象身份复用派生结果 */
export function isSceneSnapshot(snapshot: SceneSnapshot) {
  return snapshots.has(snapshot)
}

/* 比较旧快照的 previous 与校验后的 next，数组按顺序比较，对象忽略键的写入顺序 */
function sameNodeValue(previous: unknown, next: unknown): boolean {
  if (Object.is(previous, next)) return true
  if (!previous || !next || typeof previous !== 'object' || typeof next !== 'object') return false
  if (Array.isArray(previous)) {
    if (!Array.isArray(next) || previous.length !== next.length) return false
    for (let i = 0; i < previous.length; i++) {
      if (!sameNodeValue(previous[i], next[i])) return false
    }
    return true
  }
  if (Array.isArray(next)) return false

  const keys = Object.keys(previous)
  if (keys.length !== Object.keys(next).length) return false
  for (const key of keys) {
    if (!Object.hasOwn(next, key)) return false
    if (!sameNodeValue(Reflect.get(previous, key), Reflect.get(next, key))) return false
  }
  return true
}

/** 用 nodeId 定位批量变更失败的节点，code 和 message 分别供调用方判断和展示 */
function rejectNodeAddition(nodeId: string, code: string, message: string) {
  return {
    success: false as const,
    error: new z.ZodError([
      {
        code: 'custom',
        path: ['nodes', nodeId],
        message,
        params: { code, nodeId },
      },
    ]),
  }
}

/*
 * 为单个会话创建独立 Store，使用宿主提供的 registry 校验 initialDocument
 * 初始文档非法时抛出校验错误；通过校验的正式快照在发布前深冻结
 */
export function createSceneStore(initialDocument: unknown, registry: NodeRegistry) {
  const initial = validateSceneDocument(initialDocument, registry)
  if (!initial.success) {
    throw initial.error
  }

  snapshots.add(initial.data)
  const adapter = createHistoryAdapter<SceneSnapshot>({ limit: 50 })
  const commit = adapter.undoable(
    /** 跳过旧文档草稿，直接保留已校验的 snapshot 及其空间缓存身份 */
    (_, snapshot: SceneSnapshot) => snapshot,
  )
  const store = createStore(
    /** 使用已完成校验的初始文档创建首份快照 */
    () => createStoreState(adapter.getInitialState(initial.data), 0),
  )
  /** 按原回调复用包装函数，保留 Zustand 的订阅去重与取消语义 */
  const listeners = new WeakMap<SceneListener, Parameters<typeof store.subscribe>[0]>()

  /** 对外只读取当前文档，避免将历史和修改序号写入场景 */
  function getState(): SceneSnapshot {
    return store.getState().history.present
  }

  /** 将 next 历史与序号一起发布，空栈跳转会返回原历史引用 */
  function publishHistory(next: HistoryState<SceneSnapshot>) {
    const previous = store.getState()
    if (next === previous.history) return false
    store.setState(createStoreState(next, previous.status.revision + 1), true)
    return true
  }

  /** 对已冻结的 document 只比较 changed 中的节点，整批等值时不触发订阅 */
  function publish(document: SceneDocument, changed: Set<string>): SceneSnapshot {
    const previous = getState()
    const unchanged: string[] = []
    for (const id of changed) {
      const node = Object.hasOwn(previous.nodes, id) ? previous.nodes[id] : undefined
      if (node && sameNodeValue(node, document.nodes[id])) unchanged.push(id)
    }
    if (unchanged.length === changed.size) return previous
    let snapshot: SceneSnapshot = document
    if (unchanged.length) {
      /* 仅混合批次需要重新组装索引，保留等值节点引用以复用几何 */
      const nodes = { ...document.nodes }
      for (const id of unchanged) nodes[id] = previous.nodes[id]!
      snapshot = freeze({ ...document, nodes }, true)
    }
    snapshots.add(snapshot)
    /** 所有构件共用这一步，关联节点整批校验并过滤等值后才记录一次 */
    publishHistory(commit(store.getState().history, snapshot))
    return snapshot
  }

  /** additions 新增节点，replacements 替换已有节点，deletionIds 显式列出待删节点，整批校验后一次发布 */
  function applyNodeChanges(
    additions: readonly SceneDocument['nodes'][string][],
    replacements: readonly SceneDocument['nodes'][string][],
    deletionIds: readonly string[] = [],
  ): { success: true; data: SceneSnapshot } | { success: false; error: z.ZodError } {
    const document = getState()
    if (additions.length === 0 && replacements.length === 0 && deletionIds.length === 0)
      return { success: true, data: document }

    /* 无原型索引使特殊 ID 也按普通键写入，同一索引同时检查存量与批内重复 */
    const nodes: SceneDocument['nodes'] = Object.assign(Object.create(null), document.nodes)
    const changedIds = new Set<string>()
    for (const node of replacements) {
      const original = Object.hasOwn(nodes, node.id) ? nodes[node.id] : undefined
      if (
        !original ||
        changedIds.has(node.id) ||
        original.type !== node.type ||
        original.parentId !== node.parentId
      ) {
        return rejectNodeAddition(
          node.id,
          'invalid_replacement',
          '替换节点须唯一且保留原类型和父节点',
        )
      }
      changedIds.add(node.id)
      nodes[node.id] = node
    }
    /* 只删除明确指定的原节点，保留子节点和领域引用供最终文档校验 */
    for (const id of deletionIds) {
      if (changedIds.has(id) || !Object.hasOwn(document.nodes, id))
        return rejectNodeAddition(id, 'invalid_deletion', '删除目标须存在、唯一且不能同时替换')
      changedIds.add(id)
      delete nodes[id]
    }
    const rootNodeIds = deletionIds.length
      ? document.rootNodeIds.filter(/** id 按原顺序保留未删除的根 */ (id) => Object.hasOwn(nodes, id))
      : [...document.rootNodeIds]
    for (const node of additions) {
      if (Object.hasOwn(nodes, node.id) || changedIds.has(node.id)) {
        return rejectNodeAddition(node.id, 'duplicate_node_id', `节点 ID「${node.id}」已存在`)
      }
      changedIds.add(node.id)
      nodes[node.id] = node
      if (node.parentId === null) rootNodeIds.push(node.id)
    }

    const result = validateSceneDocument(
      { ...document, nodes, rootNodeIds },
      registry,
      document.nodes,
    )
    if (!result.success) return result

    return { success: true, data: publish(result.data, changedIds) }
  }

  /* additions 沿用原有批量新增接口，与混合变更共用一次完整校验 */
  function addNodes(additions: readonly SceneDocument['nodes'][string][]) {
    return applyNodeChanges(additions, [])
  }

  return {
    applyNodeChanges,
    getState,

    /** 保留会话初始快照，供宿主首次渲染使用 */
    getInitialState(): SceneSnapshot {
      return store.getInitialState().history.present
    },

    /** 返回与当前快照同步的可撤销、可重做状态及修改序号 */
    getHistoryState() {
      return store.getState().status
    },

    /** listener 按原契约接收新旧文档，返回取消订阅函数 */
    subscribe(listener: SceneListener) {
      let wrapped = listeners.get(listener)
      if (!wrapped) {
        /** current 和 previous 只向外提供对应的正式快照 */
        wrapped = (current, previous) => listener(current.history.present, previous.history.present)
        listeners.set(listener, wrapped)
      }
      return store.subscribe(wrapped)
    },

    /** 撤销最近一次正式提交，返回是否恢复了快照 */
    undo() {
      return publishHistory(adapter.undo(store.getState().history))
    },

    /** 重做上次撤销的提交，返回是否恢复了快照 */
    redo() {
      return publishHistory(adapter.redo(store.getState().history))
    },

    addNodes,

    /* 单个 node 沿用批量新增的校验、发布和回执 */
    addNode(node: SceneDocument['nodes'][string]) {
      return addNodes([node])
    },

    /* 按 nodeId 更新 fields 中的节点参数，完整校验通过后一次发布，返回是否成功 */
    updateNode(nodeId: string, fields: Readonly<Record<string, unknown>>) {
      const document = getState()
      const node = Object.hasOwn(document.nodes, nodeId) ? document.nodes[nodeId] : undefined
      if (!node) return false

      const updatedNode = { ...node, ...fields }
      if (
        updatedNode.id !== node.id ||
        updatedNode.type !== node.type ||
        updatedNode.parentId !== node.parentId
      ) {
        return false
      }

      return applyNodeChanges([], [updatedNode]).success
    },
  }
}
