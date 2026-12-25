/** 验证独立墙与连接直墙调厚、平移和端点编辑，候选与同层占用复核不发布文档 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import { createSceneStore, type FloorPlanPoint, NodeRegistry } from '@gl/core'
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

test('A10-1 新接角受阻可以回拖，不开放闭环或共线续墙', /** 障碍只进入主墙中心线端点之外的外角 */ () => {
  const { store, wall, level, registry, prepare } = scene()
  const side = createWallNode({ parentId: level, start: [4, 0], end: [4, 3], height: wall.height })
  const block = createBlockNode({ parentId: level, position: [4.08, 0, -0.14], size: [0.02, 1, 0.02] })
  expect(store.addNodes([side, block]).success).toBe(true)
  const validate = prepare()
  expect(validate('A', [0, 0.05])).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(validate('A', [0, 0.02]).status).toBe('clear')
  expect(store.updateNode(side.id, { end: [6, 0] })).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry).status).toBe('invalid')
  /* 接角器已把近乎共线的等厚墙识别为续段，不能显示无法使用的调厚圆点 */
  expect(store.updateNode(side.id, { end: [7, 1e-11] })).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry).status).toBe('invalid')
  expect(store.updateNode(side.id, { end: [4, 3] })).toBe(true)
  expect(store.addNode(createWallNode({ parentId: level, start: [4, 3], end: [0, 0], height: wall.height })).success).toBe(true)
  expect(createWallThicknessValidator(wall.id, store.getState(), registry).status).toBe('invalid')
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
