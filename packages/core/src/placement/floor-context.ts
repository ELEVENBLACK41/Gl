/** 按场景快照复用构件分组和领域提供的正式占地 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { NodeRegistry } from '../registry/registry.js'
import type { FloorPlanPolygon, NodeDefinition } from '../registry/types.js'
import { isSceneSnapshot, type SceneSnapshot } from '../store/scene-store.js'

type Node = SceneSnapshot['nodes'][string]
interface FloorContext {
  readonly directPlacementOnly: boolean
  readonly nodesByLevel: ReadonlyMap<string, readonly Node[]>
  readonly footprints: ReadonlyMap<string, FloorPlanPolygon>
}

const contexts = new WeakMap<SceneSnapshot, WeakMap<NodeRegistry, FloorContext>>()
const batches = new WeakMap<
  Node,
  {
    definition: NodeDefinition
    nodes: Node[]
    plans: ReadonlyMap<string, FloorPlanPolygon>
  }
>()

/* 同层同类 nodes 保持原引用时复用 definition 的计算结果，其他构件变更不会重建墙角 */
function getPlans(nodes: Node[], definition: NodeDefinition) {
  const first = nodes[0]!
  const batch = batches.get(first)
  if (
    batch?.definition === definition &&
    batch.nodes.length === nodes.length &&
    nodes.every(/* 按稳定索引比较冻结节点 */ (node, index) => node === batch.nodes[index])
  ) {
    return batch.plans
  }
  const plans = definition.buildFloorPlans!(nodes)
  batches.set(first, { definition, nodes, plans })
  return plans
}

/* 从同一 snapshot 和 registry 获取只读索引，正式轮廓不由查询调用者手工拼接 */
export function getFloorContext(snapshot: SceneSnapshot, registry: NodeRegistry): FloorContext {
  const entries = isSceneSnapshot(snapshot)
    ? (contexts.get(snapshot) ?? new WeakMap<NodeRegistry, FloorContext>())
    : undefined
  const cached = entries?.get(registry)
  if (cached) return cached
  const nodesByLevel = new Map<string, Node[]>()
  const footprints = new Map<string, FloorPlanPolygon>()
  let directPlacementOnly = true
  for (const node of Object.values(snapshot.nodes)) {
    const definition = registry.get(node.type)
    if (definition?.getFloorPlacementVolume && definition.placementLevel !== 'parent')
      directPlacementOnly = false
    if (node.parentId === null) continue
    const children = nodesByLevel.get(node.parentId)
    if (children) children.push(node)
    else nodesByLevel.set(node.parentId, [node])
  }
  for (const children of nodesByLevel.values()) {
    const groups = new Map<NodeDefinition, Node[]>()
    for (const node of children) {
      const definition = registry.get(node.type)
      if (!definition?.buildFloorPlans) continue
      const group = groups.get(definition)
      if (group) group.push(node)
      else groups.set(definition, [node])
    }
    for (const [definition, group] of groups) {
      const plans = entries ? getPlans(group, definition) : definition.buildFloorPlans!(group)
      for (const [id, plan] of plans) footprints.set(id, plan)
    }
  }
  const context = { nodesByLevel, footprints, directPlacementOnly }
  if (entries) {
    entries.set(registry, context)
    contexts.set(snapshot, entries)
  }
  return context
}
