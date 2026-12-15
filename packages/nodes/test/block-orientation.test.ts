/** 验证 Block 面退化、共面性和整体绕向，区分连接错误与几何错误 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { type BlockTopology, createBoxTopology } from '../src/block/topology.js'
import { validateBlockOrientation } from '../src/block/validate-block-orientation.js'
import { validateBlockTopologyLinks } from '../src/block/validate-block-topology.js'

/* topology 为待测几何，path 和 reason 必须同时匹配同一条诊断 */
function expectGeometryIssue(topology: BlockTopology, path: (string | number)[], reason: string) {
  expect(validateBlockTopologyLinks(topology).success).toBe(true)
  const result = validateBlockOrientation(topology)
  if (result.success) throw new Error('错误几何通过校验')
  expect(result.error.issues[0]).toMatchObject({ path, message: expect.stringContaining(reason) })
}

/* 远离局部原点的薄长方体仍应保持朝向，不应依赖面顺序或原点在实体内 */
test('平移和重排后仍能识别外向面，校验不改变输入', () => {
  const topology = createBoxTopology([0.125, 0.25, 0.5])
  for (const vertex of topology.vertices) {
    const [x, y, z] = vertex.position
    vertex.position = [x + 1e9, y - 1e9, z + 1e9]
  }
  topology.faces.reverse()
  topology.vertices.reverse()
  const original = structuredClone(topology)
  expect(validateBlockOrientation(topology)).toEqual({ success: true, data: original })
  expect(topology).toEqual(original)
})

/* 合法薄体的面积和体积虽小，各分量没有互相抵消 */
test('薄长方体不受固定面积或体积阈值影响', () => {
  const topology = createBoxTopology([1e-5, 1e-7, 1e-4])
  expect(validateBlockOrientation(topology).success).toBe(true)
})

/* 正有限尺寸的旧 Box 在计算两倍面积或六倍体积时可能超出浮点范围 */
test('极小体积与极大面积的长方体仍能判定朝向', () => {
  for (const size of [
    [1e-110, 1e-110, 1e-110],
    [1e154, 1, 1e154],
  ] as const) {
    const topology = createBoxTopology(size)
    expect(validateBlockOrientation(topology).success).toBe(true)
    for (const face of topology.faces) face.vertexIds.reverse()
    expectGeometryIssue(topology, ['faces'], '朝内')
  }
})

/* positions 按顶点编号给出四面体坐标，用三角面隔离浮点误差与多边面共面性 */
function tetrahedron(positions: [number, number, number][]): BlockTopology {
  const vertices = positions.map(
    /* position 为顶点坐标，index 同时确定面和边引用的局部 ID */
    (position, index) => ({ id: String(index), position }),
  )
  const edges: BlockTopology['edges'] = []
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      edges.push({ id: `e${i}${j}`, vertexIds: [String(i), String(j)] })
    }
  }
  return {
    vertices,
    edges,
    faces: [
      { id: 'a', vertexIds: ['0', '2', '1'] },
      { id: 'b', vertexIds: ['0', '1', '3'] },
      { id: 'c', vertexIds: ['0', '3', '2'] },
      { id: 'd', vertexIds: ['1', '2', '3'] },
    ],
  }
}

/* 顶点满足 y = x + z，调换参考点也不能把舍入残差判成实体 */
test('严格共面的四面体始终被识别为零体积', () => {
  const e = 2 ** -26
  const topology = tetrahedron([
    [0, 0, 0],
    [1, 1 + e, e],
    [0, 1, 1],
    [1 + e, 2 + e, 1],
  ])
  expectGeometryIssue(topology, ['faces'], '体积')
  topology.vertices.reverse()
  expectGeometryIssue(topology, ['faces'], '体积')
})

/* 检查朝向不限制实体形状，三个不共线的角点必定共面 */
test('细长三角面不因叉积舍入被误报为不共面', () => {
  const topology = tetrahedron([
    [0, 0, 0],
    [0.3, 0.4, 0.6],
    [0.601, 0.801, 1.2],
    [-1, 0, 0],
  ])
  expect(validateBlockOrientation(topology).success).toBe(true)
})

/* 用两个近似平行的向量构造共面四边形，二进制分母保证输入坐标可精确表示 */
test('细长斜面按叉积各分量的误差尺度判断共面', () => {
  const topology = createBoxTopology([2, 3, 4])
  const p = [123456789, 234567891, 198765432] as const
  const q = [123456, 234567, 345678] as const
  for (const vertex of topology.vertices) {
    const [x, y, z] = vertex.position
    const a = z < 0 ? (x < 0 ? 0 : 1) : x < 0 ? 1 : 3
    const b = z < 0 ? 0 : x < 0 ? 2 : 1
    for (const axis of [0, 1, 2] as const) {
      vertex.position[axis] = (a * p[axis] + b * q[axis]) / 2 ** 28
    }
    if (y > 0) vertex.position[0] -= 1
  }
  expect(validateBlockOrientation(topology).success).toBe(true)
})

/* 将底面和顶面的一个对应角向内收，原有四边形变为凹面 */
test('凹面局部拐角方向不同，整体仍然朝外', () => {
  const topology = createBoxTopology([2, 3, 4])
  for (const { position } of topology.vertices) {
    if (position[0] === 1 && position[2] === 2) {
      position[0] = -0.5
      position[2] = -1
    }
  }
  expect(validateBlockOrientation(topology).success).toBe(true)
})

/* 相邻面仍反向共边，单靠 S2-2a 的连接检查无法识别整体内翻 */
test('所有面同时反向时拒绝内翻的闭合体', () => {
  const topology = createBoxTopology([2, 3, 4])
  for (const face of topology.faces) face.vertexIds.reverse()
  expectGeometryIssue(topology, ['faces'], '朝内')
})

/* 两个顶点 ID 仍然不同，坐标重合后边长为零 */
test('重合端点定位到零长度边', () => {
  const topology = createBoxTopology([2, 3, 4])
  const [a, b] = topology.edges[0]!.vertexIds
  const start = topology.vertices.find(/* vertex 是边的起点候选 */ (vertex) => vertex.id === a)!
  const end = topology.vertices.find(/* vertex 是边的终点候选 */ (vertex) => vertex.id === b)!
  end.position = [...start.position]
  expectGeometryIssue(topology, ['edges', 0, 'vertexIds'], '端点重合')
})

/* 把首个侧面的四角改成四个不同的共线点，保留原有连接 */
test('零面积面能定位到面环', () => {
  const topology = createBoxTopology([2, 3, 4])
  const ring = topology.faces[0]!.vertexIds
  for (const vertex of topology.vertices) {
    const index = ring.indexOf(vertex.id)
    if (index >= 0) vertex.position = [index, 0, -2]
  }
  expectGeometryIssue(topology, ['faces', 0, 'vertexIds'], '面积')
})

/* 共线的小数坐标会让叉积带有舍入残差，仍应在首个面报告退化 */
test('小数坐标的共线面不能靠浮点残差通过面积检查', () => {
  const topology = createBoxTopology([2, 3, 4])
  const ring = topology.faces[0]!.vertexIds
  for (const vertex of topology.vertices) {
    const index = ring.indexOf(vertex.id)
    if (index >= 0) vertex.position = [0.1 * index, 0.3 * index, -2]
  }
  expectGeometryIssue(topology, ['faces', 0, 'vertexIds'], '面积')
})

/* 沿首个侧面的法向只推一个角，四边形的顶点不再共面 */
test('拒绝扭曲的非共面四边形', () => {
  const topology = createBoxTopology([2, 3, 4])
  topology.vertices[0]!.position[2] += 0.1
  expectGeometryIssue(topology, ['faces', 0, 'vertexIds'], '共面')
})

/* 扭曲四边形的两个相对顶点非常接近，长对角线可能掩盖短对角线方向的翘曲 */
test('循环移动面环起点不会让细长扭曲面通过', () => {
  const topology = createBoxTopology([2, 3, 4])
  const e = 2 ** -24
  const corners = [
    [0, 0, 0],
    [1, 1, 1],
    [2, 2 + e, 2 - e],
    [1 + e, 1, 1],
  ] as const
  for (const vertex of topology.vertices) {
    const [px, py, pz] = vertex.position
    const index = pz < 0 ? (px < 0 ? 0 : 1) : px < 0 ? 3 : 2
    const [x, y, z] = corners[index]
    vertex.position = [x, py > 0 ? y - 1 : y, z]
  }
  for (let i = 0; i < 4; i++) {
    for (const { vertexIds } of topology.faces) vertexIds.push(vertexIds.shift()!)
    expectGeometryIssue(topology, ['faces', 4, 'vertexIds'], '共面')
  }
})

/* 将顶面平移到底面所在平面，斜向错开以保留每个侧面的非零面积 */
test('各面均有面积也不能围成零体积实体', () => {
  const topology = createBoxTopology([2, 3, 4])
  for (const vertex of topology.vertices) {
    const [x, y, z] = vertex.position
    if (y > 0) vertex.position = [x + 0.5, 0, z + 0.5]
  }
  expectGeometryIssue(topology, ['faces'], '体积')
})

/* 将八个角投到同一个斜面上，点积各分量互相抵消后可能留下微小的正体积 */
test('压平到斜面后按零体积拒绝', () => {
  const topology = createBoxTopology([2, 3, 4])
  for (const vertex of topology.vertices) {
    const [x, y, z] = vertex.position
    const shift = y > 0 ? 0.5 : 0
    vertex.position = [x + shift, 0.2 * (x + shift) + 0.3 * (z + shift), z + shift]
  }
  expectGeometryIssue(topology, ['faces'], '体积')
})

/* 未通过连接校验时直接保留原始路径，不尝试读取缺失的坐标 */
test('悬空面顶点优先报告连接错误', () => {
  const topology = createBoxTopology([2, 3, 4])
  topology.faces[0]!.vertexIds[0] = 'missing'
  expect(validateBlockOrientation(topology)).toMatchObject({
    success: false,
    error: {
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['faces', 0, 'vertexIds', 0] }),
      ]),
    },
  })
})
