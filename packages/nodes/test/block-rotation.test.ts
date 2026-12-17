/** 验证点边面局部旋转、选择中心、原始拓扑与无效变形诊断 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { buildBlockGeometry } from '../src/block/geometry.js'
import {
  blockDefinition,
  createBlockNode,
  resolveBlockSelection,
  rotateBlockComponents,
  translateBlockComponents,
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

/* 轴上点和回零返回源节点，非有限角度、错误选择与非法边旋转不得发布 */
test('单点、轴上边与回零无变化，不可达的整圈与错误选择均拒绝', () => {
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
    if (!radians) expect(result.success && result.data).toBe(source)
    else expect(result.success).toBe(false)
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
test('大角度有明确余角也不能跨过退化位置', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'side-2' }
  const angle = 1.5e16
  const result = rotateBlockComponents(source, face, { axis: 'y', angle })
  expect(result).toMatchObject({ success: false, issue: { path: ['angle'] } })
})

/* 顶面转过直角时与相邻面发生折叠，不应依赖 cos(π/2) 的浮点残差撑开轮廓 */
test('旋转到折叠位置拒绝退化面', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  expect(rotateBlockComponents(source, face, { axis: 'x', angle: Math.PI / 2 }).success).toBe(false)
})

/* 薄板侧面旋转会先撞到背面，整圈后的相同终态不能从初始姿态直达 */
test('薄板正反旋转不能跳过自交区，单步与分步结果一致', () => {
  const source = createBlockNode({ parentId: 'level', size: [4, 2, 0.2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'side-2' }
  for (const sign of [1, -1]) {
    /* degrees 始终从按下姿态重算 */
    function turn(degrees: number) {
      return rotateBlockComponents(source, face, {
        axis: 'y',
        angle: (sign * degrees * Math.PI) / 180,
      })
    }
    expect(turn(5).success).toBe(true)
    expect(turn(355).success).toBe(false)
    expect(turn(15).success).toBe(false)
    expect(turn(5).success).toBe(true)
  }
})

/* 顶面已经倾斜时，从当前法线继续旋转，不为每次新拖动重新分配直角 */
test('斜顶再次旋转时保留相对竖直位置的剩余角度', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  for (const axis of ['x', 'z'] as const) {
    const tilted = rotateBlockComponents(source, face, { axis, angle: Math.PI / 3 })
    if (!tilted.success) throw new Error(tilted.issue.message)
    expect(rotateBlockComponents(tilted.data, face, { axis, angle: Math.PI / 6 }).success).toBe(
      false,
    )
    expect(rotateBlockComponents(tilted.data, face, { axis, angle: -Math.PI / 3 }).success).toBe(
      true,
    )
  }
})

/* 薄片高度不影响绕竖直轴转动，倾斜的侧壁允许下一次回到竖直 */
test('垂直轴上的固定间距不消耗旋转范围，合法侧面可恢复', () => {
  const thin = createBlockNode({ parentId: 'level', size: [2, 0.0001, 2] })
  const side = { nodeId: thin.id, mode: 'face' as const, selected: 'side-2' }
  expect(rotateBlockComponents(thin, side, { axis: 'y', angle }).success).toBe(true)
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const face = { ...side, nodeId: source.id }
  const tilted = rotateBlockComponents(source, face, { axis: 'x', angle })
  if (!tilted.success) throw new Error(tilted.issue.message)
  expect(rotateBlockComponents(tilted.data, face, { axis: 'x', angle: -angle }).success).toBe(true)
})

/* 方锥底面倾斜到 y=x，单独 X、Y 均破坏共面性，沿对角线仍能移动 */
test('保留沿斜面移动的平面柄', () => {
  const source = createBlockNode({ parentId: 'level' })
  source.topology = {
    vertices: [
      { id: 'a', position: [-1, -1, -1] },
      { id: 'b', position: [1, 1, -1] },
      { id: 'c', position: [1, 1, 1] },
      { id: 'd', position: [-1, -1, 1] },
      { id: 'e', position: [0, 3, 0] },
    ],
    edges: ['ab', 'bc', 'cd', 'da', 'ae', 'be', 'ce', 'de'].map(
      /* id 两个字符为端点 */ (id) => ({ id, vertexIds: [id[0]!, id[1]!] }),
    ),
    faces: ['abcd', 'bae', 'cbe', 'dce', 'ade'].map(
      /* id 依次列出面环 */ (id) => ({ id, vertexIds: [...id] }),
    ),
  }
  const edge = { nodeId: source.id, selected: 'ae', mode: 'edge' as const }
  expect(translateBlockComponents(source, edge, [0.05, 0.05, 0]).success).toBe(true)
  expect(resolveBlockSelection(source, edge)).toMatchObject({
    axes: { x: false, y: false },
    constraints: { planes: { xy: true } },
  })
})

/* 顶点在底面中心轴上的四面体可以连续完成整圈 */
test('整圈路径合法时返回源对象', () => {
  const node = createBlockNode({ parentId: 'level' })
  node.topology = {
    vertices: [
      { id: 'a', position: [-1, 0, -1] },
      { id: 'b', position: [1, 0, -1] },
      { id: 'c', position: [0, 0, 2] },
      { id: 'd', position: [0, 2, 0] },
    ],
    edges: ['ab', 'bc', 'ca', 'ad', 'bd', 'cd'].map(
      /* id 指定两端 */ (id) => ({ id, vertexIds: [id[0]!, id[1]!] }),
    ),
    faces: ['abc', 'bad', 'cbd', 'acd'].map(
      /* id 按面绕向给出顶点 */ (id) => ({ id, vertexIds: [...id] }),
    ),
  }
  for (const angle of [2 * Math.PI, -2 * Math.PI]) {
    const result = rotateBlockComponents(
      node,
      { nodeId: node.id, selected: 'abc', mode: 'face' },
      { axis: 'y', angle },
    )
    expect(result.success && result.data).toBe(node)
  }
})
