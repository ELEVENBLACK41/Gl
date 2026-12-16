/** 从按下时的 Block 和累计局部位移生成候选，失败时保留实体诊断路径 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { getBlockDisplayBounds } from './display-bounds.js'
import { type BlockNode, BlockNodeSchema } from './schema.js'
import { blockSelectionVertexIds, type Selection } from './selection.js'

/* source 是已校验的源节点，selection 指定点边面，delta 为相对按下位置的局部米数 */
export function translateBlockComponents(
  source: BlockNode,
  selection: Selection,
  delta: readonly [number, number, number],
) {
  const ids = blockSelectionVertexIds(source, selection)
  if (!ids)
    return {
      success: false as const,
      issue: { path: ['selection', 'selected'], message: '所选组件不存在或已切换构件' },
    }
  for (const axis of [0, 1, 2] as const) {
    if (!Number.isFinite(delta[axis]))
      return {
        success: false as const,
        issue: { path: ['delta', axis], message: '平移距离必须是有限数值' },
      }
  }

  /* 仅替换实际发生变化的顶点，邻面通过稳定 ID 共享同一次修改 */
  let changed = false
  const vertices = source.topology.vertices.map(
    /* vertex 来自源拓扑，不能在上一帧候选上累加 */
    (vertex) => {
      if (!ids.has(vertex.id)) return vertex
      const [x, y, z] = vertex.position
      const position: [number, number, number] = [x + delta[0], y + delta[1], z + delta[2]]
      if (position[0] === x && position[1] === y && position[2] === z) return vertex
      changed = true
      return { ...vertex, position }
    },
  )
  if (!changed) return { success: true as const, data: source }

  const candidate = { ...source, topology: { ...source.topology, vertices } }
  /* 正式 Schema 按面方向选择实体规则，保留源节点及组件上的扩展字段 */
  const result = BlockNodeSchema.safeParse(candidate)
  if (!result.success) return { success: false as const, issue: result.error.issues[0]! }
  if (!getBlockDisplayBounds(vertices))
    return {
      success: false as const,
      issue: { path: ['topology', 'vertices'], message: '移动后的顶点超出三维显示范围' },
    }
  return { success: true as const, data: candidate }
}
