/** 平移、缩放与旋转共用的顶点替换、等值判断与实体校验 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { getBlockDisplayBounds } from './display-bounds.js'
import { type BlockNode, BlockNodeSchema } from './schema.js'

type Point = [number, number, number]

/* source 为按下拓扑，ids 为去重后的选中顶点，transform 将原始局部点映射到本帧坐标 */
export function transformBlockVertices(
  source: BlockNode,
  ids: ReadonlySet<string>,
  transform: (point: readonly [number, number, number]) => Point,
) {
  /* 仅替换实际发生变化的顶点，邻面通过稳定 ID 共享同一次修改 */
  let changed = false
  const vertices = source.topology.vertices.map(
    /* vertex 来自源拓扑，不能在上一帧候选上累加 */
    (vertex) => {
      if (!ids.has(vertex.id)) return vertex
      const [x, y, z] = vertex.position
      const position = transform(vertex.position)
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
      issue: { path: ['topology', 'vertices'], message: '变换后的顶点超出三维显示范围' },
    }
  return { success: true as const, data: candidate }
}
