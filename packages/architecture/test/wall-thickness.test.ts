/** 验证独立墙与直弧墙组调厚、平移和端点编辑，候选与同层占用复核不发布文档 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { createSceneStore, type FloorPlanPoint, getFloorContext, NodeRegistry } from '@gl/core'
import { BaseNodeSchema } from '@gl/core/schema'
import {
  blockDefinition,
  buildingDefinition,
  createBlockNode,
  createDefaultScene,
  levelDefinition,
  siteDefinition,
} from '@gl/nodes'
import { expect, test, vi } from 'vitest'
import {
  createWallEndpointValidator,
  createWallMoveValidator,
  createWallNode,
  createWallThicknessValidator,
  wallDefinition,
} from '../src/index.js'
import { getWallGeometry } from '../src/wall/geometry.js'
import { getWallSelection } from '../src/wall/selection.js'

/** start、end 是本层墙轴，保留与默认层高不同的旧墙高度和扩展字段 */
function scene(start: FloorPlanPoint = [0, 0], end: FloorPlanPoint = [4, 0]) {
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
  const document = createDefaultScene(registry)
  if (!document.success) throw document.error
  const store = createSceneStore(document.data, registry)
  const levels = Object.values(document.data.nodes).filter(
    /** node 为默认场景里的正式节点 */ (node) => node.type === levelDefinition.type,
  )
  const level = levels[0]!.id
  const wall = {
    ...createWallNode({ parentId: level, start, end, height: 2.7, thickness: 0.2 }),
    finish: { material: 'oak' },
  }
  expect(store.addNode(wall).success).toBe(true)
  /** 每次从当前正式快照取得起始墙 */
  function prepare() {
    const result = createWallThicknessValidator(wall.id, store.getState(), registry)
    if (result.status !== 'ready') throw new Error(result.reason)
    return result.validate
  }
  return { store, registry, wall, level, upper: levels[1]!.id, prepare }
}

test('斜墙按有符号法向整体平移，往返起点无变化', /** 斜边长度为 5 m */ () => {
  const { store, registry, wall } = scene([0, 0], [3, 4])
  const move = createWallMoveValidator(wall.id, store.getState(), registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(5)).toMatchObject({
    status: 'clear',
    candidate: { ...wall, start: [-4, 3], end: [-1, 7] },
  })
  expect(move.validate(-5)).toMatchObject({
    status: 'clear',
    candidate: { ...wall, start: [4, -3], end: [7, 1] },
  })
  expect(move.validate(0).status).toBe('unchanged')
  expect(move.validate(Number.NaN).status).toBe('invalid')
  expect(store.getState().nodes[wall.id]).toEqual(wall)
})

test('墙心移动按同层角点显示参考线并吸附，吸附后的共线接点不能提交', /** 参考墙从 [4,2] 延伸至 [6,2] */ () => {
  const { store, registry, wall, level } = scene()
  expect(
    store.addNode(createWallNode({ parentId: level, start: [4, 2], end: [6, 2], height: 3 }))
      .success,
  ).toBe(true)
  const move = createWallMoveValidator(wall.id, store.getState(), registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  const reference = move.validateAt([2.04, 4], 'reference')
  expect(reference).toMatchObject({
    status: 'clear',
    candidate: { end: [4.04, 4] },
    alignment: { offset: [0, 0], guides: [expect.objectContaining({ axis: 'x' })] },
  })
  const aligned = move.validateAt([2.04, 4], 'snap')
  expect(aligned).toMatchObject({
    status: 'clear',
    candidate: { start: [0, 4], end: [4, 4] },
    volume: { position: [2, 0, 4] },
  })
  expect(move.validateAt([1.96, 2.03], 'reference').status).toBe('clear')
  expect(move.validateAt([1.96, 2.03], 'snap')).toMatchObject({
    status: 'invalid',
    candidate: { end: [4, 2] },
    reason: expect.stringContaining('接点'),
  })
})

test('墙心靠近原位时对齐仍须拦截共线接点', /** 比较精确原位与不足一微米的指针误差 */ () => {
  const { store, registry, wall, level } = scene()
  const neighbor = createWallNode({ parentId: level, start: [4.04, 0], end: [6.04, 0], height: 3 })
  expect(store.addNode(neighbor).success).toBe(true)
  const move = createWallMoveValidator(wall.id, store.getState(), registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  for (const x of [2, 1.9999995]) {
    expect(move.validateAt([x, 0], 'snap')).toMatchObject({
      status: 'invalid',
      reason: expect.stringContaining('接点'),
      candidate: { end: [4.04, 0] },
      center: [2.04, 0],
    })
  }
})

test('吸附结果接近原位时确认不抹去最终位移', /** 旧场景微量重叠，吸附移开后恰好不再冲突 */ () => {
  const { store, registry, wall, level } = scene()
  expect(
    store.addNodes([
      createWallNode({
        parentId: level,
        start: [0.2, 0.1999988],
        end: [3.8, 0.1999988],
        height: 3,
      }),
      createWallNode({ parentId: level, start: [4, -0.2000005], end: [6, -0.2000005], height: 3 }),
    ]).success,
  ).toBe(true)
  const move = createWallMoveValidator(wall.id, store.getState(), registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  const preview = move.validateAt([2, -0.01], 'snap')
  expect(preview.status).toBe('clear')
  expect(move.validateAt(preview.center)).toMatchObject({
    status: 'clear',
    candidate: preview.candidate,
  })
})

test('竖墙沿屏幕切向拖动不产生微小平移', /** 24 像素切向投影在直角处残留余弦舍入误差 */ () => {
  const { store, registry, wall } = scene([0, 0], [0, 4])
  const move = createWallMoveValidator(wall.id, store.getState(), registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate((24 * Math.cos(Math.PI / 2)) / 20).status).toBe('unchanged')
})

test('平移允许贴面与跨层重合，阻止同层穿入和新增共线接点', /** 墙右端对准邻墙左端 */ () => {
  const { store, registry, wall, level, upper } = scene()
  const obstacle = createBlockNode({ parentId: level, position: [2, 0, -1.6] })
  expect(
    store.addNodes([
      obstacle,
      createBlockNode({ parentId: upper, position: [2, 0, 1] }),
      createWallNode({ parentId: level, start: [4, 2], end: [6, 2], height: 3 }),
    ]).success,
  ).toBe(true)
  const move = createWallMoveValidator(wall.id, store.getState(), registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(1).status).toBe('clear')
  expect(move.validate(-1).status).toBe('clear')
  expect(move.validate(-1.01)).toMatchObject({ status: 'conflict', nodeId: obstacle.id })
  expect(move.validate(2).status).toBe('invalid')
  expect(move.validateAt([2.5, 1]).status).toBe('clear')
  expect(move.validateAt([2.5, -1.01])).toMatchObject({ status: 'conflict', nodeId: obstacle.id })
  expect(move.validateAt([8, 2])).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('接点'),
  })
})

test('A/B 面按起点总位移调厚，切向移动不改厚，所有测量零发布', /** 每次基于 0.20 m 原墙 */ () => {
  const { store, wall, prepare } = scene()
  const snapshot = store.getState()
  const history = store.getHistoryState()
  const published = vi.fn()
  const stop = store.subscribe(published)
  const validate = prepare()
  expect(validate('A', [2, 0])).toEqual({ status: 'unchanged' })
  for (const result of [validate('A', [0, 0.05]), validate('B', [-2, -0.05])]) {
    if (result.status !== 'clear') throw new Error(result.status)
    expect(result.candidate.thickness).toBeCloseTo(0.3, 12)
    expect(result.candidate).toEqual({ ...wall, thickness: result.candidate.thickness })
    expect(result.candidate.start).toBe(snapshot.nodes[wall.id]!.start)
    expect(result.candidate.end).toBe(snapshot.nodes[wall.id]!.end)
  }
  expect(validate('A', [0, -0.09])).toMatchObject({
    status: 'clear',
    candidate: { thickness: expect.closeTo(0.02, 12) },
  })
  for (const distance of [-0.1, -0.11, NaN, Infinity, Number.MAX_VALUE]) {
    expect(validate('A', [0, distance]).status).toBe('invalid')
  }
  expect(store.getState()).toBe(snapshot)
  expect(store.getHistoryState()).toBe(history)
  expect(published).not.toHaveBeenCalled()
  stop()
})

test('A10-1 单端 L 接和双端 U 形从两面调厚，固定全部中心线', /** 从终点邻墙开始，反向补起点邻墙 */ () => {
  const { store, wall, level, prepare } = scene()
  for (const side of [
    createWallNode({ parentId: level, start: [4, 0], end: [4, 3], height: wall.height }),
    createWallNode({ parentId: level, start: [0, 3], end: [0, 0], height: wall.height }),
  ]) {
    expect(store.addNode(side).success).toBe(true)
    const before = store.getState()
    const validate = prepare()
    for (const result of [validate('A', [0, 0.05]), validate('B', [1, -0.05])]) {
      if (result.status !== 'clear' || !('footprint' in result.volume)) throw new Error(result.status)
      expect(result.candidate).toEqual({ ...wall, thickness: expect.closeTo(0.3, 12) })
      expect(result.volume.footprint.outer).toContainEqual([4.1, expect.closeTo(-0.15, 12)])
      expect(result.volume.footprint.outer).toContainEqual([3.9, expect.closeTo(0.15, 12)])
    }
    expect(validate('A', [0.05, 0]).status).toBe('unchanged')
    expect(validate('B', [0, 0.1]).status).toBe('invalid')
    expect(validate('A', [0, 2]).status).toBe('invalid')
    expect(store.getState()).toBe(before)
  }
})

test('A10-1 C7 新接角受阻可以回拖，共线续墙只改主墙厚度', /** 障碍只进入主墙中心线端点之外的外角 */ () => {
  const { store, wall, level, registry, prepare } = scene()
  const side = createWallNode({ parentId: level, start: [4, 0], end: [4, 3], height: wall.height })
  const block = createBlockNode({ parentId: level, position: [4.08, 0, -0.14], size: [0.02, 1, 0.02] })
  expect(store.addNodes([side, block]).success).toBe(true)
  const validate = prepare()
  expect(validate('A', [0, 0.05])).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(validate('A', [0, 0.02]).status).toBe('clear')
  expect(store.updateNode(side.id, { end: [6, 0] })).toBe(true)
  expect(prepare()('A', [0, 0.05]).status).toBe('clear')
  /* 接角器将容差内的续段视为直通，调厚后保留各自平端和邻墙原厚度 */
  expect(store.updateNode(side.id, { end: [7, 1e-11] })).toBe(true)
  const preview = prepare()('A', [0, 0.05])
  expect(preview.status).toBe('clear')
  expect(preview.footprints?.get(side.id)?.outer).toEqual(getFloorContext(store.getState(), registry).footprints.get(side.id)?.outer)
})

/** points 按中心线顺序给出闭环，第一条边沿用带饰面的原墙 */
function closedScene(points: readonly FloorPlanPoint[]) {
  const base = scene(points[0], points[1])
  const walls = points.slice(1).map(/** start 和下一顶点确定墙段，末段回到原点 */ (start, i) =>
    createWallNode({ parentId: base.level, start, end: points[i + 2] ?? points[0]!, height: base.wall.height }),
  )
  expect(base.store.addNodes(walls).success).toBe(true)
  return { ...base, walls: [base.wall, ...walls] }
}

for (const [shape, points] of [
  ['三角形', [[0, 0], [4, 0], [4, 3]]],
  ['矩形', [[0, 0], [4, 0], [4, 3], [0, 3]]],
  ['斜四边形', [[0, 0], [4, 0], [5, 3], [1, 3]]],
  ['凸五边形', [[0, 0], [4, 0], [5, 3], [2, 5], [-1, 3]]],
  ['L 形', [[0, 0], [6, 0], [6, 2], [3, 2], [3, 5], [0, 5]]],
  ['U 形', [[0, 0], [6, 0], [6, 4], [4, 4], [4, 2], [2, 2], [2, 4], [0, 4]]],
] as const) {
  test(`A10-2 ${shape}逐边调厚，内外轮廓和两面净长与正式重算一致`, /** 从首边到闭合边分别验证 */ () => {
    const { store, registry, walls } = closedScene(points)
    for (const wall of walls) {
      const before = store.getState()
      const validator = createWallThicknessValidator(wall.id, before, registry)
      if (validator.status !== 'ready') throw new Error(validator.reason)
      expect(validator.neighbors).toHaveLength(2)
      const [x, z] = getWallGeometry(wall)!.normal
      const result = validator.validate('A', [x * 0.05, z * 0.05])
      if (result.status !== 'clear' || !result.footprints) throw new Error(result.status)
      expect(result.candidate).toEqual({ ...wall, thickness: expect.closeTo(0.3, 12) })
      expect(store.getState()).toBe(before)
      expect(store.updateNode(wall.id, { thickness: result.candidate.thickness })).toBe(true)
      const saved = getFloorContext(store.getState(), registry).footprints
      const original = getFloorContext(before, registry).footprints
      for (const side of walls) {
        const preview = result.footprints.get(side.id) ?? original.get(side.id)
        expect(preview).toEqual(saved.get(side.id))
        const node = side === wall ? result.candidate : side
        const faces = getWallSelection(node, preview)!.faces
        expect(faces).toHaveLength(2)
        for (const face of faces) expect(face.length).toBeGreaterThan(0)
      }
      const thinner = createWallThicknessValidator(wall.id, store.getState(), registry)
      if (thinner.status !== 'ready') throw new Error(thinner.reason)
      expect(thinner.validate('B', [x * 0.05, z * 0.05])).toMatchObject({
        status: 'clear', candidate: { thickness: expect.closeTo(0.2, 12) },
      })
      expect(store.updateNode(wall.id, { thickness: wall.thickness })).toBe(true)
    }
  })
}

test('千段闭环调厚只更新三面墙，远端异高支墙和撤销重新决定资格', /** 长链两侧交替折转，远端墙身不与主墙直接相连 */ () => {
  const right = Array.from({ length: 500 }, /** i 为沿 Z 每隔 3 m 的截面序号 */ (_, i) =>
    [2 + (i % 2) * 0.5, i * 3] as const)
  const left = right.map(/** 同一截面的左端 */ ([x, z]) => [-x, z] as const)
  const { store, registry, wall, walls, level } = closedScene([left[0]!, ...right, ...left.slice(1).reverse()])
  const before = store.getState()
  const edit = createWallThicknessValidator(wall.id, before, registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  const preview = edit.validateValue(0.237)
  if (preview.status !== 'clear') throw new Error(preview.status)
  expect(new Set(preview.footprints?.keys())).toEqual(new Set([wall.id, walls[1]!.id, walls.at(-1)!.id]))
  expect(store.getState()).toBe(before)
  /* 支墙端点在接点容差内，但不精确重合，索引裁剪时也要保留 */
  const branch = createWallNode({ parentId: level, start: [0, 1497 + 9e-9], end: [0, 1500], height: 4 })
  expect(store.addNode(branch).success).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry).status).toBe('invalid')
  expect(store.undo()).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry).status).toBe('ready')
})

test('A10-2 三角形斜接按实际偏移线计算两面净长', /** 斜边方程 3x - 4z = 0，向内和向外各偏 0.1 m */ () => {
  const { prepare } = closedScene([[0, 0], [4, 0], [4, 3]])
  const result = prepare()('B', [0, -0.05])
  if (result.status !== 'clear' || !('footprint' in result.volume)) throw new Error(result.status)
  const { faces } = getWallSelection(result.candidate, result.volume.footprint)!
  /* 主墙两面 z = ±0.15，斜边交点 x = ±1.1 / 3，另一端为竖墙两面 */
  expect(faces[0]!.length).toBeCloseTo(3.9 - 1.1 / 3, 10)
  expect(faces[1]!.length).toBeCloseTo(4.1 + 1.1 / 3, 10)
})

test('A10-2 U 形凹口贴合前仍可调厚，贴合和穿透均拒绝', /** 非相邻底边相距 0.5 m，对侧半厚 0.1 m */ () => {
  const { prepare, store } = closedScene([
    [0, 0], [6, 0], [6, 4], [4, 4], [4, 0.5], [2, 0.5], [2, 4], [0, 4],
  ])
  const before = store.getState()
  const validate = prepare()
  for (const distance of [0.3, 0.31]) expect(validate('A', [0, distance]).status).toBe('invalid')
  expect(validate('A', [0, 0.299]).status).toBe('clear')
  expect(store.getState()).toBe(before)
})

test('C4 拒绝斜角截短，允许对边带支墙的矩形独立调厚', /** 三角形内角耗尽仍拒绝，矩形远端支墙保持原接缝 */ () => {
  const triangle = closedScene([[0, 0], [4, 0], [4, 3]])
  expect(triangle.prepare()('A', [0, 2]).status).toBe('invalid')
  const { store, level, registry, wall } = closedScene([[0, 0], [4, 0], [4, 3], [0, 3]])
  expect(store.addNode(createWallNode({ parentId: level, start: [2, 3], end: [2, 5], height: wall.height })).success).toBe(true)
  const before = store.getState()
  const edit = createWallThicknessValidator(wall.id, before, registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  const result = edit.validateValue(0.3)
  if (result.status !== 'clear') throw new Error(result.status)
  expect(store.updateNode(wall.id, { thickness: 0.3 })).toBe(true)
  const after = store.getState()
  for (const [id, plan] of getFloorContext(after, registry).footprints) {
    expect(result.footprints?.get(id) ?? getFloorContext(before, registry).footprints.get(id)).toEqual(plan)
    if (id !== wall.id) expect(after.nodes[id]).toBe(before.nodes[id])
  }
})

/** split 指定横墙是否正式分段，cross 指定竖墙接法，offset 为交点到竖墙远端的水平偏移 */
function branchScene(split: boolean, cross: 'T' | 'X' | '贯通', offset = 0) {
  const base = scene([-4, 0], split ? [0, 0] : [4, 0])
  /** start 和 end 是分支原墙的有向端点 */
  function arm(start: FloorPlanPoint, end: FloorPlanPoint) {
    return createWallNode({ parentId: base.level, start, end, height: base.wall.height })
  }
  const sides = [arm([offset, 3], cross === '贯通' ? [-offset, -3] : [0, 0])]
  if (split) sides.push(arm([4, 0], [0, 0]))
  if (cross === 'X') sides.push(arm([0, 0], [-offset, -3]))
  expect(base.store.addNodes(sides).success).toBe(true)
  return { ...base, walls: [base.wall, ...sides] }
}

test('A10-3 直交和斜交 T/X 逐墙调厚，临时交点不生成新 ID', /** 两轴覆盖正式拆分、混合和未拆墙身 */ () => {
  for (const split of [true, false]) {
    for (const cross of ['T', 'X', '贯通'] as const) {
      for (const offset of [0, 2]) {
        const { store, registry, walls } = branchScene(split, cross, offset)
        for (const wall of walls) {
          const before = store.getState()
          const edit = createWallThicknessValidator(wall.id, before, registry)
          if (edit.status !== 'ready') throw new Error(edit.reason)
          const [x, z] = getWallGeometry(wall)!.normal
          const result = edit.validate('B', [-x * 0.05, -z * 0.05])
          if (result.status !== 'clear' || !result.footprints) throw new Error(result.status)
          expect(result.candidate).toEqual({ ...wall, thickness: expect.closeTo(0.3, 12) })
          expect(store.getState()).toBe(before)
          expect(store.updateNode(wall.id, { thickness: result.candidate.thickness })).toBe(true)
          const saved = store.getState()
          expect(Object.keys(saved.nodes)).toEqual(Object.keys(before.nodes))
          for (const side of walls) {
            const plan = result.footprints.get(side.id)!
            expect(plan.joinedWallIds?.size).toBe(walls.length - 1)
            expect(plan).toEqual(getFloorContext(saved, registry).footprints.get(side.id))
            if (side !== wall) expect(saved.nodes[side.id]).toBe(before.nodes[side.id])
          }
          expect(store.undo()).toBe(true)
        }
      }
    }
  }
})

test('A10-3 T 接异厚背面保留台阶，支墙两侧各自接入对应墙面', /** 左段加厚到 0.30 m，右段和支墙仍为 0.20 m */ () => {
  const { wall, walls, prepare } = branchScene(true, 'T')
  const validate = prepare()
  expect(validate('A', [0, 4]).status).toBe('invalid')
  const result = validate('A', [0, 0.05])
  if (result.status !== 'clear' || !result.footprints) throw new Error(result.status)
  const left = result.footprints.get(wall.id)!.outer
  const stem = result.footprints.get(walls[1]!.id)!.outer
  const right = result.footprints.get(walls[2]!.id)!.outer
  expect(left).toContainEqual([0, expect.closeTo(-0.15, 12)])
  expect(right).toContainEqual([0, -0.1])
  for (const ring of [left, stem]) expect(ring).toContainEqual([-0.1, expect.closeTo(0.15, 12)])
  for (const ring of [right, stem]) expect(ring).toContainEqual([0.1, 0.1])
})

test('A10-3 异厚 T 接只拦截真实台阶内的障碍，回拖可恢复', /** 薄墙背面留空，厚墙接点附近仍须检查碰撞 */ () => {
  const { store, level, prepare } = branchScene(true, 'T')
  const block = createBlockNode({ parentId: level, position: [1, 0, -0.115], size: [0.01, 1, 0.01] })
  expect(store.addNode(block).success).toBe(true)
  expect(prepare()('B', [0, -0.05]).status).toBe('clear')
  const corner = createBlockNode({ parentId: level, position: [-0.02, 0, -0.14], size: [0.01, 1, 0.01] })
  expect(store.addNode(corner).success).toBe(true)
  const validate = prepare()
  expect(validate('B', [0, -0.05])).toMatchObject({ status: 'conflict', nodeId: corner.id })
  expect(validate('B', [0, -0.01]).status).toBe('clear')
})

test('A10-3 三个方向无法归入两条轴时拒绝调厚', /** Y 形三臂不能作为两轴 T 点 */ () => {
  const { store, registry, wall, level } = scene()
  expect(store.addNodes([
    createWallNode({ parentId: level, start: [0, 0], end: [-2, 3], height: wall.height }),
    createWallNode({ parentId: level, start: [0, 0], end: [-2, -3], height: wall.height }),
  ]).success).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry)).toMatchObject({
    status: 'invalid', reason: expect.stringContaining('接缝'),
  })
})

test('A10-3 矩形对角线独立调厚，不能把转角锁定当作调厚限制', /** 两个三墙角共享一条对角线 */ () => {
  const { store, registry, wall, level } = closedScene([[0, 0], [6, 0], [6, 4], [0, 4]])
  const diagonal = createWallNode({ parentId: level, start: [0, 0], end: [6, 4], height: wall.height })
  expect(store.addNode(diagonal).success).toBe(true)
  const edit = createWallThicknessValidator(diagonal.id, store.getState(), registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.neighbors).toHaveLength(4)
  expect(edit.validate('A', [0, 0.05]).status).toBe('clear')
  expect(edit.validate('A', [0, 5]).status).toBe('invalid')
})

/** offset 指定下方矩形左墙的横坐标，正值内收，负值外凸 */
function doubleRectangle(offset: number) {
  const base = scene([Math.max(0, offset), 0], [4, 0])
  /** start 与 end 为同层等高直墙的正式端点 */
  function edge(start: FloorPlanPoint, end: FloorPlanPoint) {
    return createWallNode({ start, end, parentId: base.level, height: base.wall.height })
  }
  const top = edge([0, -3], [4, -3])
  const upper = edge([0, 0], [0, -3])
  const lower = edge([offset, 3], [offset, 0])
  const short = offset ? [edge([0, 0], [offset, 0])] : []
  const sides = [edge([4, -3], [4, 0]), top, upper, lower, edge([4, 0], [4, 3]), edge([4, 3], [offset, 3]), ...short]
  expect(base.store.addNodes(sides).success).toBe(true)
  return { ...base, top, upper, lower, short, sides }
}

test('A10-4 外墙调厚按起终点排列邻墙', /** 先建终点侧的 BD，起点邻墙仍为 AC */ () => {
  const { store, registry, top, upper } = doubleRectangle(0)
  const edit = createWallThicknessValidator(top.id, store.getState(), registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.neighbors?.[0]?.id).toBe(upper.id)
})

test('A10-4 双矩形整边共墙两侧各减 0.05 m，原墙轴与对边固定', /** CD 外拉 0.05 m 后两侧净深均为 2.75 m */ () => {
  const { prepare, wall, upper, lower, top } = doubleRectangle(0)
  const result = prepare()('A', [0, 0.05])
  if (result.status !== 'clear' || !result.footprints) throw new Error(result.status)
  expect(result.candidate).toEqual({ ...wall, thickness: expect.closeTo(0.3) })
  expect(result.footprints.has(top.id)).toBe(false)
  for (const side of [upper, lower]) {
    const selection = getWallSelection(side, result.footprints.get(side.id))!
    expect(selection.faces.map(/** face 按内外侧读数排序 */ (face) => face.length).sort()).toEqual([
      expect.closeTo(2.75, 10), expect.closeTo(3.1, 10),
    ])
  }
})

test('A10-4 齐平与内外错台逐边验收，短墙受阻后可回拖', /** 对照双矩形基准的七面或八面墙 */ () => {
  for (const offset of [0, -0.5, 0.5]) {
    const { store, registry, wall, sides, short } = doubleRectangle(offset)
    const walls = [wall, ...sides]
    for (const node of walls) {
      const before = store.getState()
      const edit = createWallThicknessValidator(node.id, before, registry)
      if (edit.status !== 'ready') throw new Error(edit.reason)
      const [x, z] = getWallGeometry(node)!.normal
      if (node === short[0]) expect(edit.validate('A', [4 * x, 4 * z]).status).toBe('invalid')
      const result = edit.validate('B', [-0.05 * x, -0.05 * z])
      if (result.status !== 'clear' || !result.footprints) throw new Error(result.status)
      expect(store.updateNode(node.id, { thickness: result.candidate.thickness })).toBe(true)
      const after = store.getState()
      const original = getFloorContext(before, registry).footprints
      const saved = getFloorContext(after, registry).footprints
      for (const side of walls) {
        if (side !== node) expect(after.nodes[side.id]).toBe(before.nodes[side.id])
        expect(result.footprints.get(side.id) ?? original.get(side.id)).toEqual(saved.get(side.id))
      }
      expect(store.undo()).toBe(true)
    }
  }
})

test('B6 直弧与双弧角固定有向弦和弓高，圆点与精确输入共用接缝', /** 四米弦与半米弓高的中心线半径为 4.25 m */ () => {
  for (const offset of [0, -0.25]) {
    const { wall, store, registry } = scene()
    const side = createWallNode({ ...wall, start: wall.end, end: [4, 3], curveOffset: offset })
    expect(store.addNode(side).success).toBe(true)
    expect(store.updateNode(wall.id, { curveOffset: 0.5 })).toBe(true)
    const before = store.getState()
    const edit = createWallThicknessValidator(wall.id, before, registry)
    if (edit.status !== 'ready' || !edit.validateValue) throw new Error('连接弧墙应可调厚')
    const result = edit.validateValue(0.3)
    if (result.status !== 'clear') throw new Error(result.status)
    expect(result.candidate).toEqual({ ...wall, thickness: 0.3, curveOffset: 0.5 })
    const band = result.footprints!.get(wall.id)!.arcBand!
    expect(band.midpoint).toEqual([2, -0.5])
    expect(band.radius - band.halfWidth).toBeCloseTo(4.1, 12)
    expect(band.radius + band.halfWidth).toBeCloseTo(4.4, 12)
    const delta = (0.3 - wall.thickness) / 2
    expect(edit.validate('A', [0, delta])).toEqual(result)
    expect(edit.validate('B', [0, -delta])).toEqual(result)
    expect(edit.validate('A', [1, 0]).status).toBe('unchanged')
    expect(edit.validateValue(8.5).status).toBe('invalid')
    expect(store.getState()).toBe(before)
    expect(store.updateNode(wall.id, { thickness: 0.3 })).toBe(true)
    expect(getFloorContext(store.getState(), registry).footprints).toEqual(result.footprints)
  }
})

test('B6 双弧加厚后外角撞物应拒绝，空弦不产生占用', /** 障碍落在两弧延伸区，回改后可恢复 */ () => {
  const { wall, store, registry, level } = scene()
  const side = createWallNode({ ...wall, start: wall.end, end: [4, 4], curveOffset: 0.5 })
  const block = createBlockNode({ parentId: level, position: [4.04, 0, -0.13], size: [0.01, 1, 0.01] })
  const empty = createBlockNode({ parentId: level, position: [2, 0, 0], size: [0.1, 1, 0.1] })
  expect(store.updateNode(wall.id, { curveOffset: 0.5 })).toBe(true)
  expect(store.addNodes([side, block, empty]).success).toBe(true)
  const before = store.getState()
  const edit = createWallThicknessValidator(wall.id, before, registry)
  if (edit.status !== 'ready' || !edit.validateValue) throw new Error('缺少弧墙厚度输入')
  expect(edit.validateValue(0.4)).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(edit.validate('B', [0, -0.1])).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(edit.validateValue(0.21).status).toBe('clear')
  expect(store.getState()).toBe(before)
})

test('B6 相对弧墙调厚不能耗尽净空', /** 两条对弧各向内 0.3 m，间距 0.9 m，另一面墙厚 0.2 m */ () => {
  const { wall, store, registry } = scene()
  const left = createWallNode({ ...wall, end: [0, 0.9] })
  const right = createWallNode({ ...wall, start: wall.end, end: [4, 0.9] })
  const back = createWallNode({ ...wall, start: right.end, end: left.end, curveOffset: -0.3 })
  expect(store.updateNode(wall.id, { curveOffset: -0.3 })).toBe(true)
  expect(store.addNodes([left, right, back]).success).toBe(true)
  const before = store.getState()
  const edit = createWallThicknessValidator(wall.id, before, registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validateValue(0.39).status).toBe('clear')
  expect(edit.validateValue(0.4).status).toBe('invalid')
  expect(edit.validateValue(0.41).status).toBe('invalid')
  expect(store.getState()).toBe(before)
})

test('B6 斜接闭环在采样点之间相切也要拒绝调厚', /** 首墙厚 0.3 m 时外半径 4.4 m，分别贴住对面直墙和弧墙 */ () => {
  for (const [leftZ, rightZ, offset] of [
    [0.4125, 1.3125, 0],
    [1.406027191179725, 1.106027191179725, -0.5],
  ] as const) {
    const { wall, store, registry } = scene()
    const left = createWallNode({ ...wall, end: [0, leftZ] })
    const right = createWallNode({ ...wall, start: wall.end, end: [4, rightZ] })
    const back = createWallNode({ ...wall, start: right.end, end: left.end, curveOffset: offset })
    expect(store.updateNode(wall.id, { curveOffset: -0.5 })).toBe(true)
    expect(store.addNodes([left, right, back]).success).toBe(true)
    const before = store.getState()
    const edit = createWallThicknessValidator(wall.id, before, registry)
    if (edit.status !== 'ready') throw new Error(edit.reason)
    expect(edit.validateValue(0.299).status).toBe('clear')
    /* 对边净空分别为 50 nm 和 5 nm，只有前者超过接点容差 */
    expect(edit.validateValue(0.2999999).status).toBe('clear')
    for (const thickness of [0.29999999, 0.3, 0.300001]) {
      expect(edit.validateValue(thickness).status).toBe('invalid')
      expect(store.updateNode(wall.id, { thickness })).toBe(false)
      expect(store.getState()).toBe(before)
    }
  }
})

test('A10-6 斜墙直接使用目标厚度，不经过方向或位移反算', /** 原墙带有饰面和扩展字段 */ () => {
  const { store, registry, wall } = scene([3, 4], [0, 0])
  const before = store.getState()
  const edit = createWallThicknessValidator(wall.id, before, registry)
  if (edit.status !== 'ready' || !edit.validateValue) throw new Error('缺少直墙精确输入')
  for (const value of [0, -0.2, NaN, Infinity, -Infinity, 1e40, 1e-50])
    expect(edit.validateValue(value).status).toBe('invalid')
  expect(edit.validateValue(wall.thickness).status).toBe('unchanged')
  for (const thickness of [0.237, 0.0987654321]) {
    expect(edit.validateValue(thickness)).toMatchObject({
      status: 'clear', candidate: { ...wall, thickness },
    })
  }
  expect(store.getState()).toBe(before)
})

test('A10-6 数值和圆点共同拒绝台阶处穿透，回改后接缝一致', /** 障碍位于左段背面的新增占地内 */ () => {
  const { store, registry, wall, level } = branchScene(true, 'T')
  const block = createBlockNode({ parentId: level, position: [-0.02, 0, -0.14], size: [0.01, 1, 0.01] })
  expect(store.addNode(block).success).toBe(true)
  const edit = createWallThicknessValidator(wall.id, store.getState(), registry)
  if (edit.status !== 'ready' || !edit.validateValue) throw new Error('缺少连接墙精确输入')
  expect(edit.validateValue(0.3)).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(edit.validate('B', [0, -0.05])).toMatchObject({ status: 'conflict', nodeId: block.id })
  const valid = edit.validateValue(0.237)
  expect(valid.status).toBe('clear')
  expect(valid).toEqual(edit.validate('B', [0, -(0.237 - 0.2) / 2]))
})

test('斜墙反向存储时 A/B 交换，沿同一物理法向外拉结果相同', /** 3-4-5 直墙单位法向为 [-0.8, 0.6] */ () => {
  const forward = scene([0, 0], [3, 4]).prepare()
  const reverse = scene([3, 4], [0, 0]).prepare()
  const delta = [-0.04, 0.03] as const
  for (const result of [forward('A', delta), reverse('B', delta)]) {
    expect(result).toMatchObject({
      status: 'clear',
      candidate: { thickness: expect.closeTo(0.3, 12) },
    })
  }
  expect(forward('B', delta)).toMatchObject({
    status: 'clear',
    candidate: { thickness: expect.closeTo(0.1, 12) },
  })
})

test('斜墙纯切向位移不因投影舍入产生调厚候选', /** 归一化后的两项乘积相消 */ () => {
  expect(scene([0, 0], [3, 4]).prepare()('A', [3, 4]).status).toBe('unchanged')
})

test('斜墙内收到中心线时拒绝舍入残留的近零厚度', /** 45 度墙沿法向内收半厚 */ () => {
  const validate = scene([0, 0], [1, 1]).prepare()
  const offset = 0.1 / Math.SQRT2
  expect(validate('A', [offset, -offset]).status).toBe('invalid')
})

test('轴向墙直接使用法向分量，不把很小的正厚度截成零', /** 无斜向投影误差 */ () => {
  const result = scene().prepare()('A', [0, -0.09999999999999998])
  expect(result.status).toBe('clear')
})

test('极薄斜墙切向移动时仍返回未变化', /** 投影误差上界可能超过原厚 */ () => {
  const { store, wall, prepare } = scene([0, 0], [1, 1])
  expect(store.updateNode(wall.id, { thickness: 1e-16 })).toBe(true)
  expect(prepare()('A', [1, 1]).status).toBe('unchanged')
})

test('调厚检查两侧，排除自身、异层和上方，贴面允许而穿入 1 cm 拒绝', /** 从 A 面外拉，障碍放在 B 面 */ () => {
  const { store, level, upper, prepare } = scene()
  const obstacle = createBlockNode({ parentId: level, position: [2, 0, -0.65] })
  expect(
    store.addNodes([
      createBlockNode({ parentId: upper, position: [2, 0, 0] }),
      createBlockNode({ parentId: level, position: [2, 2.7, 0] }),
      obstacle,
    ]).success,
  ).toBe(true)
  const snapshot = store.getState()
  const validate = prepare()
  expect(validate('A', [0, 0.05]).status).toBe('clear')
  expect(validate('A', [0, 0.06])).toMatchObject({
    status: 'conflict',
    nodeId: obstacle.id,
    candidate: { thickness: expect.closeTo(0.32, 12) },
  })
  expect(store.getState()).toBe(snapshot)
})

test('按新快照重新判定异高 T 接，不允许沿用独立墙资格', /** 保留原墙 ID，只有邻墙发生变化 */ () => {
  const { store, wall, level, registry, prepare } = scene()
  expect(prepare()('A', [0, 0.05]).status).toBe('clear')
  const branch = createWallNode({ parentId: level, start: [2, 0], end: [2, 2], height: 1 })
  expect(store.addNode(branch).success).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry)).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('连接墙'),
  })
  expect(createWallThicknessValidator(level, store.getState(), registry).status).toBe('invalid')
})

test('邻墙的接角伸入候选范围时也阻止调厚', /** 两条平端墙都在目标外，仅外角进入墙带 */ () => {
  const { store, level, prepare } = scene()
  const start = [4.05, 0.25] as const
  expect(
    store.addNodes([
      createWallNode({ parentId: level, start, end: [6, 0.25], height: 3 }),
      createWallNode({ parentId: level, start, end: [4.05, 2], height: 3 }),
    ]).success,
  ).toBe(true)
  const validate = prepare()
  expect(validate('A', [0, 0.05]).status).toBe('clear')
  expect(validate('A', [0, 0.06]).status).toBe('conflict')
})

test('无连接但有挂载的墙不开放调厚', /** 模拟通过注册表接入的墙下直属构件 */ () => {
  const { store, registry, wall } = scene()
  registry.register({ type: 'fixture', schema: BaseNodeSchema })
  expect(store.addNode({ id: 'fixture-1', type: 'fixture', parentId: wall.id }).success).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry)).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('挂载'),
  })
})

test('拖动起点可转向并越过固定端，回原位不产生修改', /** 保留旧墙高度、身份和扩展字段 */ () => {
  const { store, registry, wall } = scene([0, 0], [3, 4])
  const snapshot = store.getState()
  const edit = createWallEndpointValidator(wall.id, 'start', snapshot, registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate([3, 0])).toMatchObject({
    status: 'clear',
    candidate: { ...wall, start: [3, 0] },
  })
  expect(edit.validate(wall.end).status).toBe('invalid')
  expect(edit.validate([6, 8])).toMatchObject({
    status: 'clear',
    candidate: { ...wall, start: [6, 8] },
  })
  expect(edit.validate(wall.start).status).toBe('unchanged')
  expect(store.getState()).toBe(snapshot)
})

test('拖动终点按新墙带检查同层障碍', /** 贴面允许，穿入一厘米拒绝 */ () => {
  const { store, registry, wall, level, upper } = scene()
  const obstacle = createBlockNode({ parentId: level, position: [6, 0, 0] })
  expect(
    store.addNodes([obstacle, createBlockNode({ parentId: upper, position: [5, 0, 0] })]).success,
  ).toBe(true)
  const edit = createWallEndpointValidator(wall.id, 'end', store.getState(), registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate([5.5, 0])).toMatchObject({
    status: 'clear',
    candidate: { ...wall, end: [5.5, 0] },
  })
  expect(edit.validate([5.51, 0])).toMatchObject({ status: 'conflict', nodeId: obstacle.id })
})

test('端点编辑拒绝新接点和已有连接墙', /** 共线首尾相接时没有面积重叠 */ () => {
  const { store, registry, wall, level } = scene()
  const neighbor = createWallNode({ parentId: level, start: [6, 0], end: [8, 0], height: 3 })
  expect(store.addNode(neighbor).success).toBe(true)
  const edit = createWallEndpointValidator(wall.id, 'end', store.getState(), registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate([6, 0])).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('接点'),
  })
  expect(store.updateNode(neighbor.id, { start: [4, 0] })).toBe(true)
  expect(createWallEndpointValidator(wall.id, 'end', store.getState(), registry)).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('连接墙'),
  })
})
