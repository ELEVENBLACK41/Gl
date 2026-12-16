/** 以正式 Block 验证点边面平移、组件诊断与三维和楼层几何一致性 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { Mesh, Raycaster, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { buildBlockGeometry, getBlockFaceId } from '../src/block/geometry.js'
import {
  type BlockNode,
  BlockNodeSchema,
  blockDefinition,
  createBlockNode,
  resolveBlockSelection,
  translateBlockComponents,
} from '../src/index.js'

/* 在真实长方体顶面插入共用中心点，四个三角面沿原顶面绕向闭合 */
function splitTop() {
  const block = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const { vertices, edges, faces } = block.topology
  const ring = faces.pop()!.vertexIds
  vertices.push({ id: 'center', position: [0, 2, 0] })
  for (const [i, id] of ring.entries()) {
    edges.push({ id: `radial-${i}`, vertexIds: [id, 'center'] })
    faces.push({ id: `panel-${i}`, vertexIds: [id, ring[(i + 1) % ring.length]!, 'center'] })
  }
  return BlockNodeSchema.parse(block)
}

/* source 是不变的初始节点，mode 和 selected 标识源组件，delta 为累计位移 */
function move(
  source: BlockNode,
  mode: 'vertex' | 'edge' | 'face',
  selected: string,
  delta: readonly [number, number, number],
) {
  const result = translateBlockComponents(source, { nodeId: source.id, mode, selected }, delta)
  if (!result.success) throw new Error(result.issue.message)
  return result.data
}

/* node 的每个三角形都必须能由正面射线识别原始面 ID */
function verifyGeometry(node: BlockNode) {
  const shape = buildBlockGeometry(node.topology)
  if (!shape) throw new Error('候选无法三角化')
  const { geometry, origin, getVertexPosition } = shape
  const mesh = new Mesh(geometry)
  mesh.getVertexPosition = getVertexPosition
  mesh.position.copy(origin)
  mesh.updateMatrixWorld()
  const seen = new Set<string>()
  const normals = geometry.getAttribute('normal')
  for (let i = 0; i < normals.count; i += 3) {
    const center = origin.clone()
    for (let j = i; j < i + 3; j++)
      center.addScaledVector(getVertexPosition(j, new Vector3()), 1 / 3)
    const normal = new Vector3().fromBufferAttribute(normals, i)
    const hit = new Raycaster(
      center.addScaledVector(normal, 0.01),
      normal.negate(),
    ).intersectObject(mesh)[0]
    const face = getBlockFaceId(geometry, hit?.faceIndex)
    expect(face).toBe(getBlockFaceId(geometry, i / 3))
    seen.add(face!)
  }
  expect(seen).toEqual(new Set(node.topology.faces.map(/* face 是正式面环 */ (face) => face.id)))
  geometry.dispose()
  return origin.toArray()
}

/* 共用四个角点的相邻面必须保持原 ID 和环序，节点与拓扑扩展也要保留 */
test('正侧面按累计位移改宽，重排顶点不改结果，回零复用源节点', () => {
  const source = { ...createBlockNode({ parentId: 'level', size: [2, 2, 2] }), label: '保留' }
  source.topology.vertices.reverse()
  Object.assign(source.topology, { custom: 12 })
  Object.assign(source.topology.vertices[1]!, { label: '角点' })
  const original = structuredClone(source)
  const direct = move(source, 'face', 'side-1', [1, 0, 0])
  for (const x of [0.1, 0.2, -0.25, 0.9, 1]) {
    const node = move(source, 'face', 'side-1', [x, 0, 0])
    if (x === 1) expect(node).toEqual(direct)
  }
  expect(source).toEqual(original)
  expect(move(source, 'face', 'side-1', [0, 0, 0])).toBe(source)
  expect(direct).toMatchObject({
    label: '保留',
    position: [0, 0, 0],
    rotation: 0,
    topology: { custom: 12 },
  })
  expect(direct.topology.vertices[1]).toMatchObject({ label: '角点' })
  expect(direct.topology.faces).toEqual(original.topology.faces)
  expect(direct.topology.edges).toEqual(original.topology.edges)
  for (const [i, v] of direct.topology.vertices.entries()) {
    const before = source.topology.vertices[i]!
    const [x, y, z] = before.position
    expect(v.id).toBe(before.id)
    expect(v.position).toEqual([x === 1 ? 2 : -1, y, z])
    if (x === -1) expect(v).toBe(before)
  }
  expect(verifyGeometry(direct)).toEqual([0.5, 1, 0])
  expect(blockDefinition.getFloorPlacementVolume(direct)).toMatchObject({
    size: [3, 2, 2],
    position: [0.5, 0, 0],
  })
  expect(blockDefinition.floorplan(direct)[0]!.outer).toEqual([
    [-1, -1],
    [2, -1],
    [2, 1],
    [-1, 1],
  ])
})

/* 高度只改局部顶面，楼层变换只在占用和渲染时应用 */
test('旋转构件顶面改高不平移原点，局部 X 改宽沿楼层负 Z 偏移', () => {
  const source = createBlockNode({
    parentId: 'level',
    size: [2, 2, 2],
    position: [3, 0.5, 5],
    rotation: Math.PI / 2,
  })
  const top = move(source, 'face', 'top', [0, 0.5, 0])
  expect(verifyGeometry(top)).toEqual([0, 1.25, 0])
  expect(blockDefinition.floorplan(top)).toEqual(blockDefinition.floorplan(source))
  expect(blockDefinition.getFloorPlacementVolume(top)).toMatchObject({
    position: [3, 0.5, 5],
    size: [2, 2.5, 2],
  })
  const side = move(source, 'face', 'side-1', [1, 0, 0])
  expect(side.position).toEqual([3, 0.5, 5])
  expect(side.rotation).toBe(Math.PI / 2)
  expect(blockDefinition.getFloorPlacementVolume(side)).toMatchObject({ position: [3, 0.5, 4.5] })
})

/* 竖边同步移动上下两个端点，真实梯形外轮廓用于平面与占用 */
test('竖边斜移只更新两个端点', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const node = move(source, 'edge', 'vertical-2', [0.25, 0, 0.25])
  const changed = node.topology.vertices.filter(
    /* i 对应不变的源表位置 */ (v, i) => v !== source.topology.vertices[i],
  )
  expect(changed).toEqual([
    { id: 'b2', position: [1.25, 0, 1.25] },
    { id: 't2', position: [1.25, 2, 1.25] },
  ])
  const footprint = {
    outer: [
      [-1, -1],
      [1, -1],
      [1.25, 1.25],
      [-1, 1],
    ],
  }
  expect(blockDefinition.floorplan(node)).toEqual([footprint])
  expect(blockDefinition.getFloorPlacementVolume(node)).toMatchObject({
    footprint,
    minY: 0,
    maxY: 2,
  })
  verifyGeometry(node)
})

/* 共用顶点移动一次，所有分片仍可拾取，外轮廓不变 */
test('分片顶面允许单点平移，越过外环则拒绝', () => {
  const source = splitTop()
  const node = move(source, 'vertex', 'center', [0.25, 0, 0.25])
  expect(node.topology.vertices.slice(0, -1)).toEqual(source.topology.vertices.slice(0, -1))
  expect(node.topology.vertices.at(-1)).toEqual({ id: 'center', position: [0.25, 2, 0.25] })
  expect(blockDefinition.floorplan(node)).toEqual(blockDefinition.floorplan(source))
  expect(blockDefinition.getFloorPlacementVolume(node)).toEqual(
    blockDefinition.getFloorPlacementVolume(source),
  )
  verifyGeometry(node)
  expect(
    translateBlockComponents(
      source,
      { nodeId: source.id, mode: 'vertex', selected: 'center' },
      [1.1, 0, 0],
    ).success,
  ).toBe(false)
})

/* 三种局部约束共用同一按下源，变形后原顶面仍能反向移动 */
test('顶面 X、Z、XZ 错移半米，不改变底面、原点、朝向或组件 ID', () => {
  const source = createBlockNode({
    parentId: 'level',
    size: [2, 2, 2],
    position: [3, 0.5, 5],
    rotation: Math.PI / 2,
  })
  for (const [dx, dz] of [
    [0.5, 0],
    [0, -0.5],
    [0.5, -0.5],
  ] as const) {
    const node = move(source, 'face', 'top', [dx, 0, dz])
    expect(node.position).toEqual([3, 0.5, 5])
    expect(node.rotation).toBe(Math.PI / 2)
    expect(node.topology.faces).toEqual(source.topology.faces)
    expect(node.topology.edges).toEqual(source.topology.edges)
    for (const [i, vertex] of source.topology.vertices.entries()) {
      const [x, y, z] = vertex.position
      if (!y) expect(node.topology.vertices[i]).toBe(vertex)
      else
        expect(node.topology.vertices[i]).toEqual({ id: vertex.id, position: [x + dx, y, z + dz] })
    }
    expect(
      resolveBlockSelection(node, { nodeId: node.id, mode: 'face', selected: 'top' }),
    ).toMatchObject({
      anchor: [dx, 2, dz],
      axes: { x: true, y: true, z: true },
    })
    expect(verifyGeometry(node)).toEqual([dx / 2, 1, dz / 2])
    expect(move(node, 'face', 'top', [-dx, 0, -dz])).toEqual(source)
  }
})

/* 顶面自由错移后，两条斜棱由不同起点相减，末位舍入不应改变侧面的平移方向 */
test('非整数错移后，平行斜棱仍允许侧面沿三个局部轴移动', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  for (const shift of [
    [0.1, 0, 0.3],
    [1e-6, 0, 1e-6],
  ] as const) {
    const node = move(source, 'face', 'top', shift)
    const selection = { nodeId: node.id, mode: 'face' as const, selected: 'side-1' }
    for (const delta of [
      [0.5, 0, 0],
      [0, 0.5, 0],
      [0, 0, 0.5],
    ] as const) {
      expect(translateBlockComponents(node, selection, delta).success).toBe(true)
    }
    expect(resolveBlockSelection(node, selection)?.axes).toEqual({ x: true, y: true, z: true })
  }
})

/* 顶面只沿 X 缩小一微米，侧面上下边仍平行，但相邻面的两条斜棱已经不平行 */
test('真实的微小收分仍限制侧面的面外移动', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  for (const { position } of source.topology.vertices) {
    if (position[1]) position[0] *= 1 - 1e-6
  }
  const node = BlockNodeSchema.parse(source)
  const selection = { nodeId: node.id, mode: 'face' as const, selected: 'side-1' }
  expect(resolveBlockSelection(node, selection)?.axes).toEqual({ x: true, y: true, z: false })
  expect(translateBlockComponents(node, selection, [0, 0, 0.5]).success).toBe(false)
})

/* 斜柱顶面超出底部，俯视投影与三维正面射线都要覆盖悬挑 */
test('顶面错移后保留六个面 ID 和完整投影', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const shifted = move(source, 'face', 'top', [0.25, 0, 0.5])
  expect(verifyGeometry(shifted)).toEqual([0.125, 1, 0.25])
  expect(shifted.topology.faces).toEqual(source.topology.faces)
  expect(blockDefinition.floorplan(shifted)[0]!.outer).toEqual([
    [-1, -1],
    [1, -1],
    [1.25, -0.5],
    [1.25, 1.5],
    [-0.75, 1.5],
    [-1, 1],
  ])
  const frustum = structuredClone(source)
  for (const { position } of frustum.topology.vertices) {
    if (!position[1]) continue
    position[0] *= 0.5
    position[2] *= 0.5
  }
  expect(verifyGeometry(frustum)).toEqual([0, 1, 0])
  expect(blockDefinition.floorplan(frustum)).toEqual(blockDefinition.floorplan(source))
})

/* 错误指向正式节点内的具体组件或整个面集，不能保留无效候选 */
test('拒绝非共面、重合、零宽和反向体积，失败不污染下次平移', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const original = structuredClone(source)
  for (const [mode, selected, dx, kind, reason] of [
    ['vertex', 't2', 0.25, 'faces', '不共面'],
    ['edge', 'vertical-2', -2, 'edges', '重合'],
    ['face', 'side-1', -2, 'edges', '重合'],
    ['face', 'side-1', -2.1, 'faces', '整体朝内'],
  ] as const) {
    const result = translateBlockComponents(source, { nodeId: source.id, mode, selected }, [
      dx,
      0,
      0,
    ])
    if (result.success) throw new Error('无效候选通过校验')
    expect(result.issue.path.slice(0, 2)).toEqual(['topology', kind])
    expect(result.issue.message).toContain(reason)
    if (mode === 'vertex') expect(result.issue.path).toEqual(['topology', 'faces', 1, 'vertexIds'])
    expect(source).toEqual(original)
  }
  expect(move(source, 'face', 'side-1', [1, 0, 0]).topology).toBeDefined()
})

/* 直接调用命令时允许很大的有限位移，但候选仍须能写入居中后的三维缓冲 */
test('拒绝居中后仍溢出的实体，允许半宽可表示的大尺寸', () => {
  const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const selection = { nodeId: source.id, mode: 'face' as const, selected: 'side-1' }
  expect(translateBlockComponents(source, selection, [1e39, 0, 0])).toMatchObject({
    success: false,
    issue: { path: ['topology', 'vertices'], message: expect.stringContaining('显示范围') },
  })
  const wide = move(source, 'face', 'side-1', [4e38, 0, 0])
  const model = buildBlockGeometry(wide.topology)
  expect(model).not.toBeNull()
  model?.geometry.dispose()
})

/* 输入不属于当前选择或数值无效时，直接返回输入路径 */
test('拒绝空选、过期目标、跨种类 ID 和非有限位移', () => {
  const source = createBlockNode({ parentId: 'level' })
  const selection = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  for (const invalid of [
    { ...selection, selected: null },
    { ...selection, nodeId: 'other' },
    { ...selection, selected: 't2' },
  ]) {
    expect(translateBlockComponents(source, invalid, [1, 0, 0])).toMatchObject({
      success: false,
      issue: { path: ['selection', 'selected'] },
    })
  }
  expect(translateBlockComponents(source, selection, [0, Infinity, 0])).toMatchObject({
    success: false,
    issue: { path: ['delta', 1] },
  })
})
