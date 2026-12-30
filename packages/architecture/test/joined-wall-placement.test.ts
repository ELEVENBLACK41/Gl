/** 验证正式墙网接角、文档校验与 Box 摆放轮廓一致 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import {
  checkFloorPlacement,
  createSceneStore,
  getFloorContext,
  intersectArcBand,
  NodeRegistry,
  validateSceneDocument,
} from '@gl/core'
import {
  blockDefinition,
  buildingDefinition,
  type CreateBlockNodeInput,
  createBlockNode,
  createDefaultScene,
  levelDefinition,
  siteDefinition,
} from '@gl/nodes'
import { expect, test } from 'vitest'
import {
  buildRectangleWallSegments,
  createWallCurveValidator,
  createWallNode,
  createWallPolygonChanges,
  createWallPolygonValidator,
  getWallIndependence,
  planWallMerge,
  prepareWallSplit,
  wallDefinition,
} from '../src/index.js'
import { getWallCurveFrame, getWallCurveGeometry } from '../src/wall/wall-curve.js'
import { planWallCurveSplit } from '../src/wall/wall-junctions.js'

/* ends 提供各墙终点和可选墙厚，用正式快照同时生成显示轮廓和查询输入 */
function createCorner(...ends: [x: number, z: number, thickness?: number][]) {
  const registry = new NodeRegistry()
  for (const definition of [
    siteDefinition,
    buildingDefinition,
    levelDefinition,
    wallDefinition,
    blockDefinition,
  ]) {
    registry.register(definition)
  }
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const levels = Object.values(scene.data.nodes).filter(
    /* node 为默认文档节点，保留两层以复验异层隔离 */
    (node) => node.type === levelDefinition.type,
  )
  const parentId = levels[0]!.id
  const store = createSceneStore(scene.data, registry)
  const walls = ends.map(
    /* [x, z] 与共同起点确定方向，thickness 省略时使用默认墙厚 */
    ([x, z, thickness]) =>
      createWallNode({ parentId, start: [0, 0], end: [x, z], height: 3, thickness }),
  )
  expect(store.addNodes(walls).success).toBe(true)
  const snapshot = store.getState()
  const box = createBlockNode({ parentId, position: [-0.5, 0, -0.5] })

  /* fields 覆盖默认 Box 参数，mode 指定本次查询是否应用对齐偏移 */
  function check(fields: Partial<CreateBlockNodeInput> = {}, mode?: 'snap' | 'reference') {
    return checkFloorPlacement(
      createBlockNode({ parentId, position: box.position, ...fields }),
      snapshot,
      registry,
      { alignmentMode: mode },
    )
  }
  /* extra 提供绘制前已摆放的构件，三种画法共用当前楼层 */
  function drawing(...extra: (typeof box)[]) {
    return createWallPolygonValidator([...walls, ...extra], parentId, { registry, height: 3 })
  }
  return { check, drawing, box, snapshot, registry, upperLevel: levels[1]!.id }
}

/* shape 只有矩形可借用一条完整旧边，所有画法都要检查其余墙段占用 */
test.each(['line', 'rectangle', 'polygon'] as const)(
  '%s 遵守共墙规则并拒绝穿过 Box，允许合法接角',
  (shape) => {
    const { drawing, box, upperLevel } = createCorner([2, 0])
    const end = shape === 'rectangle' ? ([0, 2] as const) : ([0, 0] as const)
    const shared = drawing()([[2, 0]], end, shape)
    if (shape === 'rectangle') expect(shared.kind).toBe('close')
    else expect(shared).toMatchObject({ kind: 'invalid', reason: '墙段与已有墙重叠' })
    const point = shape === 'rectangle' ? ([-2, 2] as const) : ([0, 2] as const)
    const obstacle = { ...box, position: [0, 0, 1] as [number, number, number] }
    const validate = drawing(obstacle)
    const crossing =
      shape === 'polygon' ? validate([point], [0, 0]) : validate([[0, 0]], point, shape)
    expect(crossing.kind).toBe('invalid')
    expect(drawing({ ...obstacle, parentId: upperLevel })([[0, 0]], point, shape).kind).not.toBe(
      'invalid',
    )
    expect(drawing({ ...obstacle, position: [0, 3, 1] })([[0, 0]], point, shape).kind).not.toBe(
      'invalid',
    )
  },
)

/* 单墙平端没有接触，补上共同接角后才会穿入 Box */
test('先放 Box 再补墙角与先画墙再放 Box 一致', () => {
  const { drawing, box } = createCorner([2, 0])
  expect(drawing(box)([[0, 0]], [0, 2], 'line').kind).toBe('invalid')
  /* 这个小盒子仅被原墙延伸出的半个外角覆盖 */
  const tiny = createBlockNode({
    parentId: box.parentId,
    position: [-0.04, 0, -0.08],
    size: [0.02, 1, 0.02],
  })
  expect(drawing(tiny)([[0, 0]], [0, 2], 'line').kind).toBe('invalid')
  expect(
    createCorner([2, 0], [0, 2]).check({ position: tiny.position, size: [0.02, 1, 0.02] }).status,
  ).toBe('conflict')
  expect(drawing({ ...box, position: [-0.6, 0, -0.5] })([[0, 0]], [0, 2], 'line').kind).not.toBe(
    'invalid',
  )
})

/* 文档保留原有穿透，只有本次新增的相交关系需要拦截 */
test('已有重叠不阻止无关绘制，矩形任一边和多边形已取边都要复核', () => {
  const { drawing, box } = createCorner([2, 0])
  const validate = drawing({ ...box, position: [1, 0, 0] }, { ...box, position: [5, 0, 2] })
  expect(validate([[-2, 0]], [-2, 2], 'line').kind).not.toBe('invalid')
  expect(validate([[3, 0]], [5, 3], 'rectangle').kind).toBe('invalid')
  expect(
    validate(
      [
        [5, 0],
        [5, 3],
        [3, 3],
      ],
      [5, 0],
    ).kind,
  ).toBe('invalid')
})

/* 原墙已有少量穿透时，接角不能继续扩大同一处碰撞 */
test('有历史穿透的原墙改变占地后重新检查', () => {
  const { drawing, box } = createCorner([2, 0])
  const validate = drawing(
    createBlockNode({ parentId: box.parentId, position: [-0.02, 0, -0.08], size: [0.08, 1, 0.02] }),
  )
  expect(validate([[0, 0]], [0, 2], 'line').kind).toBe('invalid')
})

/* 临时平端压住 Box，闭合后的斜接会收回这部分墙体 */
test('Polygon 开放边允许继续取点，闭合时以最终轮廓判定', () => {
  const { drawing, box } = createCorner()
  const validate = drawing(
    createBlockNode({ parentId: box.parentId, position: [0.06, 0, 0.1], size: [0.01, 1, 0.01] }),
    createBlockNode({ parentId: box.parentId, position: [-0.43, 0, 0.19], size: [0.01, 1, 0.01] }),
  )
  expect(validate([[0, 0]], [1, 0]).kind).toBe('append')
  expect(
    validate(
      [
        [0, 0],
        [1, 0],
      ],
      [-2, 0.5],
    ).kind,
  ).toBe('append')
  expect(
    validate(
      [
        [0, 0],
        [1, 0],
        [-2, 0.5],
      ],
      [0, 0],
    ).kind,
  ).toBe('close')
})

/* 直角墙向外延伸 0.1 m，原平端长方体会漏掉这块区域 */
test('直角外角拦截穿透，贴面、容差内接触、异层和高度分离放行', () => {
  const { check, upperLevel } = createCorner([2, 0], [0, 2])
  expect(check().status).toBe('conflict')
  expect(check({}, 'reference')).toMatchObject({ status: 'conflict', approximate: false })
  expect(check({ position: [-0.6, 0, -0.5] }).status).toBe('clear')
  expect(check({ position: [-0.5999995, 0, -0.5] }).status).toBe('clear')
  expect(check({ position: [-0.599998, 0, -0.5] }).status).toBe('conflict')
  expect(check({ parentId: upperLevel }).status).toBe('clear')
  expect(check({ position: [-0.5, 3, -0.5] }).status).toBe('clear')
})

/* 吸附前 Box 已穿入外角，吸附到两条外边线后只接触角点 */
test('按吸附后的最终位置判定接角碰撞', () => {
  const { check } = createCorner([2, 0], [0, 2])
  expect(check({ position: [-0.55, 0, -0.55] }, 'reference').status).toBe('conflict')
  expect(check({ position: [-0.55, 0, -0.55] }, 'snap')).toMatchObject({
    status: 'clear',
    volume: { position: [-0.6, 0, -0.6] },
  })
})

/* 两侧斜墙接角向负 Z 延伸，包围盒内部同时包含空白和实墙 */
test('斜墙外尖角拦截穿透，包围盒内的空白可放置旋转 Box', () => {
  const { check } = createCorner([2, 2], [-2, 2])
  expect(check({ position: [0, 0, -0.61] }).status).toBe('conflict')
  const position: [number, number, number] = [1.25, 0, 0.75]
  const size: [number, number, number] = [1, 1, 0.1]
  expect(check({ position, size, rotation: -Math.PI / 4 }).status).toBe('clear')
  expect(check({ position, size, rotation: Math.PI / 4 }).status).toBe('conflict')
  expect(check({ position: [1, 0, 1], size: [0.05, 1, 0.05] }).status).toBe('conflict')
})

/* 墙身斜向厚度小于接触容差，接角前后都沿墙体法线比较实际交叠宽度 */
test('极薄斜墙接角前后保持相同的接触容差', () => {
  const single = createCorner([2, 2, 0.5e-6])
  const joined = createCorner([2, 2, 0.5e-6], [-2, 2])
  expect(single.check({ position: [1, 0, 1] }).status).toBe('clear')
  expect(joined.check({ position: [1, 0, 1] }).status).toBe('clear')
})

/* 省略可选查询参数也必须使用正式接角 */
test('公共查询默认使用领域提供的楼层接角', () => {
  const { snapshot, registry, box } = createCorner([2, 0], [0, 2])
  expect(checkFloorPlacement(box, snapshot, registry).status).toBe('conflict')
})

/* 厚度 0.2 米的平行墙允许贴面和沿轴续接，拒绝正反方向穿透 */
test('绘墙检查平行实体穿透并保留合法接角', () => {
  const validate = createCorner([4, 0]).drawing()
  expect(validate([[0, 0.1]], [4, 0.1], 'line').kind).toBe('invalid')
  expect(validate([[3, 0.1]], [1, 0.1], 'line').kind).toBe('invalid')
  expect(validate([[0, 2]], [4, 2.1], 'rectangle').kind).toBe('invalid')
  expect(validate([[0, 0.2]], [4, 0.2], 'line').kind).toBe('close')
  expect(validate([[4, 0]], [5, 0], 'line').kind).toBe('close')
  expect(validate([[2, -1]], [2, 1], 'line').kind).toBe('close')
})

/* 非平行墙只有中心线实际交汇时才可接角，墙身贴面和接触容差仍然有效 */
test('微小斜率不能绕过墙身穿透检查，保留真实的 T 接和斜交', () => {
  const validate = createCorner([4, 0]).drawing()
  expect(validate([[1, 0.1]], [3, 0.1001], 'line').kind).toBe('invalid')
  expect(validate([[3, 0.15]], [1, 0.1], 'line').kind).toBe('invalid')
  expect(validate([[1, 5e-9]], [3, 1.5e-8], 'line').kind).toBe('invalid')
  expect(validate([[3, 1.5e-8]], [1, 5e-9], 'line').kind).toBe('invalid')
  expect(validate([[1, 0.2]], [3, 0.2001], 'line').kind).toBe('close')
  expect(validate([[1, 0.1]], [3, 0], 'line').kind).toBe('close')
  expect(validate([[1, 0.1]], [3, -0.1], 'line').kind).toBe('close')
  expect(validate([[4, 0]], [5, 0.1], 'line').kind).toBe('close')
})

/* 墙与墙共用平面规则，不能因为高度低于三维接触容差而放行斜向穿透 */
test('斜墙收口复核与平行墙使用相同的单位高度', () => {
  const { box, registry } = createCorner()
  const parentId = box.parentId
  const wall = createWallNode({ parentId, height: 0.5e-6, start: [0, 0], end: [4, 0] })
  const validate = createWallPolygonValidator([wall], parentId, { registry, height: 3 })
  expect(validate([[1, 0.1]], [3, 0.1001], 'line').kind).toBe('invalid')
})

/* 长墙两端的穿入量分处接触容差两侧，调转画法仍应拦截同一处穿透 */
test('近似平行墙按完整墙带判定，正反绘制结果相同', () => {
  const validate = createCorner([5000, 0]).drawing()
  const start = [0, 0.19999925] as const
  const end = [5000, 0.199998751] as const
  expect(validate([start], end, 'line').kind).toBe('invalid')
  expect(validate([end], start, 'line').kind).toBe('invalid')
})

/* 用真实提交入口生成八面墙，核对画墙时放置障碍和画完后摆放 Box 的判定 */
test('窄矩形保留侧边净空，放行原墙历史穿透，拦截新对角墙的占用', () => {
  const { box, registry, snapshot } = createCorner()
  const parentId = box.parentId
  const first = [0, 0] as const
  const opposite = [4, 0.25] as const
  const edges = buildRectangleWallSegments(first, opposite)
  const walls = [...edges, { start: first, end: opposite }].map(
    /* segment 为外框或第一条对角线 */
    (segment) => createWallNode({ parentId, height: 3, ...segment }),
  )
  /* x、z 为微型探针中心，用于检查侧边净空、斜墙内部与外框历史碰撞 */
  function probe(x: number, z: number) {
    return createBlockNode({ parentId: box.parentId, position: [x, 0, z], size: [0.002, 1, 0.002] })
  }
  /* obstacle 是已有 Box，frame 包含外框和第一条对角线 */
  function draw(obstacle: typeof box, frame = walls) {
    const validate = createWallPolygonValidator([...frame, obstacle], parentId, {
      registry,
      height: 3,
    })
    return validate([[0, 0.25]], [4, 0], 'line')
  }
  const gap = probe(0.3, 0.125)
  const inside = probe(1, 0.14)
  const plan = draw(gap)
  if (plan.kind !== 'close') throw new Error('侧边净空被误判为墙体')
  expect(draw(inside).kind).toBe('invalid')
  expect(draw(probe(2, 0)).kind).toBe('close')
  /* 底边已有分段时，远处接角扩张不能把另一处完全未变的穿透当成本次新增 */
  for (const x of [0.65, 2]) {
    const divided = [
      createWallNode({ parentId, height: 3, start: [0, 0], end: [x, 0] }),
      createWallNode({ parentId, height: 3, start: [x, 0], end: [4, 0] }),
      ...walls.slice(1),
    ]
    /* 避开切点本身，每次只测试同一段墙上的历史重叠 */
    expect(draw(probe(x === 2 ? 3 : 2, 0), divided).kind).toBe('close')
    expect(draw(gap, divided).kind).toBe('close')
    expect(draw(inside, divided).kind).toBe('invalid')
    if (x === 2) {
      /* 旧文档的短支墙接在第一条斜墙内部，不能只按原墙端点收集接角邻居 */
      const branch = createWallNode({
        parentId,
        height: 3,
        start: [0.17, 0.010625],
        end: [0.17, 0.050625],
      })
      expect(draw(probe(5, 5), [...divided, branch]).kind).toBe('invalid')
    }
  }
  /* 长边分成多段后，完整闭环会超过原先四圈的端点复核范围 */
  const chain = Array.from(
    { length: 12 },
    /* i 是底边上连续三分之一米墙段的序号 */
    (_, i) => createWallNode({ parentId, height: 3, start: [i / 3, 0], end: [(i + 1) / 3, 0] }),
  )
  expect(draw(gap, [...chain, ...walls.slice(1)]).kind).toBe('close')
  const store = createSceneStore(snapshot, registry)
  expect(store.addNodes(walls).success).toBe(true)
  const { additions, replacements } = createWallPolygonChanges(parentId, 3, plan)
  expect(store.applyNodeChanges(additions, replacements).success).toBe(true)
  expect(checkFloorPlacement(gap, store.getState(), registry).status).toBe('clear')
  expect(checkFloorPlacement(inside, store.getState(), registry).status).toBe('conflict')
})

/* 原墙被切为两段时，两个远端的历史碰撞保持不变，新画支墙的碰撞仍须拦截 */
test('切开旧墙不把未扩大的历史重叠当作新增碰撞', () => {
  const { box, registry } = createCorner()
  const parentId = box.parentId
  const wall = createWallNode({ parentId, height: 3, start: [-10, 0], end: [10, 0] })
  const corner = createWallNode({ parentId, height: 3, start: [10, 0], end: [10, 2] })
  for (const x of [-9, 9, 0]) {
    const obstacle = createBlockNode({
      parentId: box.parentId,
      position: [x, 0, 0],
      size: [0.02, 1, 0.02],
    })
    const validate = createWallPolygonValidator([wall, obstacle], parentId, { registry, height: 3 })
    expect(validate([[0, 0]], [0, 2], 'line').kind).toBe(x === 0 ? 'invalid' : 'close')
    const joined = createWallPolygonValidator([wall, corner, obstacle], parentId, {
      registry,
      height: 3,
    })
    expect(joined([[0, 0]], [0, 2], 'line').kind).toBe(x === 0 ? 'invalid' : 'close')
  }
})

/* 接入长墙链时，远端历史碰撞不能当作本次变化，邻墙的外角仍须检查 */
test('局部重算只拦截受影响墙角的碰撞', () => {
  const { box, registry } = createCorner()
  const chain = Array.from(
    { length: 12 },
    /* index 为连续墙段的起点 */ (_, index) =>
      createWallNode({ parentId: box.parentId, height: 3, start: [index, 0], end: [index + 1, 0] }),
  )
  const remote = { ...box, position: [9, 0, 0] as [number, number, number] }
  const validate = createWallPolygonValidator([...chain, remote], box.parentId, {
    registry,
    height: 3,
  })
  expect(validate([[0, 0]], [0, 2], 'line').kind).toBe('close')
  const blocked = createWallPolygonValidator(
    [...chain, remote, { ...box, id: 'near' }],
    box.parentId,
    { registry, height: 3 },
  )
  expect(blocked([[0, 0]], [0, 2], 'line').kind).toBe('invalid')
})

/* 可写文档复用节点引用时，楼层分组和构件批次都不能命中旧轮廓 */
test('修改可写文档的墙端和父级后，重新派生接角与楼层分组', () => {
  const { snapshot, registry, box, upperLevel } = createCorner([2, 0], [0, 2])
  const result = validateSceneDocument(snapshot, registry)
  if (!result.success) throw result.error
  const document = result.data
  const wall = getFloorContext(document, registry).nodesByLevel.get(box.parentId)![0]!
  expect(getFloorContext(document, registry).footprints.has(wall.id)).toBe(true)
  document.nodes[wall.id]!.start = [1, 0]
  expect(getFloorContext(document, registry).footprints.has(wall.id)).toBe(false)
  document.nodes[wall.id]!.parentId = upperLevel
  expect(getFloorContext(document, registry).nodesByLevel.get(upperLevel)).toEqual([wall])
})

/* 旧构件尚未提供批量轮廓时沿用宿主传入值，已迁移的定义始终读取正式快照 */
test('旧版自定义接角仍参与查询，过期轮廓不能覆盖领域计算', () => {
  const { snapshot, registry, box } = createCorner([2, 0], [0, 2])
  const legacy = new NodeRegistry()
  legacy.register(blockDefinition)
  legacy.register({ ...wallDefinition, buildFloorPlans: undefined })
  const plans = getFloorContext(snapshot, registry).footprints
  expect(checkFloorPlacement(box, snapshot, legacy).status).toBe('clear')
  expect(checkFloorPlacement(box, snapshot, legacy, undefined, undefined, plans).status).toBe(
    'conflict',
  )
  const mutable = new Map(plans)
  expect(checkFloorPlacement(box, snapshot, legacy, undefined, undefined, mutable).status).toBe(
    'conflict',
  )
  mutable.clear()
  expect(checkFloorPlacement(box, snapshot, legacy, undefined, undefined, mutable).status).toBe(
    'clear',
  )
  expect(checkFloorPlacement(box, snapshot, legacy).status).toBe('clear')
  expect(checkFloorPlacement(box, snapshot, registry, undefined, undefined, new Map()).status).toBe(
    'conflict',
  )
})

/** parentId 为工作层，offsets 按底、右、顶、左沿逆时针指定弓高，取前两面可单独验证 L 接 */
function curveGroup(parentId: string, offsets: number[]) {
  const points: [number, number][] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ]
  return offsets.map(
    /** index 选取原矩形边，保留有向弦与对应弓高 */
    (curveOffset, index) =>
      createWallNode({
        parentId,
        start: points[index]!,
        end: points[(index + 1) % 4]!,
        height: 3,
        curveOffset,
      }),
  )
}

test('B3-2 正式双弧 L 接与多弧矩形按原 ID 一次收口', /** 顺序反转、重新校验后接缝与占用一致 */ () => {
  const { snapshot, registry, box } = createCorner()
  for (const offsets of [
    [0.5, -0.3],
    [0.5, 0.3, 0, 0],
    [0.5, 0, 0.3, 0],
    [0.5, 0.3, 0.2, 0],
    [0.5, 0.3, 0.2, -0.1],
  ]) {
    const walls = curveGroup(box.parentId, offsets)
    const store = createSceneStore(snapshot, registry)
    expect(store.addNodes(walls).success).toBe(true)
    const state = store.getState()
    const { footprints, nodesByLevel } = getFloorContext(state, registry)
    const reopened = validateSceneDocument(JSON.parse(JSON.stringify(state)), registry)
    if (!reopened.success) throw reopened.error
    const reversed = wallDefinition.buildFloorPlans([...walls].reverse())
    expect(reversed).toEqual(footprints)
    expect(getFloorContext(reopened.data, registry).footprints).toEqual(footprints)
    for (const [i, wall] of walls.entries()) {
      const plan = reversed.get(wall.id)!
      expect(getWallIndependence(wall, nodesByLevel, footprints).independent).toBe(false)
      expect(plan.joinedWallIds?.size).toBe(walls.length === 2 ? 1 : 2)
      if (wall.curveOffset) expect(plan.arcBand?.ends).toBeDefined()
      if (i === 1 && walls.length === 2) continue
      const next = reversed.get(walls[(i + 1) % walls.length]!.id)!
      expect(plan.outer[plan.outer.length / 2 - 1]).toEqual(next.outer[0])
      expect(plan.outer[plan.outer.length / 2]).toEqual(next.outer.at(-1))
    }
    for (const [z, status] of [
      [-0.5, 'conflict'],
      [0, 'clear'],
    ] as const) {
      const block = createBlockNode({
        parentId: box.parentId,
        position: [2, 0, z],
        size: [0.02, 1, 0.02],
      })
      expect(checkFloorPlacement(block, state, registry).status).toBe(status)
    }
  }
})

test('B3-2 无解、回折、异高、分支和对墙相穿均不写入正式场景', /** 提交与加载拒绝同一组非法节点 */ () => {
  const { snapshot, registry, box } = createCorner()
  const store = createSceneStore(snapshot, registry)
  const before = store.getState()
  const [a, b] = curveGroup(box.parentId, [0.5, 0.3])
  const branch = createWallNode({ parentId: box.parentId, start: [4, 0], end: [6, 0], height: 3 })
  for (const walls of [
    curveGroup(box.parentId, [-0.6, -0.6]),
    curveGroup(box.parentId, [-1.8, 0.6]),
    curveGroup(box.parentId, [-1.95, 0, -1.95, 0]),
    [a!, { ...b!, height: 2 }],
    [a!, b!, branch],
    [a!, { ...b!, end: [4, 1000000] as [number, number], curveOffset: 500000 }],
  ]) {
    expect(store.addNodes(walls).success, JSON.stringify(walls)).toBe(false)
    expect(store.getState()).toBe(before)
    const nodes = { ...before.nodes }
    for (const wall of walls) nodes[wall.id] = wall
    expect(validateSceneDocument({ ...before, nodes }, registry).success).toBe(false)
  }
})

test('B3-2 共同端接好后仍要排除弧身二次穿插', /** 内弯超过相切位置，远离接缝处再次相交 */ () => {
  const { snapshot, registry, box } = createCorner()
  const walls = curveGroup(box.parentId, [-1.5, -1.5])
  const plans = wallDefinition.buildFloorPlans(walls)
  expect(plans.get(walls[0]!.id)?.joinedWallIds).toContain(walls[1]!.id)
  expect(createSceneStore(snapshot, registry).addNodes(walls).success).toBe(false)
})

test('B3-2 单弧变双弧后原墙同步更新，接缝延伸部分参与摆放', /** 直接更新文档后，原墙仍可准备弯曲操作 */ () => {
  const { snapshot, registry, box } = createCorner()
  const store = createSceneStore(snapshot, registry)
  const [first, second] = curveGroup(box.parentId, [0.5, 0])
  expect(store.addNodes([first!, second!]).success).toBe(true)
  const before = store.getState()
  const original = getFloorContext(before, registry).footprints.get(first!.id)
  expect(store.updateNode(second!.id, { curveOffset: 0.5 })).toBe(true)
  const after = store.getState()
  expect(after.nodes[first!.id]).toBe(before.nodes[first!.id])
  expect(getFloorContext(after, registry).footprints.get(first!.id)).not.toEqual(original)
  expect(createWallCurveValidator(first!.id, after, registry).status).toBe('ready')
  const block = createBlockNode({
    parentId: box.parentId,
    position: [4.06, 0, -0.06],
    size: [0.002, 1, 0.002],
  })
  expect(checkFloorPlacement(block, after, registry).status).toBe('conflict')
  expect(store.updateNode(second!.id, { height: 2 })).toBe(false)
  expect(store.getState()).toBe(after)
})

/** parentId 为同层墙组，t 是原弧的弧长比例，direction 决定直墙接入侧，slant 为沿切向的偏移 */
function splitCurveTee(parentId: string, t: number, direction: number, slant = 0) {
  const wall = createWallNode({ parentId, height: 3, start: [0, 0], end: [4, 0], curveOffset: 1 })
  const curve = getWallCurveGeometry(wall, wall.curveOffset)!
  const { point, tangent, normal } = getWallCurveFrame(curve, t)!
  const split = planWallCurveSplit(wall, [point], new Map())
  if (split.kind !== 'ready') throw new Error(split.reason)
  const start = split.segments[0]!.end
  const end = [
    start[0] + normal[0] * direction + tangent[0] * slant,
    start[1] + normal[1] * direction + tangent[1] * slant,
  ] as const
  const changes = createWallPolygonChanges(parentId, 3, { segments: [{ start, end }], splits: [split] })
  const [branch, tail] = changes.additions
  return { wall, changes, head: changes.replacements[0]!, tail: tail!, branch: branch!, normal }
}

test('B8-4 同圆子弧中点和非中点接入直墙，两侧共缝且可整组提交重开', /** 接入端分别朝圆内、圆外，含斜接与反向存储 */ () => {
  const { snapshot, registry, box } = createCorner()
  for (const [t, direction, slant] of [[0.5, 2, 0], [0.25, -2, 0.6], [0.7, 2, -0.7]] as const) {
    const { wall, changes, head, tail, branch, normal } = splitCurveTee(box.parentId, t, direction, slant)
    const store = createSceneStore(snapshot, registry)
    expect(store.addNode(wall).success).toBe(true)
    const before = store.getState()
    expect(store.applyNodeChanges(changes.additions, changes.replacements).success).toBe(true)
    const after = store.getState()
    const plans = wallDefinition.buildFloorPlans([head, tail, branch])
    expect(wallDefinition.buildFloorPlans([branch, tail, head])).toEqual(plans)
    const first = plans.get(head.id)!
    const second = plans.get(tail.id)!
    const side = plans.get(branch.id)!
    const back = branch.start.map(/** value 为公共切点坐标，背面保留原弧半厚 */ (value, i) =>
      value - Math.sign(direction) * normal[i]! * wall.thickness / 2)
    expect(side.sideEdges).toEqual([0, 2])
    expect(side.outer).toHaveLength(5)
    const tip = side.outer.at(-1)!
    expect(tip[0]).toBeCloseTo(back[0]!, 11)
    expect(tip[1]).toBeCloseTo(back[1]!, 11)
    for (const plan of [first, second]) {
      expect(plan.outer).toContain(tip)
      expect(plan.outer.filter(/** 与直墙精确共用一条边 */ (p) => side.outer.includes(p))).toHaveLength(2)
      expect(plan.arcBand?.ends).toBeDefined()
      expect(intersectArcBand(plan.arcBand!, 3, [tip[0], 4, tip[1]], [0, -1, 0])).toBeCloseTo(1)
    }
    for (const plan of [first, second, side]) expect(plan.joinedWallIds?.size).toBe(2)
    const reopened = validateSceneDocument(JSON.parse(JSON.stringify(after)), registry)
    if (!reopened.success) throw reopened.error
    expect(getFloorContext(reopened.data, registry).footprints).toEqual(plans)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(after)
    for (const mask of [1, 2, 4, 7]) {
      const reversed = [head, tail, branch].map(/** 单独反转一条或全部墙，保持实际弧线 */ (node, i) =>
        mask & (1 << i) ? { ...node, start: node.end, end: node.start, curveOffset: -(node.curveOffset ?? 0) } : node)
      expect(createSceneStore(snapshot, registry).addNodes(reversed).success).toBe(true)
    }
  }
})

test('B8-4 直臂尖端和余下的弧墙均有真实占用，空弦不占用', /** 从弧外侧接入，背角位于内弧，探针跨入端盖与退到净空分别验证 */ () => {
  const { snapshot, registry, box } = createCorner()
  const { head, tail, branch } = splitCurveTee(box.parentId, 0.5, -2)
  const store = createSceneStore(snapshot, registry)
  expect(store.addNodes([head, tail, branch]).success).toBe(true)
  for (const [x, z, status] of [
    [2, -0.91, 'conflict'], [2, -0.89, 'clear'], [2, 0, 'clear'],
    [1, -0.7912878474779199, 'conflict'], [3, -0.7912878474779199, 'conflict'],
  ] as const) {
    const probe = createBlockNode({ parentId: box.parentId, position: [x, 0, z], size: [0.002, 1, 0.002] })
    expect(checkFloorPlacement(probe, store.getState(), registry).status).toBe(status)
  }
})

test('B8-4 薄直臂斜接时两条端缝仍须完整', /** 直臂半厚为弧墙的一半，近侧交点稍越过公共切点 */ () => {
  const { snapshot, registry, box } = createCorner()
  const { head, tail, branch } = splitCurveTee(box.parentId, 0.5, 1, 1)
  const store = createSceneStore(snapshot, registry)
  expect(store.addNodes([head, tail, { ...branch, thickness: 0.1 }]).success).toBe(true)
})

test('C5 弯曲支墙保留直臂远端的双向合并资格', /** 改弯只覆盖近端接缝，不能删除另一端的共线关系 */ () => {
  const { snapshot, registry, box } = createCorner()
  const wall = createWallNode({ parentId: box.parentId, height: 3, start: [0, 0], end: [4, 0] })
  const arm = createWallNode({ parentId: box.parentId, height: 3, start: wall.start, end: [0, 4] })
  const next = createWallNode({ parentId: box.parentId, height: 3, start: arm.end, end: [0, 8] })
  const store = createSceneStore(snapshot, registry)
  expect(store.addNodes([wall, arm, next]).success).toBe(true)
  const edit = createWallCurveValidator(wall.id, store.getState(), registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  const result = edit.validate(0.2)
  if (result.status !== 'clear') throw new Error(result.status)
  expect(store.updateNode(wall.id, { curveOffset: 0.2 })).toBe(true)
  for (const [keep, remove] of [[arm, next], [next, arm]] as const)
    expect(planWallMerge(keep.id, remove.id, store.getState(), registry).status).toBe('clear')
})

test('B8-4 直臂远端的直通记录不能因弧端收口丢失', /** 交换合并的保留墙，两种顺序都应保持弧端接缝 */ () => {
  const { snapshot, registry, box } = createCorner()
  const { head, tail, branch } = splitCurveTee(box.parentId, 0.5, 2)
  const next = createWallNode({ parentId: box.parentId, height: 3, start: branch.end, end: [2, 2] })
  const store = createSceneStore(snapshot, registry)
  expect(store.addNodes([head, tail, branch, next]).success).toBe(true)
  for (const [keep, remove] of [[branch, next], [next, branch]] as const)
    expect(planWallMerge(keep.id, remove.id, store.getState(), registry).status).toBe('clear')
})

test('B8-4 弧端接入不能挤掉支墙远端剩余纵边', /** 远端锐角已用尽一侧净长，即便整体仍是简单环也应拒绝 */ () => {
  const { snapshot, registry, box } = createCorner()
  const { head, tail, branch } = splitCurveTee(box.parentId, 0.5, 0.5)
  const next = createWallNode({ parentId: box.parentId, height: 3, start: branch.end, end: [2.1, 1.5] })
  const store = createSceneStore(snapshot, registry)
  expect(store.addNodes([head, tail, { ...branch, thickness: 0.1 }, next]).success).toBe(false)
})

test('C6 直墙接入弧身后，两侧子弧都能再切并合回，原支墙不可跨越', /** 两次分别切头尾，原 T 点接缝必须双向保留 */ () => {
  const { snapshot, registry, box } = createCorner()
  const { head, tail, branch } = splitCurveTee(box.parentId, 0.5, 2)
  for (const wall of [head, tail]) {
    const store = createSceneStore(snapshot, registry)
    expect(store.addNodes([head, tail, branch]).success).toBe(true)
    const before = store.getState()
    expect(planWallMerge(head.id, tail.id, before, registry).status).toBe('invalid')
    const edit = prepareWallSplit(wall.id, before, registry)!
    const draft = edit.plan([edit.length / 2])
    if (!draft.split) throw new Error(draft.reason)
    const changes = createWallPolygonChanges(box.parentId, 3, draft.split)
    expect(store.applyNodeChanges(changes.additions, changes.replacements).success).toBe(true)
    const divided = store.getState()
    const merged = planWallMerge(wall.id, changes.additions[0]!.id, divided, registry)
    if (merged.status !== 'clear') throw new Error(merged.reason)
    expect(store.applyNodeChanges([], merged.replacements, merged.deletionIds).success).toBe(true)
    expect(store.getState().nodes[branch.id]).toBe(before.nodes[branch.id])
  }
})

test('B8-4 不连续、过短、相切或异高的三墙接角不能提交或加载', /** 同一切点也要核对圆弧和真实墙面 */ () => {
  const { snapshot, registry, box } = createCorner()
  const { head, tail, branch } = splitCurveTee(box.parentId, 0.5, 2)
  const near = splitCurveTee(box.parentId, 0.02, 2)
  const crossing = splitCurveTee(box.parentId, 0.5, 2, 4)
  for (const group of [
    [head, { ...tail, curveOffset: tail.curveOffset! * 0.9 }, branch],
    [head, { ...tail, thickness: 0.3 }, branch],
    [head, tail, { ...branch, height: 4 }],
    [head, tail, { ...branch, end: [3, -1] }],
    [head, tail, { ...branch, end: [2, -0.95] }],
    [near.head, near.tail, near.branch],
    [crossing.head, crossing.tail, crossing.branch],
  ] as const) {
    const store = createSceneStore(snapshot, registry)
    const before = store.getState()
    expect(store.addNodes(group).success).toBe(false)
    expect(store.getState()).toBe(before)
    const nodes = { ...before.nodes, ...Object.fromEntries(group.map(/** 原样构造加载文件 */ (node) => [node.id, node])) }
    expect(validateSceneDocument({ ...before, nodes }, registry).success).toBe(false)
  }
})

test('B8-3 手画短段换向后保留台阶和接缝，远坐标厚度尾差不生成零长边', /** 两个错台方向均在旋转后平移 10 km */ () => {
  const { snapshot, registry, box } = createCorner()
  /** x、z 是旋转前的轴端坐标 */
  function point(x: number, z: number): [number, number] {
    return [10000 + 0.8 * x - 0.6 * z, 10000 + 0.6 * x + 0.8 * z]
  }
  for (const x of [-0.5, 0.5]) {
    const a = point(0, -3)
    const b = point(4, -3)
    const c = point(0, 0)
    const d = point(4, 0)
    const g = point(x, 0)
    const h = point(x, 3)
    const f = point(4, 3)
    const edges = [[a, b], [a, c], [b, d], [x > 0 ? g : c, d], [d, f], [g, h], [h, f], [g, c]] as const
    for (const reverse of [false, true]) {
      const walls = edges.map(/** 保持物理墙段不变，交换起终点 */ ([from, to]) =>
        createWallNode({ parentId: box.parentId, height: 3, start: reverse ? to : from, end: reverse ? from : to }))
      const short = walls.at(-1)!
      const store = createSceneStore(snapshot, registry)
      expect(store.addNodes(reverse ? [...walls].reverse() : walls).success).toBe(true)
      const edit = createWallCurveValidator(short.id, store.getState(), registry)
      if (edit.status !== 'ready') throw new Error(edit.reason)
      const curveOffset = reverse ? -0.05 : 0.05
      expect(edit.validate(curveOffset).status).toBe('clear')
      expect(store.updateNode(short.id, { curveOffset })).toBe(true)
      for (const thickness of [0.30, 0.237, 0.2 + Number.EPSILON]) {
        expect(store.updateNode(short.id, { thickness })).toBe(true)
        const plans = getFloorContext(store.getState(), registry).footprints
        const arc = plans.get(short.id)!
        const shared = plans.get(walls[3]!.id)!.outer
        expect(arc.arcBand?.ends).toBeDefined()
        const index = shared.findIndex(/** 找出共墙与真实弧面共用的角点 */ (vertex) => arc.outer.includes(vertex))
        expect(index).toBeGreaterThanOrEqual(0)
        if (thickness === 0.2 + Number.EPSILON) {
          expect(shared).toHaveLength(6)
          continue
        }
        expect(shared).toHaveLength(7)
        const [x, z] = shared[index]!
        const lengths = [-1, 1].map(/** 从角点向两侧量取台阶与接缝 */ (offset) => {
          const [a, b] = shared[(index + offset + shared.length) % shared.length]!
          return Math.hypot(a - x, b - z)
        })
        expect(Math.min(...lengths)).toBeCloseTo((thickness - 0.2) / 2, 9)
      }
    }
  }
})

test('B8-1 外凸段换向后保留短墙的远端 T 接和两臂邻居', /** 反向存储改变远端分界点的数组位置，弓高随墙向反转 */ () => {
  const { snapshot, registry, box } = createCorner()
  const [a, b, c, d, g, h, f] = [
    [0, -3],
    [4, -3],
    [0, 0],
    [4, 0],
    [-0.5, 0],
    [-0.5, 3],
    [4, 3],
  ] as const
  const edges = [
    [a, b],
    [a, c],
    [b, d],
    [c, d],
    [d, f],
    [g, c],
    [g, h],
    [h, f],
  ] as const
  for (const reverse of [false, true]) {
    const walls = edges.map(
      /** 反转所有墙的起终点，同时保持各墙的物理位置 */
      ([from, to]) =>
        createWallNode({
          parentId: box.parentId,
          height: 3,
          start: reverse ? to : from,
          end: reverse ? from : to,
        }),
    )
    const short = walls[5]!
    const target = walls[6]!
    const store = createSceneStore(snapshot, registry)
    expect(store.addNodes(reverse ? [...walls].reverse() : walls).success).toBe(true)
    const before = store.getState()
    const original = wallDefinition.buildFloorPlans(walls)
    const edit = createWallCurveValidator(target.id, before, registry)
    if (edit.status !== 'ready') throw new Error(edit.reason)
    expect(edit.validate(1.5).status).toBe('invalid')
    for (const offset of [0.2, -0.2]) {
      const curveOffset = reverse ? -offset : offset
      const preview = edit.validate(curveOffset)
      if (preview.status !== 'clear') throw new Error(preview.status)
      const plan = preview.footprints!.get(short.id)!
      const prior = original.get(short.id)!
      expect(plan.outer.filter(/** x 排除靠近 G 的两个变化点 */ ([x]) => x > -0.25)).toEqual(
        prior.outer.filter(/** x 只保留 C 及其两侧接缝 */ ([x]) => x > -0.25),
      )
      expect(plan.outer).toHaveLength(5)
      expect(plan.sideEdges).toEqual(prior.sideEdges)
      for (const wall of [short, target, walls[7]!])
        expect(preview.footprints!.get(wall.id)?.joinedWallIds).toEqual(
          original.get(wall.id)?.joinedWallIds,
        )
      expect(store.updateNode(target.id, { curveOffset })).toBe(true)
      const actual = getFloorContext(store.getState(), registry).footprints
      for (const [id, footprint] of preview.footprints!) expect(actual.get(id)).toEqual(footprint)
      expect(store.undo()).toBe(true)
      expect(store.getState()).toBe(before)
    }
  }
})
