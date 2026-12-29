/** 验证三种画法穿过墙网时的分段、原墙继承和整组发布 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import { createSceneStore, NodeRegistry } from '@gl/core'
import { buildingDefinition, createDefaultScene, levelDefinition, siteDefinition } from '@gl/nodes'
import { expect, test, vi } from 'vitest'
import {
  buildJoinedWallPlans,
  buildRectangleWallSegments,
  createWallNode,
  createWallPolygonChanges,
  createWallPolygonValidator,
  wallDefinition,
} from '../src/index.js'
import { getWallCurveFrame, getWallCurveGeometry } from '../src/wall/wall-curve.js'
import { planWallCurveSplit } from '../src/wall/wall-junctions.js'

test('B8-4 弧身切点按原墙方向排序，首段保留身份并记录每段的弧长区间', /** 反向存储同步反转弓高，覆盖中点和非中点 */ () => {
  for (const reverse of [false, true]) {
    const wall = {
      ...createWallNode({
        parentId: 'level', height: 3, thickness: 0.3,
        start: reverse ? [4, 0] : [0, 0], end: reverse ? [0, 0] : [4, 0],
        curveOffset: reverse ? -1 : 1,
      }),
      custom: { label: 'keep' },
    }
    const original = getWallCurveGeometry(wall, wall.curveOffset)!
    const cut = [1, -0.7912878474779199] as const
    const middle = [2, -1] as const
    const split = planWallCurveSplit(wall, [middle, cut], new Map())
    if (split.kind !== 'ready') throw new Error(split.reason)
    expect(split.segments).toHaveLength(3)
    expect(split.segments[0]!.end).toBe(split.segments[1]!.start)
    expect(split.segments[0]!.end[0]).toBeCloseTo(reverse ? 2 : 1, 12)
    const changes = createWallPolygonChanges('level', 4, { segments: [], splits: [split] })
    const parts = [...changes.replacements, ...changes.additions]
    expect(parts[0]).toMatchObject({ id: wall.id, custom: wall.custom, start: wall.start })
    expect(parts[2]!.end).toEqual(wall.end)
    expect(new Set(parts.map(/** 每段有独立身份 */ (part) => part.id)).size).toBe(3)
    let distance = 0
    for (const [i, part] of parts.entries()) {
      expect(part).toMatchObject({ height: 3, thickness: 0.3, parentId: 'level' })
      expect(part).not.toHaveProperty('from')
      const curve = getWallCurveGeometry(part, part.curveOffset)!
      expect(curve.arc!.radius).toBeCloseTo(original.arc!.radius, 11)
      expect(curve.arc!.center[0]).toBeCloseTo(original.arc!.center[0], 11)
      expect(curve.arc!.center[1]).toBeCloseTo(original.arc!.center[1], 11)
      for (const t of [0, 0.5, 1]) {
        const frame = getWallCurveFrame(curve, t)!
        const source = getWallCurveFrame(original, (distance + t * curve.length) / original.length)!
        for (const axis of [0, 1] as const) {
          expect(frame.point[axis]).toBeCloseTo(source.point[axis], 11)
          expect(frame.tangent[axis]).toBeCloseTo(source.tangent[axis], 11)
        }
      }
      const interval = changes.curveRanges?.[i]
      expect(interval).toMatchObject({ sourceId: wall.id, wallId: part.id })
      expect(interval!.from).toBeCloseTo(distance, 11)
      distance += curve.length
      expect(interval!.to).toBeCloseTo(distance, 11)
    }
    expect(distance).toBeCloseTo(original.length, 11)
  }
})

test('B8-4 极浅弧与空弦的距离小于接点容差时仍按真弧分段', /** 直接计算 1-cos 会把此处的子弓高舍入为零 */ () => {
  const wall = createWallNode({ parentId: 'level', height: 3, start: [0, 0], end: [4, 0], curveOffset: 1e-12 })
  const split = planWallCurveSplit(wall, [[2, -1e-12]], new Map())
  if (split.kind !== 'ready') throw new Error(split.reason)
  for (const segment of split.segments) expect(segment.curveOffset).toBeCloseTo(2.5e-13, 23)
  expect(planWallCurveSplit(wall, [[2, 0]], new Map()).kind).toBe('invalid')
})

test('B8-4 弧身分段拒绝空弦、端点、过短余段及挂载，不产生局部结果', /** 短段下限沿用绘墙接入的 1 cm */ () => {
  const wall = createWallNode({ parentId: 'level', height: 3, start: [0, 0], end: [4, 0], curveOffset: 1 })
  const curve = getWallCurveGeometry(wall, 1)!
  /** distance 从原弧起点按米量取 */
  function at(distance: number) {
    return getWallCurveFrame(curve, distance / curve.length)!.point
  }
  for (const points of [[], [[2, 0]], [wall.start], [wall.end], [[NaN, 0]],
    [at(0.009)], [at(curve.length - 0.009)], [at(1), at(1.009)], [at(1), at(1)]] as const)
    expect(planWallCurveSplit(wall, points, new Map()).kind).toBe('invalid')
  expect(planWallCurveSplit(wall, [at(0.01)], new Map()).kind).toBe('ready')
  const child = { id: 'mounted', type: 'test:attachment', parentId: wall.id }
  expect(planWallCurveSplit(wall, [at(1)], new Map([[wall.id, [child]]])).kind).toBe('invalid')
})

/* 已有矩形右边长 4 m，用对角点从右向左追加相邻矩形 */
test('Rectangle 复用整边和局部墙身，确认时只切开共墙两端', () => {
  const level = 'level'
  const walls = buildRectangleWallSegments([0, 0], [4, 4]).map(
    /* segment 是按外框绕向排列的墙段 */
    (segment) => createWallNode({ ...segment, parentId: level, height: 3 }),
  )
  const validate = createWallPolygonValidator(walls, level)
  const full = validate([[7, 4]], [4, 0], 'rectangle')
  if (full.kind !== 'close') throw new Error('相邻矩形应复用整边')
  expect(full.segments).toHaveLength(3)
  const changes = createWallPolygonChanges(level, 3, full)
  expect(changes.replacements).toEqual([])
  expect(changes.additions).toHaveLength(3)
  expect(validate([[4, 4]], [0, 0], 'rectangle').kind).toBe('invalid')
  const partial = validate([[4, 1]], [7, 3], 'rectangle')
  if (partial.kind !== 'close') throw new Error('短边应复用长墙中段')
  const { additions, replacements } = createWallPolygonChanges(level, 3, partial)
  expect(replacements).toEqual([{ ...walls[1], end: [4, 1] }])
  expect(additions).toHaveLength(5)
  expect(additions.slice(-2)).toMatchObject([
    { start: [4, 1], end: [4, 3] },
    { start: [4, 3], end: [4, 4] },
  ])
})

/* 同一米制位置来自不同计算路径时，矩形相邻边须沿用旧墙精确端点 */
test('共墙两端存在浮点舍入差时仍然形成接角', () => {
  const z = 0.1 + 0.2
  const wall = createWallNode({ parentId: 'level', start: [0, z], end: [4, z], height: 3 })
  const plan = createWallPolygonValidator([wall], 'level')([[0, 0.3]], [4, 4], 'rectangle')
  if (plan.kind !== 'close') throw new Error('矩形未复用已有墙')
  const { additions } = createWallPolygonChanges('level', 3, plan)
  expect(buildJoinedWallPlans([wall, ...additions]).size).toBe(4)
})

/* 两段反向旧墙中间留空，另一个楼层的墙不参与补缺 */
test('Rectangle 合并同层覆盖区间，仅补齐缺口和外伸段', () => {
  const level = 'level'
  const walls = [
    createWallNode({ parentId: level, start: [2, 0], end: [0, 0], height: 3 }),
    createWallNode({ parentId: level, start: [3, 0], end: [4, 0], height: 3 }),
    createWallNode({ parentId: 'upper', start: [2, 0], end: [3, 0], height: 3 }),
  ]
  const validate = createWallPolygonValidator(walls, level)
  const plan = validate([[0, 0]], [5, 2], 'rectangle')
  if (plan.kind !== 'close') throw new Error('多段共墙应能补齐')
  expect(plan.segments.slice(0, 2)).toEqual([
    { start: [2, 0], end: [3, 0] },
    { start: [4, 0], end: [5, 0] },
  ])
  expect(createWallPolygonChanges(level, 3, plan).additions).toHaveLength(5)
  expect(validate([[0, 0.05]], [5, 2], 'rectangle').kind).toBe('invalid')
})

/* 在已校验的默认场景内复现 Polygon 从墙外接入墙身中点的操作 */
test('T 接拆墙保留原墙扩展字段，失败不发布，成功仅发布一次', () => {
  const registry = new NodeRegistry()
  for (const definition of [siteDefinition, buildingDefinition, levelDefinition, wallDefinition]) {
    registry.register(definition)
  }
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const level = Object.values(scene.data.nodes).find(
    /* node 为默认场景节点，取首个楼层作为绘制工作面 */
    (node) => node.type === levelDefinition.type,
  )
  const parentId = level!.id
  const original = {
    ...createWallNode({ parentId, height: 3, thickness: 0.3, start: [-2, 0], end: [2, 0] }),
    custom: { label: 'keep' },
  }
  const store = createSceneStore(scene.data, registry)
  expect(store.addNode(original).success).toBe(true)
  const before = store.getState()
  const publish = vi.fn()
  store.subscribe(publish)

  const validate = createWallPolygonValidator(Object.values(before.nodes), parentId)
  const result = validate([[0, 2]], [0, 0])
  if (result.kind !== 'borrowed-close') throw new Error('墙身接入未生成分段方案')
  const { additions, replacements } = createWallPolygonChanges(parentId, 4, result)
  expect(additions).toHaveLength(2)
  expect(replacements).toHaveLength(1)
  const branch = additions[0]!
  const tail = additions[1]!
  expect(branch).toMatchObject({ start: [0, 2], end: [0, 0], height: 4, parentId })

  /* 整组中有一段非法时，原墙也不能被提前截短 */
  const rejected = store.applyNodeChanges([tail, { ...branch, height: 0 }], replacements)
  expect(rejected.success).toBe(false)
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()

  expect(store.applyNodeChanges(additions, replacements).success).toBe(true)
  expect(publish).toHaveBeenCalledTimes(1)
  const { nodes } = store.getState()
  expect(nodes[original.id]).toEqual({ ...original, end: [0, 0] })
  expect(new Set([original.id, tail.id, branch.id]).size).toBe(3)
  expect(nodes[tail.id]).toMatchObject({ start: [0, 0], end: [2, 0], height: 3, thickness: 0.3 })
  expect(nodes[tail.id]).not.toHaveProperty('custom')
})

/* 旧墙端点落在新墙内部时只切新墙，反向绘制保持原取点顺序 */
test('反向穿过两个墙身和一个端点，按交点顺序拆分且跳过异层墙', () => {
  const walls = [-2, 0, 2, 3].map(
    /* x 为墙的横坐标，中央墙只有端点相接，最右一面在其他层 */
    (x) =>
      createWallNode({
        parentId: x === 3 ? 'upper' : 'level',
        height: 3,
        start: [x, x === 0 ? 0 : -2],
        end: [x, 2],
      }),
  )
  const validate = createWallPolygonValidator(walls, 'level')
  const result = validate([[4, 0]], [-4, 0], 'line')
  if (result.kind !== 'close') throw new Error('直墙未完成')
  const { additions, replacements } = createWallPolygonChanges('level', 3, result)
  expect(replacements).toHaveLength(2)
  expect(additions).toHaveLength(6)
  expect(additions.slice(0, 4)).toMatchObject([
    { start: [4, 0], end: [2, 0] },
    { start: [2, 0], end: [0, 0] },
    { start: [0, 0], end: [-2, 0] },
    { start: [-2, 0], end: [-4, 0] },
  ])
})

/* 一次画出完整外框，穿过横墙两次，横墙一次替换并追加两段 */
test.each(['rectangle', 'polygon'] as const)('%s 逐边切开新旧墙', (shape) => {
  const wall = createWallNode({ parentId: 'level', height: 3, start: [-3, 0], end: [3, 0] })
  const validate = createWallPolygonValidator([wall], 'level')
  const result =
    shape === 'rectangle'
      ? validate([[-2, -2]], [2, 2], shape)
      : validate(
          [
            [-2, -2],
            [2, -2],
            [2, 2],
            [-2, 2],
          ],
          [-2, -2],
          shape,
        )
  if (result.kind !== 'close') throw new Error('外框未完成')
  const { additions, replacements } = createWallPolygonChanges('level', 3, result)
  expect(replacements).toEqual([{ ...wall, end: [-2, 0] }])
  expect(additions).toHaveLength(8)
  expect(additions.slice(-2)).toMatchObject([
    { start: [-2, 0], end: [2, 0] },
    { start: [2, 0], end: [3, 0] },
  ])
})

/* 避免在正式墙上留下不足一厘米的短尾，端点本身无需切分 */
test('近端拆分拒绝整组，精确共端点不重复拆分', () => {
  const wall = createWallNode({ parentId: 'level', height: 3, start: [0, 0], end: [2, 0] })
  const validate = createWallPolygonValidator([wall], 'level')
  expect(validate([[0.005, -2]], [0.005, 2], 'line').kind).toBe('invalid')
  expect(validate([[1, -2]], [1, 0.005], 'line').kind).toBe('invalid')
  expect(validate([[0, 0]], [0, 2], 'line')).toMatchObject({ kind: 'close', splits: [] })
  const polygon = createWallPolygonValidator([], 'level')
  const points = [
    [0, 0],
    [2, 0],
    [1, 2],
  ] as const
  expect(polygon(points, [0.005, 0]).kind).toBe('invalid')
  expect(polygon(points, [1.995, 0]).kind).toBe('invalid')
  expect(polygon(points, [0.01, 0]).kind).toBe('split-close')
})

/* 先求出带舍入误差的斜交点，再遇到精确端点时，旧墙和新墙均须同步校正 */
test('第三面墙端点校正交点后，五个方向共享精确坐标', () => {
  const main = createWallNode({ parentId: 'level', height: 3, start: [-7, -7], end: [7, 7] })
  const branch = createWallNode({ parentId: 'level', height: 3, start: [0, 0], end: [0, 4] })
  for (const nodes of [
    [main, branch],
    [branch, main],
  ]) {
    const validate = createWallPolygonValidator(nodes, 'level')
    const result = validate([[-5, 0]], [5, 0], 'line')
    if (result.kind !== 'close') throw new Error('多墙交汇未完成')
    const { additions, replacements } = createWallPolygonChanges('level', 3, result)
    const walls = [branch, ...replacements, ...additions]
    expect(walls).toHaveLength(5)
    for (const node of walls) expect([node.start, node.end]).toContainEqual([0, 0])
    expect(buildJoinedWallPlans(walls).size).toBe(5)
  }
})

/* 临时接点变成独立墙段后，也不能裁掉高墙或挤压靠近端点的短臂 */
test('拆成四个正式节点后仍保留异高和短余段的原始墙带', () => {
  const wall = createWallNode({ parentId: 'level', height: 3, start: [-2, 0], end: [2, 0] })
  const validate = createWallPolygonValidator([wall], 'level')
  for (const [x, height] of [
    [0, 1],
    [1.96, 3],
  ] as const) {
    const result = validate([[x, -2]], [x, 2], 'line')
    if (result.kind !== 'close') throw new Error('交叉墙未完成')
    const { additions, replacements } = createWallPolygonChanges('level', height, result)
    const walls = [...replacements, ...additions]
    expect(walls).toHaveLength(4)
    expect(buildJoinedWallPlans(walls).size).toBe(0)
  }
})

/* 独立三角形闭合时只新增三段，不改动已有墙 */
test('普通闭合只生成新增墙', () => {
  const validate = createWallPolygonValidator([], 'level')
  const result = validate(
    [
      [0, 0],
      [2, 0],
      [0, 2],
    ],
    [0, 0],
  )
  if (result.kind !== 'close') throw new Error('三角形未闭合')
  const { additions, replacements } = createWallPolygonChanges('level', 4, result)
  expect(additions).toHaveLength(3)
  expect(replacements).toEqual([])
})

/* 草稿从右向左接入同一面墙，分段仍按原墙从左向右的方向继承 */
test('同墙两处切分只替换首段，其余两段继承原墙尺寸', () => {
  const wall = createWallNode({
    parentId: 'level',
    height: 3,
    thickness: 0.3,
    start: [-2, 0],
    end: [2, 0],
  })
  const validate = createWallPolygonValidator([wall], wall.parentId)
  const result = validate(
    [
      [1, 0],
      [1, 2],
      [-1, 2],
    ],
    [-1, 0],
  )
  if (result.kind !== 'borrowed-close') throw new Error('未接入原墙')
  const { additions, replacements } = createWallPolygonChanges(wall.parentId, 4, result)
  expect(replacements).toEqual([{ ...wall, end: [-1, 0] }])
  expect(additions).toHaveLength(5)
  expect(additions.slice(3)).toMatchObject([
    { start: [-1, 0], end: [1, 0], height: 3, thickness: 0.3 },
    { start: [1, 0], end: [2, 0], height: 3, thickness: 0.3 },
  ])
})
