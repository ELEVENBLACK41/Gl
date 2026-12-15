/** 验证单个竖直拉伸体的外环、共面分片和不支持的几何边界 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { type BlockTopology, createBoxTopology } from '../src/box/topology.js'
import { validateBlockOrientation } from '../src/box/validate-block-orientation.js'
import { validateBlockPrism } from '../src/box/validate-block-prism.js'

/* points 是 XZ 坐标，caps 为底面分片，沿 outline 各环建立侧面，内环与外环绕向相反 */
function prism(points: [number, number][], caps: number[][], outline: number[][]): BlockTopology {
  const topology: BlockTopology = { vertices: [], edges: [], faces: [] }
  for (const [i, [x, z]] of points.entries()) {
    topology.vertices.push(
      { id: `b${i}`, position: [x, -1, z] },
      { id: `t${i}`, position: [x, 2, z] },
    )
  }
  const seen = new Set<string>()
  /* vertexIds 给出面环点序，每条无向边只登记一次 */
  function addFace(vertexIds: string[]) {
    topology.faces.push({ id: `f${topology.faces.length}`, vertexIds })
    for (const [i, a] of vertexIds.entries()) {
      const b = vertexIds[(i + 1) % vertexIds.length]!
      const id = [a, b].sort().join('-')
      if (seen.has(id)) continue
      seen.add(id)
      topology.edges.push({ id, vertexIds: [a, b] })
    }
  }
  for (const cap of caps) {
    addFace(cap.map(/* i 指向底面顶点 */ (i) => `b${i}`))
    addFace(cap.map(/* i 指向对应顶面顶点 */ (i) => `t${i}`).reverse())
  }
  for (const ring of outline) {
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length]!
      addFace([`b${a}`, `t${a}`, `t${b}`, `b${b}`])
    }
  }
  return topology
}

/* topology 必须先通过连接和朝向校验，reason 区分实体阶段的具体拒绝原因 */
function expectPrismIssue(topology: BlockTopology, reason: string, path: (string | number)[]) {
  expect(validateBlockOrientation(topology).success).toBe(true)
  const result = validateBlockPrism(topology)
  if (result.success) throw new Error('不支持的拉伸体通过校验')
  expect(result.error.issues[0]).toMatchObject({ path, message: expect.stringContaining(reason) })
}

/* 标准 Box 及历史尺寸边界均沿用原坐标，极端尺寸仅在校验时缩放 */
test('长方体通过校验且不改写局部顶点', () => {
  for (const size of [
    [2, 3, 4],
    [1e-110, 1e-110, 1e-110],
    [1e154, 1, 1e154],
  ] as const) {
    const box = createBoxTopology(size)
    const original = structuredClone(box)
    expect(validateBlockPrism(box)).toEqual({ success: true, data: original })
    expect(box).toEqual(original)
  }
})

/* 2 × 2 的底面连续向 +X 和 +Z 挤出，顶底各保留三个分片，轮廓面积为 7 ㎡ */
test('L 形允许完整凹面与连续挤出的共面分片', () => {
  const points: [number, number][] = [
    [0, 0],
    [2, 0],
    [3, 0],
    [3, 2],
    [3, 3],
    [2, 3],
    [2, 2],
    [0, 2],
  ]
  const outer = [[0, 1, 2, 3, 4, 5, 6, 7]]
  const pieces = [
    [0, 1, 6, 7],
    [1, 2, 3, 6],
    [6, 3, 4, 5],
  ]
  for (const caps of [outer, pieces]) {
    const topology = prism(points, caps, outer)
    topology.faces.reverse()
    expect(validateBlockPrism(topology).success).toBe(true)
  }
})

/* 斜边仍可竖直拉伸，同一水平面可以拆成三角形 */
test('允许带斜边且上下端面已三角化的拉伸体', () => {
  const topology = prism(
    [
      [0, 0],
      [3, 1],
      [2, 4],
      [-1, 3],
    ],
    [
      [0, 1, 2],
      [0, 2, 3],
    ],
    [[0, 1, 2, 3]],
  )
  expect(validateBlockPrism(topology).success).toBe(true)
})

/* 连续两处微小转折可分别接近共线，但首尾长弦会偏离原始底边 */
test('近共线转角不能抹去侧面对应的原始底边', () => {
  const e = 3 * 2 ** -46
  const outline = [[0, 1, 2, 3, 4]]
  const topology = prism(
    [
      [0, 0],
      [1, 1],
      [2, 2 + e],
      [3, 3 + 3 * e],
      [0, 4],
    ],
    outline,
    outline,
  )
  expect(validateBlockPrism(topology).success).toBe(true)
})

/* 两个接近的乘积舍入为同一浮点数，实际顶点位于边外，不能当作非相邻边接触 */
test('区分极窄的凹口与实际接触的轮廓', () => {
  const step = 2 ** -27
  const outline = [[0, 1, 2, 3]]
  const topology = prism(
    [
      [0, 0],
      [1 - step, 1 - 2 * step],
      [1, 0],
      [1, 1 - step],
    ],
    outline,
    outline,
  )
  expect(validateBlockPrism(topology).success).toBe(true)
})

/* 在侧面内部加一个中间高度的顶点并拆成四个三角形，不改变顶底轮廓 */
test('允许同一竖直侧面沿高度分片，但拒绝分片向外鼓起', () => {
  const topology = createBoxTopology([2, 3, 4])
  const side = topology.faces.shift()!
  const center: BlockTopology['vertices'][number] = { id: 'center', position: [0, 1, -2] }
  topology.vertices.push(center)
  for (const [i, id] of side.vertexIds.entries()) {
    const next = side.vertexIds[(i + 1) % side.vertexIds.length]!
    topology.edges.push({ id: `spoke-${i}`, vertexIds: [id, center.id] })
    topology.faces.push({ id: `piece-${i}`, vertexIds: [id, next, center.id] })
  }
  expect(validateBlockPrism(topology).success).toBe(true)
  center.position[2] -= 0.5
  expectPrismIssue(topology, '竖直展开', ['faces', 5, 'vertexIds'])
})

/* 两个交叉区域的面积不相等，排除仅依靠有向体积识别自交的可能 */
test('拒绝仍有正体积的自交面', () => {
  const outline = [[0, 1, 2, 3]]
  const topology = prism(
    [
      [0, 0],
      [3, 2],
      [0, 2],
      [1, 0],
    ],
    outline,
    outline,
  )
  expectPrismIssue(topology, '自交', ['faces', 0, 'vertexIds'])
})

/* 各分片单独合法，最后一片与第一片相交，需检查拼接后的外环 */
test('共面分片不能隐藏轮廓自交', () => {
  const points: [number, number][] = [
    [0, 0],
    [3, 0],
    [3, 3],
    [0, 3],
    [0, -1],
    [1, -1],
    [1, 2],
    [2, 2],
    [2, 1],
    [0, 1],
  ]
  const caps = [
    [0, 1, 8, 9],
    [1, 2, 7, 8],
    [2, 3, 6, 7],
    [3, 4, 5, 6],
  ]
  const topology = prism(points, caps, [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]])
  expectPrismIssue(topology, '外环自交', ['faces'])
})

/* 每个独立三棱柱都能通过朝向检查，组合后仍需拒绝多实体 */
test('拒绝两个分离的闭合实体', () => {
  const rings = [
    [0, 1, 2],
    [3, 4, 5],
  ]
  const topology = prism(
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [2, 0],
      [3, 0],
      [2, 1],
    ],
    rings,
    rings,
  )
  expectPrismIssue(topology, '分离', ['faces'])
})

/* 四个水平分片围成方环，内外侧面和端面完整闭合 */
test('拒绝中间有贯穿孔的方环', () => {
  const topology = prism(
    [
      [0, 0],
      [3, 0],
      [3, 3],
      [0, 3],
      [1, 1],
      [2, 1],
      [2, 2],
      [1, 2],
    ],
    [
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ],
    [
      [0, 1, 2, 3],
      [4, 7, 6, 5],
    ],
  )
  expectPrismIssue(topology, '孔洞', ['faces'])
})

/* 顶面倾斜和顶面错位都可保持闭合及正体积，但不能用单个等高占用体表示 */
test('拒绝斜切顶面和悬挑的斜侧面', () => {
  const sloped = createBoxTopology([2, 3, 4])
  for (const { position } of sloped.vertices) {
    if (position[1] > 0) position[1] += position[0]
  }
  expectPrismIssue(sloped, '竖直展开', ['faces', 5, 'vertexIds'])
  const overhang = createBoxTopology([2, 3, 4])
  for (const { position } of overhang.vertices) {
    if (position[1] > 0) position[0] += 1
  }
  expectPrismIssue(overhang, '竖直展开', ['faces', 0, 'vertexIds'])
})

/* 连接与朝向阶段的诊断路径应原样返回 */
test('前置校验失败时不推导轮廓', () => {
  const topology = createBoxTopology([2, 3, 4])
  topology.faces.pop()
  expect(validateBlockPrism(topology)).toEqual(validateBlockOrientation(topology))
})
