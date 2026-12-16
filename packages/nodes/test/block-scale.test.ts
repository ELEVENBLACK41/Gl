/** 验证局部组件缩放的选择中心、共享拓扑、无效倍率与几何边界 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { buildBlockGeometry } from '../src/block/geometry.js'
import {
  type BlockNode,
  blockDefinition,
  createBlockNode,
  resolveBlockSelection,
  scaleBlockComponents,
} from '../src/index.js'

/* source 为原始节点，x、z 独立控制顶面局部半宽与半深 */
function scaleTop(source: BlockNode, x: number, z: number) {
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  const result = scaleBlockComponents(source, face, [x, 1, z])
  if (!result.success) throw new Error(result.issue.message)
  return result.data
}

/* 先后两次拖动与一次双轴变换应得到同一拓扑，底面不受影响 */
test('顶面缩至 50% 或放大至 150%，位置、朝向、组件与扩展均保留', () => {
  const source = createBlockNode({
    parentId: 'level',
    position: [3, 1, 5],
    size: [2, 2, 2],
    rotation: Math.PI / 3,
  })
  Object.assign(source.topology.vertices[1]!, { tag: '保留' })
  const original = structuredClone(source)
  for (const factor of [0.5, 1.5]) {
    const scaled = scaleTop(source, factor, factor)
    expect(scaleTop(scaleTop(source, factor, 1), 1, factor)).toEqual(scaled)
    expect(scaled.position).toEqual(source.position)
    expect(scaled.rotation).toBe(source.rotation)
    expect(scaled.topology.faces).toBe(source.topology.faces)
    expect(scaled.topology.edges).toBe(source.topology.edges)
    for (const [i, vertex] of source.topology.vertices.entries()) {
      const [x, y, z] = vertex.position
      if (!y) expect(scaled.topology.vertices[i]).toBe(vertex)
      else
        expect(scaled.topology.vertices[i]).toEqual({
          ...vertex,
          position: [x * factor, y, z * factor],
        })
    }
    expect(blockDefinition.getFloorPlacementVolume(scaled)).toHaveProperty('convex')
    const model = buildBlockGeometry(scaled.topology)
    expect(model?.geometry.getAttribute('position').count).toBe(36)
    model?.geometry.dispose()
  }
  expect(source).toEqual(original)
  expect(scaleTop(source, 1, 1)).toBe(source)
})

/* 顶面已偏离节点原点，按自身顶点均值缩放，单边独立缩短会扭曲长方体邻面 */
test('偏移顶面以自身中心缩放，单点及零跨度轴不写入', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  for (const vertex of source.topology.vertices) vertex.position[0] += 3
  const scaled = scaleTop(source, 0.5, 1)
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  expect(resolveBlockSelection(scaled, face)?.anchor).toEqual([3, 2, 0])
  expect(scaled.topology.vertices[1]!.position).toEqual([2.5, 2, -1])
  const edge = { ...face, mode: 'edge' as const, selected: 'top-2' }
  const resized = scaleBlockComponents(source, edge, [0.5, 1, 1])
  expect(resized).toMatchObject({
    success: false,
    issue: { message: expect.stringContaining('不共面') },
  })
  for (const selection of [face, edge, { ...face, mode: 'vertex' as const, selected: 't2' }]) {
    const result = scaleBlockComponents(source, selection, [1, 2, 1])
    expect(result.success && result.data).toBe(source)
  }
})

/* 四面体的三角邻面可随边变形，缩短边时只改两个端点 */
test('合法边缩放围绕中点并保留其他顶点', () => {
  const source = createBlockNode({ parentId: 'level' })
  source.topology = {
    vertices: [
      { id: 'a', position: [2, 0, 0] },
      { id: 'b', position: [4, 0, 0] },
      { id: 'c', position: [2, 2, 0] },
      { id: 'd', position: [2, 0, 2] },
    ],
    edges: ['ab', 'ac', 'ad', 'bc', 'bd', 'cd'].map(
      /* 边名由两个顶点 ID 组成 */ (id) => ({ id, vertexIds: [id[0]!, id[1]!] }),
    ),
    faces: ['acb', 'abd', 'adc', 'bcd'].map(
      /* 面名按外侧环序排列 */ (id) => ({ id, vertexIds: [...id] }),
    ),
  }
  const edge = { nodeId: source.id, mode: 'edge' as const, selected: 'ab' }
  const resized = scaleBlockComponents(source, edge, [0.5, 1, 1])
  if (!resized.success) throw new Error(resized.issue.message)
  expect(resolveBlockSelection(resized.data, edge)?.anchor).toEqual([3, 0, 0])
  expect(resized.data.topology.vertices[0]!.position).toEqual([2.5, 0, 0])
  expect(resized.data.topology.vertices[1]!.position).toEqual([3.5, 0, 0])
  expect(resized.data.topology.vertices.slice(2)).toEqual(source.topology.vertices.slice(2))
})

/* 任何轴都禁止压平和翻转，失效选择不能退回整体缩放 */
test('拒绝非法倍率、失效选择和破坏共面的候选，后续恢复不受影响', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  for (const factor of [0, -1, Infinity, NaN]) {
    expect(scaleBlockComponents(source, face, [1, 1, factor])).toMatchObject({
      success: false,
      issue: { path: ['factors', 2] },
    })
  }
  expect(scaleBlockComponents(source, { ...face, selected: 'missing' }, [2, 1, 1]).success).toBe(
    false,
  )
  const shifted = scaleTop(source, 0.5, 0.5)
  expect(scaleBlockComponents(shifted, { ...face, selected: 'side-1' }, [1, 2, 1]).success).toBe(
    false,
  )
  expect(scaleTop(source, 1, 1)).toBe(source)
})
