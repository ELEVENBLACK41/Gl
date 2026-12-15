/** 验证长方体初始拓扑的局部坐标、闭合面环和组件身份 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { assert, expect, test } from 'vitest'
import { BlockTopologySchema, createBoxTopology } from '../src/block/topology.js'

/* 三轴取不同尺寸，检查底面中心锚点和每个角点的位置 */
test('2 × 3 × 4 m 长方体的八个角点以底面中心为局部原点', () => {
  const { vertices } = createBoxTopology([2, 3, 4])
  expect(vertices).toHaveLength(8)
  const positions = new Set<string>()
  for (const { position } of vertices) positions.add(position.join(','))
  for (const x of [-1, 1]) {
    for (const y of [0, 3]) {
      for (const z of [-2, 2]) expect(positions.has(`${x},${y},${z}`)).toBe(true)
    }
  }
})

/* 从面环独立计算有向边和法线，避免测试依赖生成器的顶点编号或面顺序 */
test('六个四边形法线朝外，十二条边各由两个相邻面反向共用', () => {
  const { vertices, edges, faces } = createBoxTopology([2, 3, 4])
  expect(edges).toHaveLength(12)
  expect(faces).toHaveLength(6)
  for (const components of [vertices, edges, faces]) {
    const ids = new Set<string>()
    for (const { id } of components) ids.add(id)
    expect(ids.size).toBe(components.length)
  }

  const points = new Map<string, [number, number, number]>()
  for (const vertex of vertices) points.set(vertex.id, vertex.position)
  const directedEdges = new Set<string>()
  for (const edge of edges) {
    const [a, b] = edge.vertexIds
    expect(a).not.toBe(b)
    directedEdges.add(`${a}>${b}`)
    directedEdges.add(`${b}>${a}`)
  }
  expect(directedEdges.size).toBe(24)

  const center = [0, 1.5, 0] as const
  const planes = new Set<string>()
  for (const { vertexIds } of faces) {
    expect(vertexIds).toHaveLength(4)
    expect(new Set(vertexIds).size).toBe(4)
    for (const [i, id] of vertexIds.entries()) {
      const next = vertexIds[(i + 1) % vertexIds.length]
      expect(directedEdges.delete(`${id}>${next}`)).toBe(true)
    }

    /* 通过顶点 id 还原面环，按右手系计算法线在固定坐标轴上的分量 */
    const [a, b, c, d] = vertexIds.map((id) => points.get(id))
    assert(a && b && c && d, '面环引用了不存在的顶点')
    for (const [axis, u, v] of [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
    ] as const) {
      if (a[axis] !== b[axis] || a[axis] !== c[axis] || a[axis] !== d[axis]) continue
      const normal = (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u])
      expect(normal * (a[axis] - center[axis])).toBeGreaterThan(0)
      planes.add(`${axis}:${a[axis]}`)
    }
  }
  expect(planes.size).toBe(6)
  expect(directedEdges.size).toBe(0)
})

/* 每次创建独立数据，序列化和恢复时保留局部 ID 及引用 */
test('重复创建及 JSON 往返保留相同的拓扑，修改一个实例不影响另一个', () => {
  const first = createBoxTopology([2, 3, 4])
  const second = createBoxTopology([2, 3, 4])
  const restored = BlockTopologySchema.parse(JSON.parse(JSON.stringify(first)))
  expect(first).toEqual(second)
  expect(restored).toEqual(first)
  first.vertices[0]!.position[0] += 1
  first.edges[0]!.vertexIds.reverse()
  first.faces[0]!.vertexIds.reverse()
  expect(second).toEqual(restored)
})

/* 每一轴都必须遵守 Box 的正有限尺寸约束 */
test('拒绝零、负数和非有限尺寸', () => {
  for (const value of [0, -1, Number.NaN, Infinity, -Infinity]) {
    for (const axis of [0, 1, 2]) {
      const size: [number, number, number] = [2, 3, 4]
      size[axis] = value
      /* size 每次只替换一个轴，确保三轴都经过校验 */
      expect(() => createBoxTopology(size)).toThrow()
    }
  }
})

/* 最小正数通过正尺寸校验后，折半会变成零，导致两侧顶点重合 */
test('拒绝半宽或半深下溢为零的长方体', () => {
  /* 沿 X 轴折半时必须能区分左右两侧 */
  expect(() => createBoxTopology([Number.MIN_VALUE, 3, 4])).toThrow(RangeError)
  /* 沿 Z 轴折半时必须能区分前后两侧 */
  expect(() => createBoxTopology([2, 3, Number.MIN_VALUE])).toThrow(RangeError)
})
