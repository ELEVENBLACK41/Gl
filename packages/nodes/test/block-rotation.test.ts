/** 验证点边面局部旋转、选择中心、原始拓扑与无效变形诊断 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { buildBlockGeometry } from '../src/block/geometry.js'
import {
  blockDefinition,
  createBlockNode,
  resolveBlockSelection,
  rotateBlockComponents,
} from '../src/index.js'

const angle = Math.PI / 12

/* 整体已旋转的构件仍在自身坐标中转动侧面，中心与共享顶点身份不变 */
test('侧面绕局部 Y 旋转 15°，反向拖动按原拓扑重算', () => {
  const source = createBlockNode({
    parentId: 'level',
    size: [2, 2, 2],
    position: [3, 1, -2],
    rotation: Math.PI / 3,
  })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'side-2' }
  Object.assign(source.topology.vertices[4]!, { tag: '保留' })
  const original = structuredClone(source)
  for (const radians of [angle, -angle, angle]) {
    const result = rotateBlockComponents(source, face, { axis: 'y', angle: radians })
    if (!result.success) throw new Error(result.issue.message)
    const node = result.data
    expect(node.rotation).toBe(source.rotation)
    expect(node.position).toBe(source.position)
    expect(node.topology.faces).toBe(source.topology.faces)
    expect(node.topology.edges).toBe(source.topology.edges)
    const pivot = resolveBlockSelection(node, face)!.anchor
    expect(pivot[0]).toBeCloseTo(0, 12)
    expect(pivot[1]).toBe(1)
    expect(pivot[2]).toBeCloseTo(1, 12)
    for (const [i, vertex] of source.topology.vertices.entries()) {
      const [x, y, z] = vertex.position
      if (z === -1) expect(node.topology.vertices[i]).toBe(vertex)
      else
        expect(node.topology.vertices[i]).toEqual({
          ...vertex,
          position: [x * Math.cos(radians), y, 1 - x * Math.sin(radians)],
        })
    }
    expect(blockDefinition.floorplan(node)).not.toEqual(blockDefinition.floorplan(source))
    const model = buildBlockGeometry(node.topology)
    expect(model?.geometry.getAttribute('position').count).toBe(36)
    model?.geometry.dispose()
  }
  expect(source).toEqual(original)
})

/* 顶面绕局部水平轴得到合法斜顶，绕竖轴扭转会破坏侧面共面性 */
test('顶面绕 X、Z 使用右手方向，绕 Y 扭转拒绝', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  for (const axis of ['x', 'z'] as const) {
    const result = rotateBlockComponents(source, face, { axis, angle })
    if (!result.success) throw new Error(result.issue.message)
    const top = result.data.topology.vertices[5]!.position
    expect(top[1]).toBeCloseTo(2 + (axis === 'x' ? -1 : 1) * Math.sin(angle), 12)
    expect(top[axis === 'x' ? 0 : 2]).toBe(1)
    expect(blockDefinition.getFloorPlacementVolume(result.data)).toHaveProperty('convex')
  }
  expect(rotateBlockComponents(source, face, { axis: 'y', angle })).toMatchObject({
    success: false,
    issue: { message: expect.stringContaining('不共面') },
  })
})

/* 轴上点和整圈返回源节点，非有限角度、错误选择与非法边旋转不得发布 */
test('单点、轴上边与回零无变化，角度与选择错误可定位', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const edge = { nodeId: source.id, mode: 'edge' as const, selected: 'vertical-1' }
  const point = { ...edge, mode: 'vertex' as const, selected: 't2' }
  for (const selection of [point, edge]) {
    const result = rotateBlockComponents(source, selection, { axis: 'y', angle })
    expect(result.success && result.data).toBe(source)
  }
  /* 120 个 15° 档为五整圈，直接取余仍可能残留接近 2π 的尾差 */
  for (const radians of [0, Math.PI * 2, -Math.PI * 4, 120 * angle, -22 * Math.PI]) {
    const result = rotateBlockComponents(source, edge, { axis: 'x', angle: radians })
    expect(result.success && result.data).toBe(source)
  }
  expect(rotateBlockComponents(source, edge, { axis: 'x', angle })).toMatchObject({
    success: false,
  })
  expect(rotateBlockComponents(source, edge, { axis: 'y', angle: NaN })).toMatchObject({
    success: false,
    issue: { path: ['angle'] },
  })
  expect(
    rotateBlockComponents(source, { ...edge, nodeId: 'other' }, { axis: 'y', angle }),
  ).toMatchObject({ success: false, issue: { path: ['selection', 'selected'] } })
})

/* 累计角的舍入容差不能随圈数无限放大，把可识别的圈内角误判为零 */
test('大角度有明确余角时仍按余角变形', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'side-2' }
  const angle = 1.5e16
  const result = rotateBlockComponents(source, face, { axis: 'y', angle })
  if (!result.success) throw new Error(result.issue.message)
  expect(result.data).not.toBe(source)
  expect(result.data.topology.vertices[4]!.position).toEqual([
    Math.cos(angle),
    0,
    1 - Math.sin(angle),
  ])
})

/* 顶面转过直角时与相邻面发生折叠，不应依赖 cos(π/2) 的浮点残差撑开轮廓 */
test('旋转到折叠位置拒绝退化面', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  expect(rotateBlockComponents(source, face, { axis: 'x', angle: Math.PI / 2 }).success).toBe(false)
})
