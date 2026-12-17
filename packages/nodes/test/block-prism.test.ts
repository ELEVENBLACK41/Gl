/** 验证单个竖直拉伸体的外环、共面分片和不支持的几何边界 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import {
  checkFloorPlacement,
  createSceneStore,
  getAxisAlignedBounds,
  getVolumeCorners,
  NodeRegistry,
} from '@gl/core'
import { expect, test } from 'vitest'
import { BoxNodeSchema } from '../src/block/box-schema.js'
import { blockDefinition } from '../src/block/definition.js'
import { extrudeBlockFace } from '../src/block/extrude-face.js'
import { buildBlockPlanGeometry } from '../src/block/plan.js'
import { BlockNodeSchema } from '../src/block/schema.js'
import { type BlockTopology, createBoxTopology } from '../src/block/topology.js'
import { validateBlockOrientation } from '../src/block/validate-block-orientation.js'
import { validateBlockPrism } from '../src/block/validate-block-prism.js'
import {
  buildingDefinition,
  createDefaultScene,
  levelDefinition,
  resolveBlockSelection,
  siteDefinition,
} from '../src/index.js'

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

/* 稳定 ID 决定选择，平行对边之间可错移，单独移动角点则会扭曲相邻面 */
test('组件锚点与可移动方向不依赖顶点表顺序', () => {
  const node = { id: 'box_a', topology: createBoxTopology([2, 2, 2]) }
  /* mode 和 selected 来自当前网格会话 */
  function resolve(mode: 'vertex' | 'edge' | 'face', selected: string | null) {
    return resolveBlockSelection(node, { nodeId: node.id, mode, selected })
  }
  for (let i = 0; i < 2; i++) {
    expect(resolve('vertex', 't2')).toMatchObject({
      anchor: [1, 2, 1],
      axes: { x: false, y: false, z: false },
    })
    expect(resolve('edge', 'vertical-2')).toMatchObject({
      anchor: [1, 1, 1],
      vertexIds: ['b2', 't2'],
      axes: { x: true, y: false, z: true },
    })
    expect(resolve('edge', 'top-2')?.axes).toEqual({ x: false, y: true, z: true })
    expect(resolve('face', 'side-1')).toMatchObject({
      anchor: [1, 1, 0],
      axes: { x: true, y: true, z: true },
    })
    expect(resolve('face', 'top')?.axes).toEqual({ x: true, y: true, z: true })
    node.topology.vertices.reverse()
  }
  expect(resolve('face', null)).toBeUndefined()
  expect(resolve('edge', 'side-1')).toBeUndefined()
  expect(resolve('vertex', 'deleted')).toBeUndefined()
  expect(
    resolveBlockSelection(node, { nodeId: 'other', mode: 'face', selected: 'top' }),
  ).toBeUndefined()
})

/* 极小高度不能在求平均时逐项下溢，极大坐标的共面三角形也必须保留原坐标 */
test('锚点保留端面和侧面上的极端常量坐标', () => {
  const topology = createBoxTopology([2, Number.MIN_VALUE, 2])
  const node = { id: 'box_a', topology }
  /* selected 是待求锚点的面 ID */
  function anchor(selected: string) {
    expect(validateBlockPrism(node.topology).success).toBe(true)
    return resolveBlockSelection(node, { nodeId: node.id, mode: 'face', selected })?.anchor
  }
  expect(anchor('top')?.[1]).toBe(Number.MIN_VALUE)
  node.topology = createBoxTopology([2, 2, 2])
  for (const vertex of node.topology.vertices) {
    if (vertex.position[0] > 0) vertex.position[0] = Number.MAX_VALUE
  }
  node.topology.faces[1]!.vertexIds = ['b1', 't1', 't2']
  node.topology.faces.push({ id: 'split', vertexIds: ['t2', 'b2', 'b1'] })
  node.topology.edges.push({ id: 'diagonal', vertexIds: ['b1', 't2'] })
  expect(anchor('side-1')?.[0]).toBe(Number.MAX_VALUE)
})

/* 三角面始终共面，抬高中心点形成的合法尖顶仍有共面底面分片 */
test('分片中心点的共面方向与实际实体许可分开判断', () => {
  const topology = prism(
    [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [1, 1],
    ],
    [
      [0, 1, 4],
      [1, 2, 4],
      [2, 3, 4],
      [3, 0, 4],
    ],
    [[0, 1, 2, 3]],
  )
  expect(validateBlockPrism(topology).success).toBe(true)
  expect(
    resolveBlockSelection(
      { id: 'box_a', topology },
      { nodeId: 'box_a', mode: 'vertex', selected: 't4' },
    )?.axes,
  ).toEqual({ x: true, y: true, z: true })
  const node = blockWith(topology)
  const center = node.topology.vertices.find(/* 只抬高顶面中心 */ (v) => v.id === 't4')!
  center.position[1] += 0.5
  expect(validateBlockPrism(node.topology).success).toBe(false)
  expect(BlockNodeSchema.safeParse(node).success).toBe(true)
  center.position[1] = -1
  expect(BlockNodeSchema.safeParse(node).success).toBe(false)
})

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

/* 从 2 × 2 底面向 +X、+Z 各挤出 1 m，split 决定端面是否保留三块共面分片 */
function createLPrism(split: boolean) {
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
  return prism(points, split ? pieces : outer, outer)
}

/* 顶底整面和连续挤出的共面分片应通过同一校验 */
test('L 形允许完整凹面与连续挤出的共面分片', () => {
  for (const split of [false, true]) {
    const topology = createLPrism(split)
    topology.faces.reverse()
    expect(validateBlockPrism(topology).success).toBe(true)
  }
})

const box = BoxNodeSchema.parse({
  id: 'box_test',
  type: 'primitive:box',
  parentId: 'upper',
  position: [3, 7, 5],
  size: [4, 1, 2],
})

/* topology 是已验收的几何样例，保留 box 的楼层和放置变换 */
function blockWith(topology: BlockTopology) {
  const { size, ...fields } = box
  return BlockNodeSchema.parse({ ...fields, blockVersion: 1, topology })
}

/* 对照旧旋转长方体路径，覆盖默认、直角和正负斜放 */
test('正式 Block 的二维轮廓保留原起角、旋转方向和角点坐标', () => {
  for (const rotation of [0, Math.PI / 2, Math.PI / 7, -Math.PI / 3]) {
    const expected = [{ outer: getVolumeCorners(getAxisAlignedBounds({ ...box, rotation })) }]
    const block = { ...blockWith(createBoxTopology(box.size)), rotation }
    expect(blockDefinition.floorplan(block)).toEqual(expected)
    expect(blockDefinition.getFloorPlacementVolume(block)).toEqual({
      levelId: box.parentId,
      position: box.position,
      size: box.size,
      rotation,
    })
  }
})

/* 面与顶点重排不改变起角，内部接缝和同向共线分片端点不形成额外角点 */
test('L 形二维外环只保留六个转角，旋转后凹口位置不变形', () => {
  const expected = [
    [3, 5],
    [3, 2],
    [6, 2],
    [6, 3],
    [5, 3],
    [5, 5],
  ]
  for (const split of [false, true]) {
    const topology = createLPrism(split)
    topology.faces.reverse()
    topology.vertices.reverse()
    const node = { ...blockWith(topology), rotation: Math.PI / 2 }
    const original = structuredClone(node)
    const plan = buildBlockPlanGeometry(node)
    expect(blockDefinition.getFloorPlacementVolume(node)).toEqual({
      levelId: 'upper',
      footprint: plan[0],
      minY: 6,
      maxY: 9,
    })
    expect(plan).toHaveLength(1)
    expect(plan[0]!.outer).toHaveLength(6)
    for (const [i, [x, z]] of plan[0]!.outer.entries()) {
      expect(x).toBeCloseTo(expected[i]![0]!)
      expect(z).toBeCloseTo(expected[i]![1]!)
    }
    expect(node).toEqual(original)
  }
})

/* 单侧移动只改变局部顶点，投影时不能以新包围盒中心重新居中 */
test('局部原点偏离几何中心时仍固定另一侧，修改高度不改变投影', () => {
  const topology = createBoxTopology(box.size)
  for (const { position } of topology.vertices) {
    if (position[0] > 0) position[0] += 2
  }
  const node = blockWith(topology)
  const before = buildBlockPlanGeometry(node)
  expect(before).toEqual([
    {
      outer: [
        [1, 4],
        [7, 4],
        [7, 6],
        [1, 6],
      ],
    },
  ])
  for (const { position } of node.topology.vertices) position[1] += 5
  expect(buildBlockPlanGeometry(node)).toEqual(before)
  node.rotation = Math.PI / 2
  expect(blockDefinition.getFloorPlacementVolume(node)).toEqual({
    levelId: 'upper',
    position: [3, 12, 4],
    size: [6, 1, 2],
    rotation: node.rotation,
  })
})

/* 任意四边形不能按外包矩形参与碰撞，斜边仍需保留原始顶点 */
test('非矩形四边形使用实际占地', () => {
  const ring = [[0, 1, 2, 3]]
  const node = blockWith(
    prism(
      [
        [0, 0],
        [2, 0],
        [1, 1],
        [0, 1],
      ],
      ring,
      ring,
    ),
  )
  expect(blockDefinition.getFloorPlacementVolume(node)).toEqual({
    levelId: 'upper',
    minY: 6,
    maxY: 9,
    footprint: {
      outer: [
        [3, 5],
        [5, 5],
        [4, 6],
        [3, 6],
      ],
    },
  })
})

/* 用默认场景的两层与正式定义验证拓扑节点 */
function createPlacementScene() {
  const registry = new NodeRegistry()
  for (const definition of [siteDefinition, buildingDefinition, levelDefinition]) {
    registry.register(definition)
  }
  registry.register(blockDefinition)
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const levels = Object.values(scene.data.nodes).filter(
    /* node 为默认场景中的正式节点 */ (node) => node.type === levelDefinition.type,
  )
  return { registry, document: scene.data, parentId: levels[0]!.id, upperId: levels[1]!.id }
}

/* 先沿 +X 外挤，再选择新增的 +Z 侧壁，检验实际生成的凹口 */
test('外挤保留端面身份，连续外挤按 L 形占用楼层', () => {
  const { registry, document, parentId } = createPlacementScene()
  const source = { ...blockWith(createBoxTopology([2, 2, 2])), parentId }
  const original = structuredClone(source)
  const first = extrudeBlockFace(source, 'side-1', 1)
  if (!first.success) throw new Error(first.issue.message)
  const { vertices, edges, faces } = first.data.topology
  expect(vertices).toHaveLength(12)
  expect(edges).toHaveLength(20)
  expect(faces).toHaveLength(10)
  expect(edges).toEqual(expect.arrayContaining(source.topology.edges))
  expect(faces.map(/* face 为挤出后的逻辑面 */ (face) => face.id)).toContain('side-1')
  const positions = new Map<string, [number, number, number]>()
  for (const vertex of vertices) positions.set(vertex.id, vertex.position)
  let sideId = ''
  for (const face of faces) {
    const points = face.vertexIds.map(/* id 定位面环坐标 */ (id) => positions.get(id)!)
    expect(points.every(/* x 为原端面坐标 */ ([x]) => x === 1)).toBe(false)
    if (face.id === 'side-1') expect(points.every(/* x 为新端面坐标 */ ([x]) => x === 2)).toBe(true)
    if (points.every(/* 选取新增分片 */ ([x, , z]) => x >= 1 && z === 1)) sideId = face.id
  }
  expect(
    resolveBlockSelection(first.data, { nodeId: source.id, mode: 'face', selected: sideId }),
  ).toBeTruthy()
  const second = extrudeBlockFace(first.data, sideId, 1)
  if (!second.success) throw new Error(second.issue.message)
  expect(buildBlockPlanGeometry(second.data)[0]!.outer).toHaveLength(6)
  const store = createSceneStore(document, registry)
  expect(store.addNode(second.data).success).toBe(true)
  const small = { ...blockWith(createBoxTopology([0.5, 1, 0.5])), id: 'small', parentId }
  /* x 是小构件在楼层中的中心横坐标，凹口右边界位于 x = 4 */
  function placement(x: number) {
    const candidate: typeof small = { ...small, position: [x, 7, 6.5] }
    return checkFloorPlacement(candidate, store.getState(), registry).status
  }
  expect(placement(3.75)).toBe('clear')
  expect(placement(3.76)).toBe('conflict')
  expect(source).toEqual(original)
})

/* 原始面积小于浮点数表示范围时，顶面仍有确定的外法线 */
test('极小顶面也能沿正 Y 外挤', () => {
  const source = blockWith(createBoxTopology([1e-200, 1, 1e-200]))
  const result = extrudeBlockFace(source, 'top', 1)
  if (!result.success) throw new Error(result.issue.message)
  expect(
    result.data.topology.vertices
      .slice(-4)
      .map(/* vertex 为新端点 */ (vertex) => vertex.position[1]),
  ).toEqual([2, 2, 2, 2])
})

/* 未选中有效面或距离不合法时，不产生候选 */
test('单面外挤拒绝缺失面、内挤和无效距离', () => {
  const source = blockWith(createBoxTopology([2, 2, 2]))
  expect(extrudeBlockFace(source, 'missing', 1).success).toBe(false)
  for (const distance of [-1, 0, Infinity, NaN]) {
    expect(extrudeBlockFace(source, 'top', distance).success).toBe(false)
  }
})

/* 相邻两个可表示的局部 X 没有可表示的中点，不能让派生中心移动实际边界 */
test('远离局部原点的窄矩形平移后保留四角，实际穿入时仍拦截', () => {
  const { registry, document, parentId } = createPlacementScene()
  const base = 2 ** 40
  const width = 2 ** -12
  const topology = createBoxTopology([2, 1, 2])
  for (const { position } of topology.vertices) {
    position[0] = position[0] < 0 ? base : base + width
  }
  expect(validateBlockPrism(topology).success).toBe(true)
  const node = { ...blockWith(topology), parentId }
  node.position = [-base, 0, 0]
  const store = createSceneStore(document, registry)
  expect(store.addNode(node).success).toBe(true)
  const small = { ...blockWith(createBoxTopology([0.0001, 1, 1])), id: 'small', parentId }
  small.position = [0.0002, 0, 0]
  expect(checkFloorPlacement(small, store.getState(), registry).status).toBe('conflict')
  expect(buildBlockPlanGeometry(node)[0]!.outer).toEqual([
    [0, -1],
    [width, -1],
    [width, 1],
    [0, 1],
  ])
})

/* 有限端点的跨度仍可能溢出，不能把派生的无穷大当成坐标或尺寸 */
test('宽度超出浮点范围时保留有限端点和高度区间', () => {
  const topology = createBoxTopology([2, 1, 2])
  for (const { position } of topology.vertices) position[0] *= 1e308
  expect(validateBlockPrism(topology).success).toBe(true)
  const node = blockWith(topology)
  const footprint = {
    outer: [
      [-1e308, 4],
      [1e308, 4],
      [1e308, 6],
      [-1e308, 6],
    ],
  }
  expect(buildBlockPlanGeometry(node)).toEqual([footprint])
  expect(blockDefinition.getFloorPlacementVolume(node)).toEqual({
    levelId: 'upper',
    footprint,
    minY: 7,
    maxY: 8,
  })
  const { registry, document, parentId } = createPlacementScene()
  const store = createSceneStore(document, registry)
  expect(store.addNode({ ...node, parentId }).success).toBe(true)
  const small = { ...blockWith(createBoxTopology([0.5, 1, 0.5])), id: 'small', parentId }
  expect(checkFloorPlacement(small, store.getState(), registry)).toMatchObject({
    status: 'conflict',
    nodeId: node.id,
    approximate: false,
  })
})

/* 使用真实楼层和文档 Store，测试新版拓扑作为摆放候选及已发布邻居时的双向判定 */
test('旋转 L 形凹口可放入小 Box，贴合允许、穿入拦截，异层和高度分离不冲突', () => {
  const { registry, document, parentId, upperId } = createPlacementScene()
  for (const rotation of [0, Math.PI / 2, Math.PI / 5]) {
    const block = { ...blockWith(createLPrism(true)), parentId, rotation }
    const small = {
      ...blockWith(createBoxTopology([0.5, 1, 0.5])),
      id: 'small',
      parentId,
      rotation,
    }
    /* z 为相对 L 形原点的局部坐标，y 是楼层局部高度 */
    function candidate(z: number, y = 7) {
      const x = 1
      const position: [number, number, number] = [
        3 + x * Math.cos(rotation) + z * Math.sin(rotation),
        y,
        5 - x * Math.sin(rotation) + z * Math.cos(rotation),
      ]
      return { ...small, position }
    }
    const store = createSceneStore(document, registry)
    expect(store.addNode(block).success).toBe(true)
    const reopened = createSceneStore(JSON.parse(JSON.stringify(store.getState())), registry)
    const snapshot = reopened.getState()
    expect(snapshot.nodes[block.id]).toEqual(block)
    expect(checkFloorPlacement(candidate(2.5), snapshot, registry).status).toBe('clear')
    expect(checkFloorPlacement(candidate(2.25), snapshot, registry).status).toBe('clear')
    expect(checkFloorPlacement(candidate(2.24), snapshot, registry)).toMatchObject({
      status: 'conflict',
      nodeId: block.id,
      approximate: false,
    })
    expect(checkFloorPlacement(candidate(1, 9), snapshot, registry).status).toBe('clear')
    expect(checkFloorPlacement(candidate(1, 8.99), snapshot, registry).status).toBe('conflict')
    if (rotation === 0) {
      /* 凹口内侧的 z=7 边可吸附，轮廓外包矩形没有这条参考边 */
      const snapped = checkFloorPlacement(candidate(2.29), snapshot, registry, {
        alignmentMode: 'snap',
      })
      expect(snapped.status).toBe('clear')
      if (snapped.status === 'clear') expect(snapped.alignment?.offset[1]).toBeCloseTo(-0.04)
    }
    const upper = { ...candidate(1), parentId: upperId }
    expect(checkFloorPlacement(upper, snapshot, registry).status).toBe('clear')
    expect(checkFloorPlacement(block, snapshot, registry, { movingNodeId: block.id }).status).toBe(
      'clear',
    )

    const reverse = createSceneStore(document, registry)
    expect(reverse.addNode(candidate(2.5)).success).toBe(true)
    expect(checkFloorPlacement(block, reverse.getState(), registry).status).toBe('clear')
    expect(reverse.updateNode(small.id, { position: candidate(2.24).position })).toBe(true)
    expect(checkFloorPlacement(block, reverse.getState(), registry)).toMatchObject({
      status: 'conflict',
      nodeId: small.id,
      approximate: false,
    })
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
