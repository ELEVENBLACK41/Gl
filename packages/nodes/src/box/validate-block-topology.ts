/** 校验单个 Block 的组件引用和面环连接关系，几何形状另行检查 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { z } from 'zod'
import { type BlockTopology, BlockTopologySchema } from './topology.js'

/* a、b 是两个端点 ID，用有序二元组区分含任意分隔符的 ID */
function edgeKey(a: string, b: string) {
  return JSON.stringify(a < b ? [a, b] : [b, a])
}

/* topology 已通过字段解析，context 记录节点内的错误路径 */
function checkLinks(topology: BlockTopology, context: z.RefinementCtx) {
  /* path 对应原始组件下标，message 说明当前引用违反的规则 */
  function report(path: (string | number)[], message: string) {
    context.addIssue({ code: 'custom', path, message })
  }

  const { vertices, edges, faces } = topology
  if (!faces.length) return report(['faces'], '闭合体至少需要一个面')

  const vertexIds = new Set<string>()
  for (const kind of ['vertices', 'edges', 'faces'] as const) {
    const ids = kind === 'vertices' ? vertexIds : new Set<string>()
    for (const [index, { id }] of topology[kind].entries()) {
      if (ids.has(id)) report([kind, index, 'id'], `同类组件 ID「${id}」重复`)
      ids.add(id)
    }
  }

  const unused = new Set(vertexIds)
  const boundaries = new Map<string, { index: number; count: number; balance: number }>()
  for (const [index, edge] of edges.entries()) {
    const path = ['edges', index, 'vertexIds']
    const [a, b] = edge.vertexIds
    if (a === b) report(path, '边的两个端点必须不同')
    for (const [offset, id] of edge.vertexIds.entries()) {
      if (!vertexIds.has(id)) report([...path, offset], `边引用的顶点「${id}」不存在`)
      unused.delete(id)
    }
    const key = edgeKey(a, b)
    if (boundaries.has(key)) report(path, '相同端点之间的边重复')
    else boundaries.set(key, { index, count: 0, balance: 0 })
  }
  for (const [index, vertex] of vertices.entries()) {
    if (unused.has(vertex.id)) report(['vertices', index, 'id'], '顶点未连接任何边')
  }

  for (const [index, face] of faces.entries()) {
    const ring = face.vertexIds
    const seen = new Set<string>()
    for (const [offset, a] of ring.entries()) {
      const path = ['faces', index, 'vertexIds', offset]
      if (!vertexIds.has(a)) report(path, `面引用的顶点「${a}」不存在`)
      if (seen.has(a)) report(path, '面环不能重复经过同一顶点')
      seen.add(a)

      const b = ring[(offset + 1) % ring.length]!
      const boundary = boundaries.get(edgeKey(a, b))
      if (!boundary) {
        report(path, `面环缺少从「${a}」到「${b}」的边`)
        continue
      }
      /* 按端点 ID 的顺序计正负，两次反向经过同一条边才会抵消 */
      boundary.count++
      boundary.balance += a < b ? 1 : -1
    }
  }

  for (const { index, count, balance } of boundaries.values()) {
    const path = ['edges', index, 'vertexIds']
    if (count !== 2) report(path, `闭合体的边应由两个面共用，实际使用 ${count} 次`)
    else if (balance !== 0) report(path, '相邻面应沿相反方向经过共边')
  }
}

const linkedTopology = BlockTopologySchema.superRefine(checkLinks)

/* input 是待检查的拓扑数据，复用字段约束后再校验组件之间的连接 */
export function validateBlockTopologyLinks(input: unknown) {
  return linkedTopology.safeParse(input)
}
