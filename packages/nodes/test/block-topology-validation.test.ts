/** 验证 Block 内部的点边面引用、闭合关系和错误定位 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { type BlockTopology, createBoxTopology } from '../src/block/topology.js'
import { validateBlockTopologyLinks } from '../src/block/validate-block-topology.js'

/* topology 是损坏的样例，path 定位字段，reason 区分同一路径上的不同领域诊断 */
function expectIssue(topology: BlockTopology, path: (string | number)[], reason?: string) {
  const result = validateBlockTopologyLinks(topology)
  if (result.success) throw new Error('错误拓扑通过校验')
  const issue = reason ? { path, message: expect.stringContaining(reason) } : { path }
  expect(result.error.issues).toContainEqual(expect.objectContaining(issue))
}

/* 顶点、边、面使用独立的 ID 空间，边的存储方向与面环绕向无关 */
test('重排组件、反转边端点和跨类复用 ID 不影响合法拓扑', () => {
  const topology = createBoxTopology([2, 3, 4])
  topology.vertices.reverse()
  topology.edges.reverse()
  topology.faces.reverse()
  topology.edges[0]!.vertexIds.reverse()
  topology.edges[0]!.id = topology.vertices[0]!.id
  topology.faces[0]!.id = topology.vertices[0]!.id
  const original = structuredClone(topology)
  expect(validateBlockTopologyLinks(topology)).toEqual({ success: true, data: original })
  expect(topology).toEqual(original)
})

/* 逐类制造重复 ID，检查路径指向后出现的组件 */
test('同类组件 ID 必须唯一，坐标必须有限', () => {
  for (const kind of ['vertices', 'edges', 'faces'] as const) {
    const topology = createBoxTopology([2, 3, 4])
    topology[kind][1]!.id = topology[kind][0]!.id
    expectIssue(topology, [kind, 1, 'id'], '重复')
  }
  const topology = createBoxTopology([2, 3, 4])
  topology.vertices[0]!.position[2] = Infinity
  expectIssue(topology, ['vertices', 0, 'position', 2])
})

/* 边和面分别引用不存在的顶点，定位到具体下标 */
test('拒绝悬空引用和孤立顶点', () => {
  for (const kind of ['edges', 'faces'] as const) {
    const topology = createBoxTopology([2, 3, 4])
    topology[kind][0]!.vertexIds[1] = 'missing'
    expectIssue(topology, [kind, 0, 'vertexIds', 1], '顶点「missing」不存在')
  }
  const topology = createBoxTopology([2, 3, 4])
  topology.vertices.push({ id: 'unused', position: [0, 1, 0] })
  expectIssue(topology, ['vertices', 8, 'id'], '未连接任何边')
})

/* 正反两个端点顺序都表示同一条无向边 */
test('拒绝自环和反向重复边', () => {
  const topology = createBoxTopology([2, 3, 4])
  const [a, b] = topology.edges[0]!.vertexIds
  topology.edges[1]!.vertexIds = [a, a]
  expectIssue(topology, ['edges', 1, 'vertexIds'], '端点必须不同')
  topology.edges[1]!.vertexIds = [b, a]
  expectIssue(topology, ['edges', 1, 'vertexIds'], '边重复')
})

/* 首点只记录一次，末点回到首点也必须有边 */
test('拒绝面环重复顶点及缺失的闭合边', () => {
  const topology = createBoxTopology([2, 3, 4])
  const ring = topology.faces[0]!.vertexIds
  ring.push(ring[0]!)
  expectIssue(topology, ['faces', 0, 'vertexIds', 4], '重复经过同一顶点')
  ring.pop()
  const closingEdge = topology.edges.findIndex(
    /* edge 同时连接面环的首尾顶点 */
    (edge) => edge.vertexIds.includes(ring[0]!) && edge.vertexIds.includes(ring.at(-1)!),
  )
  expect(closingEdge).toBeGreaterThanOrEqual(0)
  topology.edges.splice(closingEdge, 1)
  expectIssue(topology, ['faces', 0, 'vertexIds', 3], '面环缺少')
})

/* 同一条边必须由两个面反向共用，分别破坏使用次数和绕向 */
test('拒绝空壳、开口、三个面共边和相邻面同向用边', () => {
  expectIssue({ vertices: [], edges: [], faces: [] }, ['faces'], '至少需要一个面')
  const topology = createBoxTopology([2, 3, 4])
  const face = topology.faces.pop()!
  const edgeIndex = topology.edges.findIndex(
    /* edge 的两个端点都在被移除的面上 */
    (edge) =>
      edge.vertexIds.every(
        /* id 为当前边的一个端点 */
        (id) => face.vertexIds.includes(id),
      ),
  )
  expectIssue(topology, ['edges', edgeIndex, 'vertexIds'], '实际使用 1 次')
  topology.faces.push(face, { ...face, id: 'extra' })
  expectIssue(topology, ['edges', edgeIndex, 'vertexIds'], '实际使用 3 次')
  topology.faces.pop()
  face.vertexIds.reverse()
  expectIssue(topology, ['edges', edgeIndex, 'vertexIds'], '相反方向')
})
