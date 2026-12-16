/** 验证平面凸多面体的独立识别范围和正式 Block 的兼容边界 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { createBlockNode } from '../src/block/create.js'
import { BlockNodeSchema } from '../src/block/schema.js'
import { type BlockTopology, createBoxTopology } from '../src/block/topology.js'
import { validateBlockConvex } from '../src/block/validate-block-convex.js'
import { validateBlockOrientation } from '../src/block/validate-block-orientation.js'

/* scale 控制顶面宽深，shift 为水平错移量，slope 控制顶面沿 X 的坡度 */
function shape(scale = 1, shift = 0, slope = 0) {
  const topology = createBoxTopology([2, 2, 2])
  for (const vertex of topology.vertices) {
    const [x, y, z] = vertex.position
    if (y) vertex.position = [x * scale + shift, y + slope * x, z * scale]
  }
  return topology
}

/* topology 为非法候选，reason 指定预期错误，返回原始组件路径 */
function rejected(topology: BlockTopology, reason: string) {
  const result = validateBlockConvex(topology)
  if (result.success) throw new Error('意外接受了非法凸体')
  const issue = result.error.issues[0]!
  expect(issue.message).toContain(reason)
  return issue.path
}

/* 检查不同变形和面环循环移位，保留组件 ID 与源坐标 */
test('长方体、斜柱体、正倒棱台和斜顶均通过且不改输入', () => {
  for (const topology of [shape(), shape(1, 3), shape(0.5), shape(1.5), shape(1, 0, 0.25)]) {
    topology.vertices.reverse()
    for (const { vertexIds } of topology.faces) vertexIds.push(vertexIds.shift()!)
    const before = structuredClone(topology)
    expect(validateBlockConvex(topology)).toEqual({ success: true, data: before })
    expect(topology).toEqual(before)
  }
})

/* 版本 1 仍保存原始拓扑，凸体与竖直拉伸体共用正式入口 */
test('正式节点接受棱台、斜柱体和斜顶，保留原始组件与扩展', () => {
  const node = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  for (const topology of [shape(), shape(0.5), shape(1.5), shape(1, 3), shape(1, 0, 0.25)]) {
    Object.assign(topology.faces[0]!, { label: '侧面' })
    node.topology = topology
    expect(BlockNodeSchema.parse(JSON.parse(JSON.stringify(node)))).toEqual(node)
  }
})

/* 新增斜面类型必须能生成居中的显示缓冲，旧竖直拉伸体仍保留加载兼容性 */
test('拒绝超出三维显示范围的棱台', () => {
  const node = createBlockNode({ parentId: 'level' })
  node.topology = shape(0.5)
  for (const { position } of node.topology.vertices) position[0] *= 1e39
  expect(validateBlockConvex(node.topology).success).toBe(true)
  expect(BlockNodeSchema.safeParse(node).success).toBe(false)
})

/* 上下对应角点同时移到轮廓内侧，形成合法的凹形竖直拉伸体 */
test('凹形继续由原路径接受，凸体校验指出外侧顶点', () => {
  const node = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  for (const vertex of node.topology.vertices) {
    if (vertex.id.endsWith('2')) vertex.position = [-0.5, vertex.position[1], -0.5]
  }
  expect(BlockNodeSchema.safeParse(node).success).toBe(true)
  expect(rejected(node.topology, '外侧')).toEqual(['faces', 1, 'vertexIds'])
})

/* 沿顶面对角线拆成两个共面三角形，原有拉伸体继续允许这种分片 */
test('共面分片保留原路径，独立凸体校验要求每个平面一个完整面', () => {
  const node = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const { edges, faces } = node.topology
  edges.push({ id: 'diagonal', vertexIds: ['t3', 't1'] })
  faces.pop()
  faces.push(
    { id: 'panel-a', vertexIds: ['t3', 't2', 't1'] },
    { id: 'panel-b', vertexIds: ['t3', 't1', 't0'] },
  )
  expect(BlockNodeSchema.safeParse(node).success).toBe(true)
  expect(rejected(node.topology, '面环外顶点')).toEqual(['faces', 5, 'vertexIds'])
})

/* 通过原始路径区分退化边、零面积、非共面与整体内翻 */
test('原有几何诊断保持可定位', () => {
  expect(rejected(shape(0), '端点重合')).toEqual(['edges', 1, 'vertexIds'])
  const twisted = shape()
  twisted.vertices[1]!.position[1] += 0.25
  expect(rejected(twisted, '不共面')).toEqual(['faces', 5, 'vertexIds'])
  const reversed = shape()
  for (const face of reversed.faces) face.vertexIds.reverse()
  expect(rejected(reversed, '整体朝内')).toEqual(['faces'])
})

/* 交叉轮廓的两瓣等大时有向面积抵消，不等大时必须由简单环检查拒绝 */
test('区分零面积和仍有正体积的自交面', () => {
  for (const width of [1, 3]) {
    const topology = shape()
    const corners = [
      [0, 0],
      [width, 2],
      [0, 2],
      [1, 0],
    ] as const
    for (const vertex of topology.vertices) {
      const [x, z] = corners[Number(vertex.id.slice(1))]!
      vertex.position = [x, vertex.position[1], z]
    }
    topology.faces.unshift(topology.faces.splice(4, 1)[0]!)
    expect(rejected(topology, width === 1 ? '面积为零' : '自交')).toEqual(['faces', 0, 'vertexIds'])
  }
})

/* 两个不同 ID 的重叠壳体都满足共边与正体积条件，不能作为一个凸体接受 */
test('拒绝重复覆盖的闭合壳体', () => {
  const topology = shape()
  const copy = shape()
  for (const vertex of copy.vertices) vertex.id += '-copy'
  for (const item of [...copy.edges, ...copy.faces]) {
    item.id += '-copy'
    for (const [i, id] of item.vertexIds.entries()) item.vertexIds[i] = id + '-copy'
  }
  topology.vertices.push(...copy.vertices)
  topology.edges.push(...copy.edges)
  topology.faces.push(...copy.faces)
  expect(validateBlockOrientation(topology).success).toBe(true)
  expect(rejected(topology, '面环外顶点')).toEqual(['faces', 0, 'vertexIds'])
})
