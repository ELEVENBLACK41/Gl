/** 以真实墙体预览、编辑命令和 v3 文档复验直弧房间的联动与拒绝路径 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  createWallMoveValidator,
  createWallNode,
  createWallPolygonValidator,
  createWallThicknessValidator,
  getRoomFloorPlans,
  getRoomMeasurements,
  planRoomAdditions,
  planWallMerge,
  prepareRoomMerge,
  prepareRoomOpening,
  prepareWallCornerMove,
  prepareWallJointMove,
  type RoomNode,
  roomDefinition,
} from '@gl/architecture'
import { roomDisplay } from '@gl/architecture/render'
import { getFloorContext, type FloorPlanPoint } from '@gl/core'
import { blockDefinition, createBlockNode, createDefaultScene, levelDefinition } from '@gl/nodes'
import { expect, test, vi } from 'vitest'
import { rectangleTool, wallTool } from '../src/lib/drawing-tools'
import { createEditorOperations } from '../src/lib/editor-operations'
import { loadSceneDocument, openSceneFile, serializeSceneFile } from '../src/lib/scene-file'
import { createEditorSceneRegistry } from '../src/lib/scene-registry'

/** mode 选择已认领房间、旧档闭环或待移入缺口的独立墙。CB 与环向相反 */
function fixture(mode: 'room' | 'legacy' | 'gap' = 'room') {
  const registry = createEditorSceneRegistry()
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const document = scene.data
  const levels = Object.values(document.nodes).filter(
    /** node 来自两层默认场景 */ (node) => node.type === levelDefinition.type,
  )
  const level = levels[0]!.id
  const selection = { level }
  /** id 固定测试身份，start、end 保持有向中心线 */
  function wall(id: string, start: FloorPlanPoint, end: FloorPlanPoint) {
    return { ...createWallNode({ parentId: level, height: 4, start, end }), id }
  }
  const x = mode === 'gap' ? -1 : 0
  const walls = [
    wall('AB', [0, 0], [6, 0]),
    wall('CB', [6, 4], [6, 0]),
    wall('CD', [6, 4], [0, 4]),
    { ...wall('DA', [x, 4], [x, 0]), finish: 'lime' },
  ]
  for (const node of walls) document.nodes[node.id] = node
  const room: RoomNode = {
    id: 'living',
    parentId: level,
    type: roomDefinition.type,
    name: '客厅',
    number: 16,
    enclosureStatus: 'enclosed',
    floor: { elevation: 0, finish: 'oak' },
    ceiling: { height: 4, finish: 'plaster' },
    edges: [
      { edgeId: 'east', spans: [{ wallId: 'CB', from: 4, to: 0 }] },
      { edgeId: 'north', spans: [{ wallId: 'CD', from: 0, to: 6 }] },
      { edgeId: 'west', spans: [{ wallId: 'DA', from: 0, to: 4 }] },
      { edgeId: 'south', spans: [{ wallId: 'AB', from: 0, to: 6 }] },
    ],
  }
  if (mode === 'room') document.nodes.living = { ...room, extra: { source: 'test' } }
  const store = loadSceneDocument(
    mode === 'legacy' ? { ...document, schemaVersion: 2 } : document,
    registry,
  )
  const operations = createEditorOperations(
    store,
    registry,
    /** 随时读取活动层 */ () => selection.level,
  )
  const publish = vi.fn()
  store.subscribe(publish)
  /** 按类型读取当前楼层的正式房间 */
  function rooms() {
    return Object.values(store.getState().nodes).filter(
      /** node 为当前冻结快照中的节点 */ (node) =>
        node.type === roomDefinition.type && node.parentId === level,
    )
  }
  return {
    store,
    operations,
    registry,
    rooms,
    room,
    level,
    wall,
    publish,
    selection,
    upper: levels[1]!.id,
  }
}

test('M5-2c 推墙保留反向区间、环首、边 ID 和饰面，调厚只改墙', /** 两次操作分别验收净区与历史 */ () => {
  const { store, operations, registry, room, publish } = fixture()
  const before = store.getState()
  const push = prepareWallCornerMove('AB', before, registry)
  if (push.status !== 'ready') throw new Error(push.reason)
  expect(push.validate(-1)).toMatchObject({ status: 'clear', roomArea: expect.closeTo(27.84, 9) })
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitWallCornerMove(before, 'AB', -1)).toBe(true)
  expect(publish).toHaveBeenCalledTimes(1)
  const moved = store.getState()
  room.edges[0]!.spans[0]!.from = 5
  room.edges[2]!.spans[0]!.to = 5
  expect(moved.nodes.living).toEqual({ ...room, extra: { source: 'test' } })
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(moved)
  expect(openSceneFile(serializeSceneFile(moved), registry).getState()).toEqual(moved)
  expect(store.undo()).toBe(true)
  const thickness = createWallThicknessValidator('AB', before, registry)
  if (thickness.status !== 'ready') throw new Error(thickness.reason)
  expect(thickness.validateValue(0.3)).toMatchObject({
    status: 'clear',
    roomArea: expect.closeTo(21.75, 9),
  })
  expect(thickness.validate('A', [0, 0.05])).toMatchObject({
    status: 'clear',
    roomArea: expect.closeTo(21.75, 9),
  })
  publish.mockClear()
  expect(operations.commitWallThickness(before, 'AB', 0.3)).toBe(true)
  const thicker = store.getState()
  expect(publish).toHaveBeenCalledTimes(1)
  expect(thicker.nodes.living).toBe(before.nodes.living)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(thicker)
})

test('M5-2c 局部推墙与整层复核一致，越过孤墙不能留下可提交的预览', /** 从同一快照向外推不同距离 */ () => {
  const { store, registry, operations, wall, publish } = fixture()
  expect(
    store.addNodes([wall('far', [10, 0], [16, 0]), wall('inner', [1, -2], [3, -2])]).success,
  ).toBe(true)
  publish.mockClear()
  const before = store.getState()
  const edit = prepareWallCornerMove('AB', before, registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate(-1)).toMatchObject({ status: 'clear', roomArea: expect.closeTo(27.84, 9) })
  expect(edit.validate(-3).status).toBe('invalid')
  expect(operations.commitWallCornerMove(before, 'AB', -3)).toBe(false)
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitWallCornerMove(before, 'AB', -1)).toBe(true)
  expect(store.getState().nodes.inner).toBe(before.nodes.inner)
  expect(store.getState().nodes.far).toBe(before.nodes.far)
})

test('M5-2c 同墙两条逻辑边随伸缩保留固定端距离，越过分界拒绝', /** DA 的起点固定，保留距起点两米的分界 */ () => {
  const { room, store, operations, registry } = fixture('legacy')
  room.edges[2]!.spans[0]!.to = 2
  room.edges.splice(3, 0, { edgeId: 'second', spans: [{ wallId: 'DA', from: 2, to: 4 }] })
  expect(store.addNode(room).success).toBe(true)
  const before = store.getState()
  const edit = prepareWallCornerMove('AB', before, registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate(2.5).status).toBe('invalid')
  expect(operations.commitWallCornerMove(before, 'AB', 2.5)).toBe(false)
  expect(operations.commitWallCornerMove(before, 'AB', -1)).toBe(true)
  const updated = store.getState().nodes.living as RoomNode
  expect(updated.edges[2]).toEqual(room.edges[2])
  expect(updated.edges[3]).toEqual({ edgeId: 'second', spans: [{ wallId: 'DA', from: 2, to: 5 }] })
})

test('M5-2c 旧档推墙、调厚不认领旧环，自由墙仍可编辑', /** 原有 v2 墙网不因边长变化被视为新闭环 */ () => {
  const { store, operations, rooms } = fixture('legacy')
  expect(operations.commitWallCornerMove(store.getState(), 'AB', -1)).toBe(true)
  expect(operations.commitWallThickness(store.getState(), 'AB', 0.3)).toBe(true)
  expect(operations.commitWallJointMove(store.getState(), 'AB', 'start', [0.5, -1])).toBe(true)
  expect(rooms()).toEqual([])
})

test('M5-2c 独立旧墙移到缺口，手柄与菜单共用接角校验，重做不重建', /** 原件本身没有新增 ID */ () => {
  const { store, operations, registry, level, rooms, publish, selection, upper, wall } =
    fixture('gap')
  const old = [
    wall('EF', [10, 0], [16, 0]),
    wall('FG', [16, 0], [16, 4]),
    wall('GH', [16, 4], [10, 4]),
    wall('HE', [10, 4], [10, 0]),
  ]
  const reserved = planRoomAdditions(level, 4, [], old)[0]!
  expect(
    store.addNodes([...old, { ...reserved, enclosureStatus: 'open', edges: [] }]).success,
  ).toBe(true)
  publish.mockClear()
  const before = store.getState()
  const move = createWallMoveValidator('DA', before, registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.constrain(1).result).toMatchObject({
    status: 'clear',
    roomArea: expect.closeTo(22.04, 9),
  })
  const command = operations.prepareWallMove(before, 'DA')!
  const preview = command.evaluateMove([0, 2])
  expect(preview.result.status).toBe('clear')
  expect(publish).not.toHaveBeenCalled()
  selection.level = upper
  expect(command.commit(preview.candidate)).toBeTruthy()
  selection.level = level
  expect(command.commit(preview.candidate)).toBeNull()
  expect(command.commit(preview.candidate)).toBeTruthy()
  const after = store.getState()
  expect(publish).toHaveBeenCalledTimes(1)
  expect(after.nodes.DA).toMatchObject({ id: 'DA', start: [0, 4], end: [0, 0], finish: 'lime' })
  expect(rooms()).toHaveLength(2)
  const created = rooms().find(/** 旧失围房间继续占号 */ (node) => node.id !== reserved.id)!
  expect(created).toMatchObject({ number: 2, enclosureStatus: 'enclosed', ceiling: { height: 4 } })
  expect(JSON.stringify(created.edges)).toContain('"DA"')
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(after)
  expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
})

test('M5-2c 菜单移动优先吸附两端，不能让墙面停在端盖外侧', /** 墙心离缺口半个墙厚，复验预览和正式斜接 */ () => {
  const { store, operations, registry, rooms, publish } = fixture('gap')
  const before = store.getState()
  const move = operations.prepareWallMove(before, 'DA')!
  const preview = move.evaluateMove([-0.1, 2.03], 'snap')
  expect(preview.candidate.position).toEqual([0, 0, 2])
  expect(preview.result.status).toBe('clear')
  expect(preview.related).toHaveLength(2)
  expect(move.evaluateMove([-0.06, 2], 'snap').related).toBe(preview.related)
  /* 指针本身略远，普通对齐线仍会把左墙贴到端盖，必须复核对齐后的候选 */
  expect(move.evaluateMove([-0.17, 2.03], 'snap').candidate.position).toEqual([0, 0, 2])
  expect(move.evaluateMove([-0.5, 2], 'snap').related).toBeUndefined()
  const final = move.evaluateMove([-0.1, 2], 'snap')
  expect(publish).not.toHaveBeenCalled()
  expect(move.commit(final.candidate)).toBeNull()
  expect(publish).toHaveBeenCalledTimes(1)
  expect(rooms()).toHaveLength(1)
  const { footprints } = getFloorContext(store.getState(), registry)
  const left = footprints.get('DA')!
  for (const [id, inner, outer] of [
    ['AB', [0.1, 0.1], [-0.1, -0.1]],
    ['CD', [0.1, 3.9], [-0.1, 4.1]],
  ] as const) {
    for (const point of [inner, outer]) {
      expect(left.outer).toContainEqual(point)
      expect(footprints.get(id)!.outer).toContainEqual(point)
    }
    const neighbor = preview.related!.find(
      /** side 按承接墙 ID 对照正式轮廓 */ (side) => side.node.id === id,
    )
    expect(neighbor?.footprint).toEqual(footprints.get(id))
  }
  expect(preview.result).toMatchObject({ volume: { footprint: left } })
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(getFloorContext(store.getState(), registry).footprints.get('DA')).toEqual(left)
})

test('M5-2c 移动已贴住端盖的墙，原始取点优先于半米网格，关闭吸附时保留落点', /** 缺口中点 Z 为 1.75 */ () => {
  const { store, operations, wall, rooms } = fixture('gap')
  expect(
    store.applyNodeChanges(
      [],
      [
        wall('DA', [-0.1, 3.5], [-0.1, 0]),
        wall('CD', [6, 3.5], [0, 3.5]),
        wall('CB', [6, 3.5], [6, 0]),
      ],
    ).success,
  ).toBe(true)
  const move = operations.prepareWallMove(store.getState(), 'DA')!
  const off = move.evaluateMove([-0.1, 1.75], 'reference', null)
  expect(off.candidate.position).toEqual([-0.1, 0, 1.75])
  expect(off.related).toBeUndefined()
  const grid = move.evaluateMove([0, 2], 'reference', [-0.09, 1.76])
  expect(grid.candidate.position).toEqual([0, 0, 1.75])
  expect(move.commit(grid.candidate)).toBeNull()
  expect(rooms()).toHaveLength(1)
})

test('M5-2c 菜单吸附不能为了封闭缺口拉长或旋转墙', /** 一端或两端都在附近，但无法用同一位移对齐 */ () => {
  for (const start of [
    [-1, 3.95],
    [-1.05, 4],
    [-1, 3],
  ] as const) {
    const { store, operations, wall, rooms } = fixture('gap')
    expect(store.applyNodeChanges([], [wall('DA', start, [-1, 0])]).success).toBe(true)
    const move = operations.prepareWallMove(store.getState(), 'DA')!
    const preview = move.evaluateMove([-0.1, 2], 'snap')
    expect(preview.related).toBeUndefined()
    if (preview.result.status === 'clear') expect(move.commit(preview.candidate)).toBeNull()
    expect(rooms()).toHaveLength(0)
  }
})

test('M5-2c 移入缺口不能越过中途障碍或穿透接角处的 Block', /** 分别验证扫掠与目标墙带 */ () => {
  for (const [x, z] of [
    [-0.5, 2],
    [-0.05, -0.05],
  ] as const) {
    const { store, operations, level, rooms } = fixture('gap')
    const block = createBlockNode({ parentId: level, position: [x, 0, z], size: [0.02, 1, 0.02] })
    expect(store.addNode(block).success).toBe(true)
    const before = store.getState()
    const command = operations.prepareWallMove(before, 'DA')!
    const preview = command.evaluateMove([0, 2])
    expect(preview.result.status).not.toBe('clear')
    expect(command.commit(preview.candidate)).toBeTruthy()
    expect(store.getState()).toBe(before)
    expect(rooms()).toEqual([])
  }
})

test('M5-2c 闭合只允许进入目标端盖，斜穿承接墙墙身仍应被挡住', /** 从 CD 的外侧斜向穿过墙身 */ () => {
  const { store, operations, wall, publish } = fixture('gap')
  expect(store.applyNodeChanges([], [wall('DA', [2, 9], [2, 5])]).success).toBe(true)
  const before = store.getState()
  publish.mockClear()
  const move = operations.prepareWallMove(before, 'DA')!
  const target = move.evaluateMove([0, 2])
  expect(target.result.status).not.toBe('clear')
  expect(move.commit(target.candidate)).toBeTruthy()
  expect(operations.commitWallMove(before, 'DA', [0, 2])).toBe(false)
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()
})

test('M5-2c 小数坐标补墙沿用真实墙端，消除平移运算的舍入误差', /** -0.9 加一米不能精确还原 0.1 */ () => {
  const { store, operations, rooms, wall } = fixture('gap')
  expect(
    store.applyNodeChanges(
      [],
      [
        wall('AB', [0.1, 0], [6, 0]),
        wall('CD', [6, 4], [0.1, 4]),
        wall('DA', [-0.9, 4], [-0.9, 0]),
      ],
    ).success,
  ).toBe(true)
  expect(operations.commitWallMove(store.getState(), 'DA', 1)).toBe(true)
  expect(store.getState().nodes.DA).toMatchObject({ start: [0.1, 4], end: [0.1, 0] })
  expect(rooms()).toHaveLength(1)
})

test('M5-2c 旧档未写入逻辑边的室内支墙也不能预览改弯', /** 支墙参与净区扣减 */ () => {
  const { store, operations, wall } = fixture()
  expect(store.addNode(wall('spur', [3, 0], [3, 2])).success).toBe(true)
  const before = store.getState()
  expect(operations.prepareWallCurve(before, 'spur')).toBeUndefined()
  expect(operations.commitWallCurve(before, 'spur', 0.1)).toBe(false)
  expect(store.getState()).toBe(before)
})

test.each([1, -1])('M5-4b 弓高 %s 弯曲、同圆切割合并、重开和拉直保留房间身份',
  /** rise 指定正反弯曲，改弯与区间迁移只能发布一步 */
  (rise) => {
    const { store, operations, room, registry, publish } = fixture()
    const before = store.getState()
    const length = 10 * Math.asin(0.6)
    const preview = operations.prepareWallCurve(before, 'AB')!.shape.numeric.evaluate(rise)
    expect(preview.result.status).toBe('clear')
    expect(publish).not.toHaveBeenCalled()
    expect(operations.commitWallCurve(before, 'AB', rise)).toBe(true)
    expect(publish).toHaveBeenCalledTimes(1)
    const curved = store.getState()
    const original = curved.nodes.living as RoomNode
    expect(original.edges[3]!.spans[0]!.to).toBeCloseTo(length, 10)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
    expect(store.redo()).toBe(true)
    const split = operations.prepareSplit(curved, 'AB')!
    expect(split.commit({ ...split.node, cuts: [length * 0.4] })).toBeNull()
    const cut = store.getState()
    const edge = (cut.nodes.living as RoomNode).edges[3]!
    expect(edge.edgeId).toBe('south')
    expect(edge.spans).toHaveLength(2)
    expect(edge.spans[1]!.to).toBeCloseTo(length * 0.6, 10)
    expect(openSceneFile(serializeSceneFile(cut), registry).getState()).toEqual(cut)
    expect(operations.commitWallMerge(cut, ['AB', edge.spans[1]!.wallId])).toBeNull()
    const merged = store.getState()
    expect((merged.nodes.living as RoomNode).edges[3]!.spans).toHaveLength(1)
    expect(operations.commitWallCurve(merged, 'AB', 0)).toBe(true)
    expect(store.getState().nodes.living).toMatchObject(room)
  },
)

test('M5-4b 弧身接入短支墙，保留原逻辑边并扣减净区', /** 起点是向外弯曲的中心弧中点 */ () => {
  const { store, operations, level, rooms } = fixture()
  expect(operations.commitWallCurve(store.getState(), 'AB', 1)).toBe(true)
  const before = store.getState()
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, -1], [3, 1])).toBeNull()
  const after = store.getState()
  expect(rooms()).toHaveLength(1)
  const edge = (after.nodes.living as RoomNode).edges[3]!
  expect(edge.edgeId).toBe('south')
  expect(edge.spans).toHaveLength(2)
  const oldArea = getRoomMeasurements(Object.values(before.nodes)).get('living')!.area
  const area = getRoomMeasurements(Object.values(after.nodes)).get('living')!.area
  expect(oldArea - area).toBeCloseTo(0.38, 2)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
})

test.each([1, -1])('M5-4b 弓高 %s 外侧接入只触及背角，净区不扣支墙', /** rise 决定接点的 Z 坐标 */ (rise) => {
  const { store, operations, level, rooms } = fixture()
  expect(operations.commitWallCurve(store.getState(), 'AB', rise)).toBe(true)
  const before = getRoomMeasurements(Object.values(store.getState().nodes)).get('living')!
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, -rise - 1], [3, -rise])).toBeNull()
  const after = getRoomMeasurements(Object.values(store.getState().nodes)).get('living')!
  expect(rooms()).toHaveLength(1)
  expect(Math.abs(after.area - before.area)).toBeLessThan(0.0035)
  expect(after.boundary.spans).toHaveLength(5)
})

test('M5-4b 旧档已有三面墙，末笔直墙接到弧端才建房', /** 闭合前没有 Room，新墙不应重复原弧 */ () => {
  const { store, operations, level, rooms, wall } = fixture('legacy')
  const arc = { ...wall('arc', [10, 0], [16, 0]), curveOffset: 1 }
  expect(store.addNodes([arc, wall('right', [16, 0], [16, 4]), wall('back', [16, 4], [10, 4])]).success).toBe(true)
  expect(operations.commitTwoPointDrawing(wallTool, level, [10, 4], [10, 0])).toBeNull()
  expect(rooms()).toHaveLength(1)
  expect((rooms()[0] as RoomNode).edges[0]!.spans[0]!.to).toBeCloseTo(10 * Math.asin(0.6), 10)
})

test('M5-4b 从独立弧端起笔，Polygon 依次取点后借弧闭合', /** 开放折线不提前结束，不能把空弦当成一段围护 */ () => {
  const { store, operations, level, rooms, wall, registry } = fixture('legacy')
  const arc = { ...wall('arc', [10, 0], [16, 0]), curveOffset: 1 }
  expect(store.addNode(arc).success).toBe(true)
  const { footprints, nodesByLevel } = getFloorContext(store.getState(), registry)
  const validate = createWallPolygonValidator(nodesByLevel.get(level)!, level, {
    height: 4, registry, footprints, nodesByLevel,
  })
  const points = [[10, 0], [10, 4], [16, 4]] as const
  expect(validate([points[0]], [13, -1]).kind).toBe('invalid')
  expect(validate([points[0]], [17, 0]).kind).toBe('invalid')
  expect(validate([points[0]], points[1]).kind).toBe('append')
  expect(validate(points.slice(0, 2), points[2]).kind).toBe('append')
  expect(operations.commitPolygon(level, points, [16, 0])).toBeNull()
  expect(rooms()).toHaveLength(1)
  expect(getRoomMeasurements(Object.values(store.getState().nodes)).get(rooms()[0]!.id)!.area).toBeCloseTo(26.08, 2)
})

test.each([3, 6])('M5-4b 混合围合的对边仍可接入直臂，落点 Z 为 %s', /** z 区分室内扣减和室外续墙 */ (z) => {
  const { store, operations, level } = fixture()
  expect(operations.commitWallCurve(store.getState(), 'AB', 1)).toBe(true)
  const before = getRoomMeasurements(Object.values(store.getState().nodes)).get('living')!
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, 4], [3, z])).toBeNull()
  const after = getRoomMeasurements(Object.values(store.getState().nodes)).get('living')!
  expect(before.area - after.area).toBeCloseTo(z === 3 ? 0.18 : 0, 2)
})

test('M5-4b 反向共墙弯曲时同步更新两侧，篡改为弦长的文件拒绝重开', /** CB 从下往上，原房间沿反向区间行进 */ () => {
  const { store, operations, level, rooms, registry } = fixture()
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [6, 0], [10, 4])).toBeNull()
  const before = store.getState()
  expect(operations.commitWallCurve(before, 'CB', -0.5)).toBe(true)
  const after = store.getState()
  const spans = rooms().map(/** 两间房应认领同一原墙的相反两侧 */ (room) =>
    (room as RoomNode).edges.flatMap(/** 保留每段方向 */ (edge) => edge.spans)
      .find(/** 共享墙 ID 不变 */ (span) => span.wallId === 'CB')!)
  expect(spans).toHaveLength(2)
  expect(spans[0]!.from).toBeGreaterThan(4)
  expect(spans[0]!.from).toBe(spans[1]!.to)
  expect(spans[0]!.to).toBe(spans[1]!.from)
  const data = JSON.parse(serializeSceneFile(after))
  data.nodes.living.edges[0].spans[0].from = 4
  expect(/** 不能依靠字段解析放行错误弧长 */ () => openSceneFile(JSON.stringify(data), registry)).toThrow()
  expect(operations.commitWallCurve(after, 'CB', 0)).toBe(true)
  expect(store.getState().nodes.living).toEqual(before.nodes.living)
})

test('M5-2c 已认领矩形拒绝拖斜、过度弯曲和室内孤墙，失败保留重做', /** 对照相同快照的预览和确认 */ () => {
  const { store, registry, operations, level, publish } = fixture()
  expect(operations.commitWallThickness(store.getState(), 'AB', 0.3)).toBe(true)
  expect(store.undo()).toBe(true)
  publish.mockClear()
  const before = store.getState()
  const history = store.getHistoryState()
  const joint = prepareWallJointMove('AB', 'start', before, registry)
  expect(joint?.validate([0.5, 0]).status).not.toBe('clear')
  expect(operations.commitWallJointMove(before, 'AB', 'start', [0.5, 0])).toBe(false)
  expect(operations.prepareWallCurve(before, 'AB')!.shape.numeric.evaluate(3.1).result.status).toBe('invalid')
  expect(operations.commitWallCurve(before, 'AB', 3.1)).toBe(false)
  const validate = createWallPolygonValidator(Object.values(before.nodes), level, {
    registry,
    height: 4,
    nodesByLevel: getFloorContext(before, registry).nodesByLevel,
  })
  for (const [a, b] of [
    [
      [1, 1],
      [2, 1],
    ],
  ] as const) {
    expect(validate([a], b, 'line').kind).toBe('invalid')
    expect(operations.commitTwoPointDrawing(wallTool, level, a, b)).toBeTruthy()
  }
  expect(store.getState()).toBe(before)
  expect(store.getHistoryState()).toBe(history)
  expect(publish).not.toHaveBeenCalled()
  expect(store.redo()).toBe(true)
})

test('M5-2c 已认领的错台不能自动收段，无引用时沿用 S3', /** EG 回齐时会移除连接段 GD */ () => {
  const { store, operations, registry, room, wall, publish } = fixture('legacy')
  const added = [
    wall('CF', [6, 4], [6, 7]),
    wall('FE', [6, 7], [-0.5, 7]),
    wall('EG', [-0.5, 7], [-0.5, 4]),
    wall('GD', [-0.5, 4], [0, 4]),
  ]
  expect(store.addNodes(added).success).toBe(true)
  const free = prepareWallCornerMove('EG', store.getState(), registry)
  if (free.status !== 'ready') throw new Error(free.reason)
  expect(free.validate(0.5)).toMatchObject({ status: 'clear', deletionIds: ['GD'] })
  room.edges = [
    {
      edgeId: 'bottom',
      spans: [
        { wallId: 'GD', from: 0, to: 0.5 },
        { wallId: 'CD', from: 6, to: 0 },
      ],
    },
    { edgeId: 'right', spans: [{ wallId: 'CF', from: 0, to: 3 }] },
    { edgeId: 'top', spans: [{ wallId: 'FE', from: 0, to: 6.5 }] },
    { edgeId: 'left', spans: [{ wallId: 'EG', from: 0, to: 3 }] },
  ]
  expect(store.addNode(room).success).toBe(true)
  publish.mockClear()
  const before = store.getState()
  const edit = prepareWallCornerMove('EG', before, registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate(0.5)).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('GD'),
  })
  expect(operations.commitWallCornerMove(before, 'EG', 0.5)).toBe(false)
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()
})

test('M5-2d 借用旧墙只在齐顶时建房，异高围护不占号', /** 先补低墙，再补普通层高的独立矩形 */ () => {
  const { operations, level, store, rooms, wall } = fixture('legacy')
  const short = { ...wall('short', [10, 0], [16, 0]), height: 3 }
  const full = wall('full', [20, 0], [26, 0])
  expect(store.addNodes([short, full]).success).toBe(true)
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [10, 0], [16, 6])).toBeNull()
  expect(rooms()).toHaveLength(0)
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [20, 0], [26, 6])).toBeNull()
  expect(rooms()).toHaveLength(1)
  const room = rooms()[0] as RoomNode
  expect(room.number).toBe(1)
  expect(room.edges.flatMap(/** edge 沿房间边界记录正式墙段 */ (edge) => edge.spans))
    .toContainEqual(expect.objectContaining({ wallId: full.id }))
})

test.each(['Wall', 'Polygon', 'Rectangle'])(
  'M5-2d %s 闭合只认领新增矩形，末笔与房间一次发布，历史与重开保留身份',
  /** tool 在旧档闭环旁用三种画法各画同一个 6 × 6 m 矩形 */
  (tool) => {
    const { operations, level, registry, store, rooms, publish, selection, upper } = fixture('legacy')
    const points = [[10, 0], [16, 0], [16, 6], [10, 6]] as const
    const [a, , c, d] = points
    const draw = operations.commitTwoPointDrawing
    if (tool === 'Wall') {
      for (let i = 0; i < 3; i++) {
        expect(draw(wallTool, level, points[i]!, points[i + 1]!)).toBeNull()
        expect(rooms()).toHaveLength(0)
      }
    }
    /** 复用同一落点，模拟切层后的过期确认和成功后的重复确认 */
    function confirm() {
      if (tool === 'Wall') return draw(wallTool, level, d, a)
      if (tool === 'Polygon') return operations.commitPolygon(level, points, a)
      return draw(rectangleTool, level, a, c)
    }
    publish.mockClear()
    const before = store.getState()
    selection.level = upper
    expect(confirm()).toBeTruthy()
    expect(store.getState()).toBe(before)
    selection.level = level
    expect(confirm()).toBeNull()
    const after = store.getState()
    expect(rooms()).toHaveLength(1)
    const room = rooms()[0] as RoomNode
    expect(room).toMatchObject({
      number: 1, enclosureStatus: 'enclosed', floor: { elevation: 0 }, ceiling: { height: 4 },
    })
    expect(room.edges).toHaveLength(4)
    for (const edge of room.edges) {
      const id = edge.spans[0]!.wallId
      expect(after.nodes[id]).toBeDefined()
      expect(['AB', 'CB', 'CD', 'DA']).not.toContain(id)
    }
    expect(confirm()).toBeTruthy()
    /* 室内独立墙不能破坏原房间或额外发布一步 */
    expect(draw(wallTool, level, [13, 1], [14, 5])).toBeTruthy()
    expect(store.getState()).toBe(after)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(after)
    expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
  },
)

test('M5-2e 反向围护连续切割与合并，房间和墙段共用一步历史', /** CB 的环序与墙轴相反，先选末段合回 */ () => {
  const { store, operations, registry, publish, selection, upper, level } = fixture()
  let id = 'CB'
  for (let i = 0; i < 3; i++) {
    const before = store.getState()
    const split = operations.prepareSplit(before, id)!
    const preview = split.evaluate([6, 3], { mode: 'grid', step: 0.25 }, 1)
    expect(preview.result.status).toBe('clear')
    selection.level = upper
    expect(split.commit(preview.candidate)).toBeTruthy()
    selection.level = level
    publish.mockClear()
    expect(split.commit(preview.candidate)).toBeNull()
    expect(split.commit(preview.candidate)).toBeTruthy()
    const cut = store.getState()
    const tail = Object.keys(cut.nodes).find(/** 仅尾段有新身份 */ (key) => !before.nodes[key])!
    const room = structuredClone(before.nodes.living as RoomNode)
    room.edges[0]!.spans = [{ wallId: tail, from: 3, to: 0 }, { wallId: id, from: 1, to: 0 }]
    expect(cut.nodes.living).toEqual(room)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(operations.commitWallMerge(cut, [tail, id])).toBeNull()
    room.edges[0]!.spans = [{ wallId: tail, from: 4, to: 0 }]
    const merged = store.getState()
    expect(merged.nodes.living).toEqual(room)
    expect(publish).toHaveBeenCalledTimes(2)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(cut)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
    expect(store.redo()).toBe(true)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(merged)
    expect(openSceneFile(serializeSceneFile(merged), registry).getState()).toEqual(merged)
    id = tail
  }
})

test('M5-4d 绘墙接入缺少 stations 的旧墙时覆盖全部子段，折线隔墙贯通一次发布', /** 先向外接墙，再向内伸入一段 */ () => {
  const { store, registry, level, operations, publish, rooms } = fixture()
  const before = store.getState()
  const { nodesByLevel, footprints } = getFloorContext(before, registry)
  const validate = createWallPolygonValidator(nodesByLevel.get(level)!, level, {
    registry, height: 4, nodesByLevel, footprints,
  })
  const plan = validate([[2, 0]], [2, -2], 'line')
  if (plan.kind !== 'close') throw new Error('应允许接入原墙')
  expect(plan.splits[0]).not.toHaveProperty('stations')
  expect(publish).not.toHaveBeenCalled()
  const draw = operations.commitTwoPointDrawing
  expect(draw(wallTool, level, [2, 0], [2, -2])).toBeNull()
  const after = store.getState()
  const spans = (after.nodes.living as RoomNode).edges[3]!.spans
  expect(spans).toEqual([
    { wallId: 'AB', from: 0, to: 2 },
    { wallId: expect.any(String), from: 0, to: 4 },
  ])
  expect(after.nodes[spans[1]!.wallId]).toMatchObject({ start: [2, 0], end: [6, 0] })
  expect(draw(wallTool, level, [4, 0], [4, 2])).toBeNull()
  expect(rooms()).toHaveLength(1)
  const inside = store.getState()
  expect((inside.nodes.living as RoomNode).edges[3]!.spans).toHaveLength(3)
  expect(draw(wallTool, level, [4, 2], [5, 4])).toBeNull()
  expect(rooms()).toHaveLength(2)
  expect(publish).toHaveBeenCalledTimes(3)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(inside)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(after)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
})

test('M5-2e 合并按首选墙反向换算，名称不算墙引用，未知扩展仍阻止删除', /** 旧 AB 被反向的 EB 末段接替 */ () => {
  const { store, registry, operations, wall, room, publish } = fixture('legacy')
  const head = wall('AB', [0, 0], [2, 0])
  const tail = wall('EB', [6, 0], [2, 0])
  room.name = 'AB'
  room.edges[3]!.spans = [{ wallId: 'AB', from: 0, to: 2 }, { wallId: 'EB', from: 4, to: 0 }]
  expect(store.applyNodeChanges([tail, room], [head]).success).toBe(true)
  for (const extra of [{ key: 'AB' }, { AB: { value: 1 } }]) {
    expect(store.updateNode('living', { extra })).toBe(true)
    const current = store.getState()
    expect(planWallMerge('EB', 'AB', current, registry).status).toBe('invalid')
    expect(operations.commitWallMerge(current, ['EB', 'AB'])).toContain('引用')
    expect(store.getState()).toBe(current)
    store.undo()
  }
  const before = store.getState()
  publish.mockClear()
  expect(planWallMerge('EB', 'AB', before, registry).status).toBe('clear')
  expect(operations.commitWallMerge(before, ['EB', 'AB'])).toBeNull()
  room.edges[3]!.spans = [{ wallId: 'EB', from: 6, to: 0 }]
  expect(store.getState().nodes.living).toEqual(room)
  expect(publish).toHaveBeenCalledTimes(1)
})

test.each([0, 10000])('M5-2e 十米墙两侧各认领六米，原点 %s 处反复分合不漂移', /** x 为墙轴起点的楼层坐标 */ (x) => {
  const { store, operations, wall, room, publish } = fixture('legacy')
  const upper = { ...room, id: 'upper', number: 17, edges: [
    { edgeId: 'shared', spans: [{ wallId: 'AB', from: 6, to: 0 }] },
    { edgeId: 'west', spans: [{ wallId: 'AE', from: 0, to: 3 }] },
    { edgeId: 'north', spans: [{ wallId: 'EF', from: 0, to: 6 }] },
    { edgeId: 'east', spans: [{ wallId: 'FB', from: 0, to: 3 }] },
  ] }
  expect(store.applyNodeChanges([
    wall('AE', [x, 0], [x, -3]), wall('EF', [x, -3], [x + 6, -3]), wall('FB', [x + 6, -3], [x + 6, 0]),
    room, upper,
  ], [
    wall('AB', [x, 0], [x + 10, 0]), wall('CB', [x + 6, 4], [x + 6, 0]),
    wall('CD', [x + 6, 4], [x, 4]), wall('DA', [x, 4], [x, 0]),
  ]).success).toBe(true)
  for (const at of [4, 8, 0.95, 0.95, 0.95]) {
    const before = store.getState()
    const split = operations.prepareSplit(before, 'AB')!
    publish.mockClear()
    expect(split.commit({ ...split.node, cuts: [at] })).toBeNull()
    const cut = store.getState()
    const id = Object.keys(cut.nodes).find(/** 切割只新增一面墙 */ (key) => !before.nodes[key])!
    const a = (cut.nodes.living as RoomNode).edges[3]!
    const b = (cut.nodes.upper as RoomNode).edges[0]!
    if (at < 6) {
      const distance = x + at - x
      expect(a.spans).toEqual([{ wallId: 'AB', from: 0, to: distance }, { wallId: id, from: 0, to: 6 - distance }])
      expect(b.spans).toEqual([{ wallId: id, from: 6 - distance, to: 0 }, { wallId: 'AB', from: distance, to: 0 }])
    } else {
      expect(a).toEqual(room.edges[3])
      expect(b).toEqual(upper.edges[0])
      expect(cut.nodes.living).toBe(before.nodes.living)
      expect(cut.nodes.upper).toBe(before.nodes.upper)
    }
    expect(operations.commitWallMerge(cut, ['AB', id])).toBeNull()
    expect(store.getState()).toEqual(before)
    expect(publish).toHaveBeenCalledTimes(2)
  }
})

test.each([false, true])('M5-2f 逐笔分成四间，先画短支墙 %s', /** stub 区分整墙贯通和分两笔接通 */ (stub) => {
  const { store, operations, level, rooms, publish, registry } = fixture('legacy')
  const draw = operations.commitTwoPointDrawing
  expect(draw(rectangleTool, level, [10, 0], [16, 6])).toBeNull()
  const first = rooms()[0] as RoomNode
  expect(store.updateNode(first.id, {
    name: '客厅', floor: { elevation: 0, finish: 'oak' }, ceiling: { height: 4, finish: 'lime' },
    extra: { ref: 'outside' },
  })).toBe(true)
  const history = [store.getState()]
  if (stub) {
    expect(draw(wallTool, level, [13, 0], [13, 2])).toBeNull()
    expect(rooms()).toHaveLength(1)
    history.push(store.getState())
  }
  publish.mockClear()
  expect(draw(wallTool, level, [13, 6], [13, stub ? 2 : 0])).toBeNull()
  expect(rooms()).toHaveLength(2)
  const second = rooms().find(/** node 是右侧新房 */ (node) => node.id !== first.id) as RoomNode
  expect(second.number).toBe(2)
  history.push(store.getState())
  expect(draw(wallTool, level, [16, 3], [10, 3])).toBeNull()
  const four = store.getState()
  history.push(four)
  expect(publish).toHaveBeenCalledTimes(2)
  expect(rooms()).toHaveLength(4)
  const numbers = new Set<number>()
  const ids = new Set<string>()
  for (const room of rooms() as RoomNode[]) {
    numbers.add(room.number)
    expect(room.floor.finish).toBe('oak')
    expect(room.ceiling.finish).toBe('lime')
    expect(room.edges).toHaveLength(4)
    const xs = []
    const zs = []
    for (const edge of room.edges) {
      ids.add(edge.edgeId)
      for (const span of edge.spans) {
        const wall = four.nodes[span.wallId]!
        for (const [x, z] of [wall.start, wall.end] as FloorPlanPoint[]) {
          xs.push(x)
          zs.push(z)
        }
      }
    }
    expect(Math.min(...xs)).toBe(room.number % 2 ? 10 : 13)
    expect(Math.min(...zs)).toBe(room.number <= 2 ? 0 : 3)
    if (room.number !== 1) {
      expect(room.name).toBeUndefined()
      expect(room).not.toHaveProperty('extra')
    }
  }
  expect(ids.size).toBe(16)
  expect(numbers).toEqual(new Set([1, 2, 3, 4]))
  expect(four.nodes[first.id]).toMatchObject({ number: 1, name: '客厅', extra: { ref: 'outside' } })
  expect(four.nodes[second.id]).toMatchObject({ number: 2 })
  expect(four.nodes.AB).toBe(history[0]!.nodes.AB)
  const vertical = (four.nodes[first.id] as RoomNode).edges[1]!.spans[0]!.wallId
  const move = prepareWallCornerMove(vertical, four, registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  const preview = move.validate(0.1)
  if (preview.status !== 'clear') throw new Error('reason' in preview ? preview.reason : preview.status)
  expect(preview.roomReplacements).toHaveLength(4)
  expect(operations.commitWallCornerMove(four, vertical, 0.1)).toBe(true)
  const moved = store.getState()
  for (const room of rooms() as RoomNode[]) {
    expect(moved.nodes[room.id]).toMatchObject({ number: four.nodes[room.id]!.number })
    const span = room.edges[0]!.spans[0]!
    const width = Math.abs(span.to - span.from)
    expect(Math.abs(width - 3)).toBeCloseTo(0.1, 8)
  }
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(four)
  for (let i = history.length - 2; i >= 0; i--) {
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(history[i])
  }
  for (const snapshot of history.slice(1)) {
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(snapshot)
  }
  expect(openSceneFile(serializeSceneFile(four), registry).getState()).toEqual(four)
})

test('M5-2f 旧档直墙环只认领贯通后的两间，推共墙同步两侧区间', /** 反向画隔墙，借原两侧墙形成正式矩形 */ () => {
  const { store, operations, level, rooms, publish } = fixture('legacy')
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, 4], [3, 0])).toBeNull()
  expect(rooms()).toHaveLength(2)
  const [left, right] = rooms() as RoomNode[]
  const shared = left!.edges[1]!.spans[0]!.wallId
  expect(right!.edges[3]!.spans[0]!.wallId).toBe(shared)
  const before = store.getState()
  expect(operations.commitWallCornerMove(before, shared, 0.5)).toBe(true)
  expect(publish).toHaveBeenCalledTimes(2)
  const moved = store.getState()
  for (const room of [left!, right!]) {
    const updated = moved.nodes[room.id] as RoomNode
    expect(updated.number).toBe(room.number)
    expect(updated.edges.map(/** 逻辑边不换号 */ (edge) => edge.edgeId))
      .toEqual(room.edges.map(/** 同一间房的原边 */ (edge) => edge.edgeId))
    expect(updated.edges[0]!.spans[0]!.to).toBe(room === left ? 3.5 : 2.5)
  }
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
})

test.each(['legacy', 'room'] as const)('M5-2f %s 短墙端点横向贯通形成三室，再补齐第四室', /** mode 同时覆盖旧档与已有正式房间 */ (mode) => {
  const { operations, level, rooms, store } = fixture(mode)
  const draw = operations.commitTwoPointDrawing
  expect(draw(wallTool, level, [3, 0], [3, 2])).toBeNull()
  expect(draw(wallTool, level, [0, 2], [6, 2])).toBeNull()
  expect(rooms()).toHaveLength(3)
  const three = store.getState()
  expect(draw(wallTool, level, [3, 2], [3, 4])).toBeNull()
  expect(rooms()).toHaveLength(4)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(three)
})

test.each([false, true])('M5-2f 三室并排推右侧共墙，左室冻结引用不变，分段 %s', /** split 控制共墙是否由两笔接通 */ (split) => {
  const { operations, level, rooms, store, registry } = fixture()
  const draw = operations.commitTwoPointDrawing
  if (split) expect(draw(wallTool, level, [3, 0], [3, 2])).toBeNull()
  expect(draw(wallTool, level, [3, split ? 2 : 0], [3, 4])).toBeNull()
  expect(draw(wallTool, level, [1.5, 0], [1.5, 4])).toBeNull()
  const before = store.getState()
  const right = rooms().find(/** 包含最右外墙 */ (room) =>
    (room as RoomNode).edges.some(/** 查原墙身份 */ (edge) => edge.spans[0]!.wallId === 'CB')) as RoomNode
  const id = right.edges[3]!.spans[0]!.wallId
  const move = prepareWallCornerMove(id, before, registry)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(operations.commitWallCornerMove(before, id, 0.25)).toBe(true)
  const unchanged = rooms().filter(/** node 未参与这次推墙 */ (node) => node === before.nodes[node.id])
  expect(unchanged).toHaveLength(1)
  expect((unchanged[0] as RoomNode).edges[3]!.spans[0]!.wallId).toBe('DA')
})

test.each([2, 2.25])('M5-2f 非等分 X=%s 先看继承点再比面积，失围房间保留编号', /** x=2 时继承点落墙，2.25 时位于较小左室 */ (x) => {
  const { store, level, upper, room, operations, registry, publish, rooms } = fixture()
  const open = { ...room, id: 'open', number: 1, enclosureStatus: 'open', edges: [] }
  expect(store.addNodes([open, { ...open, id: 'other', parentId: upper, number: 2 }]).success).toBe(true)
  const before = store.getState()
  const { nodesByLevel, footprints } = getFloorContext(before, registry)
  const validate = createWallPolygonValidator(nodesByLevel.get(level)!, level, {
    registry, height: 4, nodesByLevel, footprints,
  })
  publish.mockClear()
  const mint = vi.spyOn(globalThis.crypto, 'randomUUID')
  try {
    expect(validate([[x, 0]], [x, 4], 'line').kind).toBe('close')
    expect(mint).not.toHaveBeenCalled()
  } finally {
    mint.mockRestore()
  }
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitTwoPointDrawing(wallTool, level, [x, 0], [x, 4])).toBeNull()
  const after = store.getState()
  expect(after.nodes.open).toBe(before.nodes.open)
  expect(after.nodes.other).toBe(before.nodes.other)
  const inherited = after.nodes.living as RoomNode
  expect(inherited.edges[0]!.edgeId).toBe('south')
  expect(inherited.edges[2]!.edgeId).toBe('north')
  expect(inherited.edges[x === 2 ? 1 : 3]!.edgeId).toBe(x === 2 ? 'east' : 'west')
  expect(rooms().find(/** 新房不占用其他层编号 */ (node) => node.number === 2)).toBeDefined()
  expect(publish).toHaveBeenCalledTimes(1)
})

test.each([0, 1])('M5-2f 从原房间外侧借墙闭合新矩形，端部缩进 %s 米', /** inset 区分整墙与局部借用 */ (inset) => {
  const { store, operations, level, rooms } = fixture()
  const before = store.getState()
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [6, inset], [9, 4 - inset])).toBeNull()
  expect(rooms()).toHaveLength(2)
  const old = store.getState().nodes.living as RoomNode
  expect(old.name).toBe('客厅')
  expect(old.edges[0]!.spans).toHaveLength(inset ? 3 : 1)
  const adjacent = rooms().find(/** 新房不应继承原客厅的名称和装修 */ (room) => room.id !== 'living') as RoomNode
  expect(adjacent.number).toBe(1)
  expect(adjacent.name).toBeUndefined()
  expect(adjacent.floor.finish).toBeUndefined()
  expect(adjacent.edges[3]!.spans[0]!.wallId).toBe(old.edges[0]!.spans[inset]!.wallId)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
})

test.each(['Wall', 'Polygon', 'Rectangle'])(
  'M5-4a %s 借旧墙中段闭合，只认领新增面并保留历史',
  /** tool 以同样的墙网闭合相邻空间，旧墙子段不算新增围护 */
  (tool) => {
    const { store, level, rooms, operations, registry } = fixture('legacy')
    const points = [[6, 1], [10, 1], [10, 3], [6, 3]] as const
    const draw = operations.commitTwoPointDrawing
    if (tool === 'Wall') {
      expect(draw(wallTool, level, points[0], points[1])).toBeNull()
      expect(draw(wallTool, level, points[1], points[2])).toBeNull()
      expect(rooms()).toHaveLength(0)
    }
    const before = store.getState()
    if (tool === 'Wall') expect(draw(wallTool, level, points[2], points[3])).toBeNull()
    else if (tool === 'Polygon') expect(operations.commitPolygon(level, points.slice(0, 3), points[3])).toBeNull()
    else expect(draw(rectangleTool, level, points[0], points[2])).toBeNull()
    const after = store.getState()
    expect(rooms()).toHaveLength(1)
    const room = rooms()[0] as RoomNode
    expect(room.edges).toHaveLength(4)
    expect(getRoomMeasurements(Object.values(after.nodes)).get(room.id)?.area).toBeCloseTo(6.84, 9)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
    expect(store.redo()).toBe(true)
    expect(openSceneFile(serializeSceneFile(store.getState()), registry).getState()).toEqual(after)
  },
)

test('M5-4a 旧档三角形接单端支墙不占号，接通顶点才形成两个新面', /** 仅有三面原墙，底边只切一次 */ () => {
  const { store, operations, level, rooms, wall } = fixture('legacy')
  const base = wall('base', [10, 0], [14, 0])
  const tip = [10, 3] as const
  expect(store.addNodes([base, wall('slope', [14, 0], tip), wall('left', tip, [10, 0])]).success).toBe(true)
  const draw = operations.commitTwoPointDrawing
  expect(draw(wallTool, level, [12, 0], [12, -2])).toBeNull()
  expect(rooms()).toHaveLength(0)
  expect(store.undo()).toBe(true)
  expect(draw(wallTool, level, tip, [12, 0])).toBeNull()
  const created = rooms() as RoomNode[]
  expect(created.map(/** 只认领新墙两侧，原有四墙旧环不占号 */ (room) => room.number)).toEqual([1, 2])
  for (const room of created) expect(room.edges).toHaveLength(3)
})

test.each(['Wall', 'Polygon'])('M5-4a %s 借客厅反向墙段围合带斜边的凹室',
  /** tool 分别按独立墙段和连续折线接入同一段共墙 */
  (tool) => {
    const { store, level, rooms, operations, registry } = fixture()
    const points = [[6, 1], [11, 0], [11, 5], [9, 5], [9, 3], [6, 3]] as const
    if (tool === 'Wall') {
      for (let i = 1; i < points.length; i++)
        expect(operations.commitTwoPointDrawing(wallTool, level, points[i - 1]!, points[i]!)).toBeNull()
    } else expect(operations.commitPolygon(level, points.slice(0, -1), points.at(-1)!)).toBeNull()
    expect(rooms()).toHaveLength(2)
    const after = store.getState()
    const old = after.nodes.living as RoomNode
    expect(old).toMatchObject({ name: '客厅', number: 16, floor: { finish: 'oak' } })
    const room = rooms().find(/** 只检查新增房间 */ (node) => node.id !== old.id) as RoomNode
    expect(room.edges).toHaveLength(6)
    const shared = old.edges[0]!.spans[1]!
    expect(room.edges.at(-1)!.spans).toEqual([{ wallId: shared.wallId, from: shared.to, to: shared.from }])
    expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
  },
)

test.each(['Rectangle', 'Polygon'])('M5-4c %s 嵌套建房保留外间身份，孔洞随内墙编辑和历史更新',
  /** tool 复用同一室内闭环，外间不重建也不重复分号 */
  (tool) => {
    const { operations, registry, store, level, rooms, publish } = fixture()
    const before = store.getState()
    const points = [[2, 1], [4, 1], [4, 3], [2, 3]] as const
    if (tool === 'Polygon') {
      const { nodesByLevel, footprints } = getFloorContext(before, registry)
      const check = createWallPolygonValidator(nodesByLevel.get(level)!, level, { registry, height: 4, nodesByLevel, footprints })
      for (let i = 1; i < points.length; i++) expect(check(points.slice(0, i), points[i]!).kind).toBe('append')
      expect(operations.commitPolygon(level, points, points[0])).toBeNull()
    } else expect(operations.commitTwoPointDrawing(rectangleTool, level, points[0], points[2])).toBeNull()
    const after = store.getState()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(after.nodes.living).toBe(before.nodes.living)
    expect(rooms()).toHaveLength(2)
    const inner = rooms().find(/** 新房间按独立身份占号 */ (node) => node.id !== 'living') as RoomNode
    expect(inner.number).toBe(1)
    const measured = getRoomMeasurements(Object.values(after.nodes))
    expect(measured.get('living')!.area).toBeCloseTo(17.2, 9)
    expect(measured.get(inner.id)!.area).toBeCloseTo(3.24, 9)
    const id = inner.edges[0]!.spans[0]!.wallId
    const preview = createWallThicknessValidator(id, after, registry)
    if (preview.status !== 'ready') throw new Error(preview.reason)
    const change = preview.validateValue(0.4)
    expect(change.roomMeasurements?.get('living')?.area).toBeCloseTo(16.98, 9)
    expect(operations.commitWallThickness(after, id, 0.4)).toBe(true)
    const thick = store.getState()
    expect(getRoomMeasurements(Object.values(thick.nodes)).get('living')!.area).toBeCloseTo(16.98, 9)
    expect(openSceneFile(serializeSceneFile(thick), registry).getState()).toEqual(thick)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(after)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(after)
    expect(store.addNode({ ...inner, id: 'duplicate', number: 2 }).success).toBe(false)
    expect(store.getState()).toBe(after)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(thick)
  },
)

test('M5-4c 旧档内圈不补建房间，直接孔壁须与外间齐顶', /** 分别验证重开、非法提交和合法占用 */ () => {
  const { store, registry, wall, rooms } = fixture()
  const old = [
    wall('i1', [2, 1], [4, 1]), wall('i2', [4, 1], [4, 3]),
    wall('i3', [4, 3], [2, 3]), wall('i4', [2, 3], [2, 1]),
  ]
  const before = store.getState()
  const low = old.map(/** 三米墙不能支撑四米顶面 */ (side) => ({ ...side, height: 3 }))
  expect(store.addNodes(low).success).toBe(false)
  expect(store.getState()).toBe(before)
  const document = JSON.parse(serializeSceneFile(before))
  for (const side of low) document.nodes[side.id] = side
  expect(/** 加载走同一完整校验 */ () => openSceneFile(JSON.stringify(document), registry)).toThrow('齐平')
  expect(store.addNodes(old).success).toBe(true)
  expect(rooms()).toHaveLength(1)
  const reopened = openSceneFile(serializeSceneFile(store.getState()), registry)
  const floors = getRoomFloorPlans(Object.values(reopened.getState().nodes))
  expect(floors.size).toBe(1)
  expect(floors.get('living')?.holes).toHaveLength(1)
})

test('M5-4c 余片不等宽时拒绝整次提交，已有重做分支保持不变', /** 内圈上下两侧同时贴到外间净边 */ () => {
  const { store, operations, level, rooms, publish } = fixture()
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [2, 1], [4, 3])).toBeNull()
  expect(store.undo()).toBe(true)
  const before = store.getState()
  publish.mockClear()
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [1, 0.2], [3, 3.8])).toContain('分片')
  expect(store.getState()).toBe(before)
  expect(publish).not.toHaveBeenCalled()
  expect(store.redo()).toBe(true)
  expect(rooms()).toHaveLength(2)
})

test('M5-4c 先建内间再围外间，外间分室后孔洞只归包含它的子室', /** 已有客厅保留编号、装修及引用，外间只新建一次 */ () => {
  const { operations, store, level, rooms, registry } = fixture()
  const before = store.getState()
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [-2, -2], [12, 6])).toBeNull()
  const nested = store.getState()
  expect(nested.nodes.living).toBe(before.nodes.living)
  const parent = rooms().find(/** 取新增的外间 ID */ (node) => node.id !== 'living')!
  expect(parent.number).toBe(1)
  expect(getRoomMeasurements(Object.values(nested.nodes)).get(parent.id)!.area).toBeCloseTo(13.8 * 7.8 - 6.2 * 4.2, 9)
  expect(operations.commitTwoPointDrawing(wallTool, level, [8, -2], [8, 6])).toBeNull()
  const divided = store.getState()
  expect(divided.nodes.living).toBe(before.nodes.living)
  expect(divided.nodes[parent.id]!.number).toBe(1)
  const result = [...getRoomMeasurements(Object.values(divided.nodes)).values()]
  expect(result).toHaveLength(3)
  const perforated = result.filter(/** 只有左室可扣除原客厅占地 */ (r) => r.footprint.holes?.length)
  expect(perforated).toHaveLength(1)
  expect(perforated[0]!.area).toBeCloseTo(9.8 * 7.8 - 6.2 * 4.2, 9)
  expect(openSceneFile(serializeSceneFile(divided), registry).getState()).toEqual(divided)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(nested)
})

test('M5-4c 内室分割不能抢走外间的身份或把共墙当成第二个孔', /** 外间净面积与饰面不随内室划分改变 */ () => {
  const { operations, store, level, rooms } = fixture()
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [1, 1], [5, 3])).toBeNull()
  const before = store.getState()
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, 1], [3, 3])).toBeNull()
  const after = store.getState()
  expect(after.nodes.living).toBe(before.nodes.living)
  expect(rooms()).toHaveLength(3)
  const outer = getRoomMeasurements(Object.values(after.nodes)).get('living')!
  expect(outer.footprint.holes).toHaveLength(1)
  expect(outer.area).toBeCloseTo(12.8, 9)
})

test.each([
  [[3, 0], [4, 4], 'west'],
  [[0, 0], [6, 4], 'west'],
  [[0, 0], [4, 4], 'east'],
] as const)('M5-4d 斜隔墙 %j 到 %j 反向绘制和重开不改变身份',
  /** a、b 是隔墙端点。side 是按继承点或落墙时的实际重叠面积选中的旧逻辑边 */
  (a, b, side) => {
    const { store, registry, level } = fixture()
    const doc = serializeSceneFile(store.getState())
    for (const reverse of [false, true]) {
      const current = openSceneFile(doc, registry)
      const commands = createEditorOperations(current, registry, /** 当前工作层 */ () => level)
      const before = current.getState()
      expect(commands.commitTwoPointDrawing(wallTool, level, reverse ? b : a, reverse ? a : b)).toBeNull()
      const after = current.getState()
      const live = after.nodes.living as RoomNode
      expect(live).toMatchObject({ number: 16, name: '客厅', extra: { source: 'test' } })
      expect(live.edges.some(/** 既有边随保留者迁移 */ (edge) => edge.edgeId === side)).toBe(true)
      const created = Object.values(after.nodes).find(/** 只查另一间 */ (node) =>
        node.type === roomDefinition.type && node.id !== live.id) as RoomNode
      expect(created).toMatchObject({ number: 1, floor: live.floor, ceiling: live.ceiling })
      expect(created.name).toBeUndefined()
      expect(created).not.toHaveProperty('extra')
      expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
      expect(current.undo()).toBe(true)
      expect(current.getState()).toBe(before)
      expect(current.redo()).toBe(true)
      expect(current.getState()).toBe(after)
    }
  },
)

test.each([1, -1])('M5-4d 弓高 %s 的弧身贯通后，两侧子弧的长度之和保留原值',
  /** rise 为旧外墙弓高，隔墙从中心弧接入对边 */
  (rise) => {
    const { operations, level, store, rooms } = fixture()
    expect(operations.commitWallCurve(store.getState(), 'AB', rise)).toBe(true)
    expect(operations.commitTwoPointDrawing(wallTool, level, [3, -rise], [3, 4])).toBeNull()
    expect(rooms()).toHaveLength(2)
    const after = store.getState()
    const spans = (rooms() as RoomNode[]).flatMap(/** 分别读取各室弧段 */ (room) =>
      room.edges.flatMap(/** 原弧墙和新子弧均非零弓高 */ (edge) =>
        edge.spans.filter(/** 只计弧段 */ (span) => after.nodes[span.wallId]!.curveOffset)))
    expect(spans).toHaveLength(2)
    expect(spans.reduce(/** 弧长不受端序影响 */ (sum, span) => sum + Math.abs(span.to - span.from), 0))
      .toBeCloseTo(10 * Math.asin(0.6), 9)
  },
)

test('M5-4d 从弧端分室时允许继承者独占旧弧，不能放行未闭合的外伸墙', /** 隔墙一端在弧端，另一端在对角 */ () => {
  const { store, level, operations, rooms } = fixture()
  expect(operations.commitWallCurve(store.getState(), 'AB', 1)).toBe(true)
  const original = store.getState()
  expect(operations.commitTwoPointDrawing(wallTool, level, [6, 0], [8, 0])).toBeTruthy()
  expect(store.getState()).toBe(original)
  expect(operations.commitTwoPointDrawing(wallTool, level, [6, 0], [0, 4])).toBeNull()
  expect(rooms()).toHaveLength(2)
  const kept = store.getState().nodes.living as RoomNode
  expect(kept.edges.some(/** 原弧仍在保留者的有向边界中 */ (edge) => edge.spans[0]!.wallId === 'AB')).toBe(true)
})

test('M5-4d 原墙端的微小站距误差不生成额外逻辑边', /** 起点在校验容差内，真实的中间分界仍须保留 */ () => {
  const { store, room, operations, level } = fixture()
  room.edges[3]!.spans[0]!.from = 1e-10
  expect(store.updateNode(room.id, { edges: room.edges })).toBe(true)
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, 0], [3, 4])).toBeNull()
  const kept = store.getState().nodes.living as RoomNode
  expect(kept.edges).toHaveLength(4)
  expect(kept.edges[0]).toEqual({ edgeId: 'south', spans: [{ wallId: 'AB', from: 0, to: 3 }] })
})

test('M5-4d 凹形母室切出两间后分割子室，不重建无关房间', /** L 形内先切出上臂，再斜切左侧 */ () => {
  const { operations, store, level, rooms } = fixture('legacy')
  const polygon = [[10, 0], [18, 0], [18, 3], [14, 3], [14, 7], [10, 7]] as const
  expect(operations.commitPolygon(level, polygon, polygon[0])).toBeNull()
  const original = rooms()[0]!
  expect(operations.commitRoomName(original, '书房')).toBe(true)
  expect(operations.commitTwoPointDrawing(wallTool, level, [15, 0], [15, 3])).toBeNull()
  const right = rooms().find(/** 未保留书房身份的新室 */ (room) => room.id !== original.id)!
  expect(right.number).toBe(2)
  expect(operations.commitTwoPointDrawing(wallTool, level, [10, 2], [14, 5])).toBeNull()
  expect(rooms()).toHaveLength(3)
  expect(store.getState().nodes[right.id]).toBe(right)
  expect(store.getState().nodes[original.id]).toMatchObject({ name: '书房', number: 1 })
})

test('M5-4d 斜隔墙合室按指定身份退役，冲突和过期预览不能发布', /** 同一快照先验证不可丢失的引用和饰面 */ () => {
  const { store, operations, level, registry, rooms, publish } = fixture()
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, 0], [4, 4])).toBeNull()
  const second = rooms().find(/** 另一间只继承装修 */ (room) => room.id !== 'living') as RoomNode
  expect(operations.commitRoomName(second, '餐厅')).toBe(true)
  const before = store.getState()
  const shared = Object.values(before.nodes).find(/** 隔墙由精确端点标识 */ (node) =>
    String(node.start) === '3,0' && String(node.end) === '4,4')!
  const plan = prepareRoomMerge(before, 'living', [shared.id])
  if (plan.status !== 'ready') throw new Error(plan.reason)
  expect(plan.retired).toEqual([{ id: second.id, number: second.number, name: '餐厅' }])
  expect(prepareRoomMerge(before, second.id, [shared.id])).toMatchObject({ status: 'invalid' })
  expect(prepareRoomMerge(before, 'living', ['AB'])).toMatchObject({ status: 'invalid' })
  expect(store.updateNode(second.id, { floor: { elevation: 0, finish: 'tile' } })).toBe(true)
  expect(plan.resolve(store.getState())).toBeUndefined()
  expect(prepareRoomMerge(store.getState(), 'living', [shared.id])).toMatchObject({
    status: 'invalid', reason: expect.stringContaining('饰面'),
  })
  expect(store.undo()).toBe(true)
  expect(store.updateNode('living', { custom: { [second.id]: '引用' } })).toBe(true)
  expect(prepareRoomMerge(store.getState(), 'living', [shared.id])).toMatchObject({
    status: 'invalid', reason: expect.stringContaining('引用'),
  })
  expect(store.undo()).toBe(true)
  publish.mockClear()
  const changes = plan.resolve(before)!
  expect(store.applyNodeChanges([], changes.replacements, changes.deletionIds).success).toBe(true)
  expect(publish).toHaveBeenCalledTimes(1)
  const merged = store.getState()
  expect(rooms()).toHaveLength(1)
  expect(merged.nodes.living).toMatchObject({ name: '客厅', number: 16, extra: { source: 'test' } })
  expect(merged.nodes[shared.id]).toBeUndefined()
  expect(getRoomMeasurements(Object.values(merged.nodes)).get('living')!.area).toBeCloseTo(22.04, 9)
  expect(openSceneFile(serializeSceneFile(merged), registry).getState()).toEqual(merged)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(merged)
})

test('M5-4d 失围不能一并拆掉原墙未参与围护的外伸段', /** 原墙十米，只有六米属于该房间 */ () => {
  const { store } = fixture()
  expect(store.updateNode('AB', { end: [10, 0] })).toBe(true)
  expect(prepareRoomOpening(store.getState(), 'living', 'AB').status).toBe('invalid')
})

test('M5-4d 合室可以指定较小的房间为保留者', /** 原间与新间装修相同，采用新间的编号和名称 */ () => {
  const { store, operations, rooms, level } = fixture('legacy')
  expect(operations.commitTwoPointDrawing(wallTool, level, [1, 0], [1, 4])).toBeNull()
  const [small, large] = rooms() as RoomNode[]
  expect(operations.commitRoomName(small!, '小书房')).toBe(true)
  const before = store.getState()
  const shared = small!.edges[1]!.spans[0]!.wallId
  const plan = prepareRoomMerge(before, small!.id, [shared])
  if (plan.status !== 'ready') throw new Error(plan.reason)
  const changes = plan.resolve(before)!
  expect(store.applyNodeChanges([], changes.replacements, changes.deletionIds).success).toBe(true)
  expect(store.getState().nodes[large!.id]).toBeUndefined()
  expect(rooms()).toMatchObject([{ id: small!.id, number: small!.number, name: '小书房' }])
})

test('M5-4d 显式失围后不显示完成面和夜灯，按操作映射反向复闭恢复原身份', /** 复闭墙可换 ID，不能用相近位置猜测 */ () => {
  const { store, room, registry, wall, operations } = fixture()
  const before = store.getState()
  const opening = prepareRoomOpening(before, room.id, 'AB')
  if (opening.status !== 'ready') throw new Error(opening.reason)
  const change = opening.resolve(before)!
  expect(store.applyNodeChanges([], change.replacements, change.deletionIds).success).toBe(true)
  const opened = store.getState()
  expect(opened.nodes.living).toMatchObject({
    number: 16, name: '客厅', enclosureStatus: 'open', edges: [], floor: room.floor, ceiling: room.ceiling,
  })
  expect(opening.resolve(opened)).toBeUndefined()
  const saved = openSceneFile(serializeSceneFile(opened), registry).getState()
  const nodes = Object.values(saved.nodes)
  expect(getRoomFloorPlans(nodes).size).toBe(0)
  const lights = roomDisplay.createLightReceivers()
  lights.addLevel(nodes, getRoomMeasurements(nodes), saved)
  expect(lights.lightAnchors.size).toBe(0)
  expect(lights.walls.size).toBe(0)
  expect(change.reclose(saved, wall('other', [0, 0], [6, 0])).status).toBe('invalid')
  expect(change.reclose(opened, { ...wall('bad', [0, 0], [6, 0]), thickness: -1 }).status).toBe('invalid')
  expect(change.reclose(opened, wall('wrong', [0, 0], [6, 0.1])).status).toBe('invalid')
  expect(change.reclose(opened, wall('toString', [6, 0], [0, 0])).status).toBe('ready')
  const closing = change.reclose(opened, wall('BA', [6, 0], [0, 0]))
  if (closing.status !== 'ready') throw new Error(closing.reason)
  const close = closing.resolve(opened)!
  expect(store.applyNodeChanges(close.additions, close.replacements).success).toBe(true)
  const closed = store.getState()
  expect(closed.nodes.living).toMatchObject({ name: '客厅', number: 16, enclosureStatus: 'enclosed' })
  expect((closed.nodes.living as RoomNode).edges[3]).toEqual({
    edgeId: 'south', spans: [{ wallId: 'BA', from: 6, to: 0 }],
  })
  const restored = Object.values(closed.nodes)
  lights.addLevel(restored, getRoomMeasurements(restored), closed)
  expect(lights.lightAnchors.size).toBe(1)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(opened)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(operations.commitRoomName(before.nodes.living!, '书房')).toBe(true)
  expect(opening.resolve(store.getState())).toBeUndefined()
})

test('M5-3a 地板随墙厚和支墙更新，分室历史与重开只铺有效净区', /** 在同一楼层依次更新正式快照 */ () => {
  const { store, operations, registry, level } = fixture()
  /** snapshot 为当前或重新加载的场景，按宿主的楼层分组读取净区 */
  function floors(snapshot = store.getState()) {
    return getRoomFloorPlans(getFloorContext(snapshot, registry).nodesByLevel.get(level)!)
  }
  const initial = floors().get('living')!
  expect(initial.outer).toHaveLength(4)
  expect(floors().get('living')).toBe(initial)
  expect(operations.commitWallThickness(store.getState(), 'AB', 0.3)).toBe(true)
  const thicker = floors().get('living')!
  expect(Math.min(...thicker.outer.map(/** z 是墙内侧坐标 */ ([, z]) => z))).toBeCloseTo(0.15)
  expect(store.undo()).toBe(true)
  const draw = operations.commitTwoPointDrawing
  expect(draw(wallTool, level, [3, 0], [3, 2])).toBeNull()
  const stub = floors()
  expect(stub.size).toBe(1)
  expect(stub.get('living')!.outer).toHaveLength(8)
  expect(draw(wallTool, level, [3, 2], [3, 4])).toBeNull()
  const split = floors()
  expect(split.size).toBe(2)
  for (const { outer } of split.values()) {
    const xs = outer.map(/** x 是各室地板端点 */ ([x]) => x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2.8)
  }
  expect(store.undo()).toBe(true)
  expect(floors()).toEqual(stub)
  expect(store.redo()).toBe(true)
  expect(floors()).toEqual(split)
  expect(floors(openSceneFile(serializeSceneFile(store.getState()), registry).getState())).toEqual(split)
  const beforeBlock = floors().get('living')
  const block = createBlockNode({ parentId: level, position: [1, 0, 1], size: [1, 1, 1] })
  expect(operations.commitNewNode(block)).toBeNull()
  expect(floors().get('living')).toBe(beforeBlock)
})

test('M5-3a 旧闭环、失围与缺少净区的楼层不继承旧地板', /** 保留同一房间 ID 和旧墙 */ () => {
  const { store, level, registry } = fixture()
  /** 读取当前层的正式构件 */
  function nodes() {
    return getFloorContext(store.getState(), registry).nodesByLevel.get(level)!
  }
  expect(getRoomFloorPlans(nodes()).size).toBe(1)
  expect(getRoomFloorPlans(nodes().filter(/** 旧档只有墙 */ (node) => node.id !== 'living')).size).toBe(0)
  expect(getRoomFloorPlans(nodes().filter(/** 缺少必要墙带 */ (node) => node.id !== 'AB')).size).toBe(0)
  expect(store.updateNode('living', { enclosureStatus: 'open', edges: [] })).toBe(true)
  expect(getRoomFloorPlans(nodes()).size).toBe(0)
})

test('M5-3b 改名只变名称，清空、撤销与重开保持编号、色点和净面积', /** 复用正式存档和改名命令 */ () => {
  const { store, level, operations, registry, publish } = fixture()
  /** snapshot 只取当前房间所在层的读数 */
  function label(snapshot = store.getState()) {
    const floor = getFloorContext(snapshot, registry).nodesByLevel.get(level)!
    return roomDisplay.label(snapshot.nodes.living!, getRoomMeasurements(floor).get('living')!)
  }
  const initial = label()
  const original = store.getState().nodes.living!
  expect(initial.area).toBeCloseTo(22.04)
  expect(initial.areaText).toBe('22.0 m²')
  expect(operations.commitRoomName(original, '  书房 ')).toBe(true)
  expect(operations.commitRoomName(original, '过期')).toBe(false)
  expect(label().footprint).toBe(initial.footprint)
  const renamed = store.getState()
  expect(label(openSceneFile(serializeSceneFile(renamed), registry).getState())).toMatchObject({
    number: 16, title: '书房', color: initial.color, area: initial.area,
  })
  expect(operations.commitRoomName(renamed.nodes.living!, '  ')).toBe(true)
  expect(label().description).toBe('Room 16 · 22.0 m²')
  expect(publish).toHaveBeenCalledTimes(2)
  expect(store.undo()).toBe(true)
  expect(label().title).toBe('书房')
})

test('M5-3b 共墙两侧分别按房间 ID 预览推墙与调厚净面积', /** 反向共墙区分左右增减，候选不发布 */ () => {
  const { store, operations, level, rooms, registry, publish } = fixture('legacy')
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, 4], [3, 0])).toBeNull()
  const [left, right] = rooms() as RoomNode[]
  const shared = left!.edges[1]!.spans[0]!.wallId
  const before = store.getState()
  const push = prepareWallCornerMove(shared, before, registry)
  const thickness = createWallThicknessValidator(shared, before, registry)
  if (push.status !== 'ready' || thickness.status !== 'ready') throw new Error('共墙不可编辑')
  const moved = push.validate(0.5)
  if (moved.status !== 'clear') throw new Error('推墙失败')
  expect(moved.roomMeasurements?.get(left!.id)?.area).toBeCloseTo(3.3 * 3.8)
  expect(moved.roomMeasurements?.get(right!.id)?.area).toBeCloseTo(2.3 * 3.8)
  const thicker = thickness.validateValue(0.3)
  expect(thicker.roomMeasurements?.size).toBe(2)
  for (const room of thicker.roomMeasurements!.values()) expect(room.area).toBeCloseTo(2.75 * 3.8)
  expect(publish).toHaveBeenCalledTimes(1)
  expect(store.getState()).toBe(before)
})

/** 改名和移动无关物件不重算未变的占地，换房间边界必须重新匹配同一个 Block */
test('M5-3d-3 复用正式占地，跨室、撤销、失围和重开与全量受光一致', () => {
  const { store, registry, level, operations } = fixture()
  const block = createBlockNode({ parentId: level, position: [5, 0, 2] })
  const other = createBlockNode({ parentId: level, position: [1, 0, 1] })
  expect(store.addNodes([block, other]).success).toBe(true)
  /** snapshot 使用真实 Store 或独立重开的新身份 */
  function read(snapshot = store.getState()) {
    const floor = getFloorContext(snapshot, registry).nodesByLevel.get(level)!
    const lights = roomDisplay.createLightReceivers()
    lights.addLevel(floor, getRoomMeasurements(floor), snapshot)
    return { walls: lights.walls, blocks: lights.blocks, anchors: lights.lightAnchors }
  }
  const volume = vi.spyOn(blockDefinition, 'getFloorPlacementVolume')
  try {
    const initial = read()
    expect(volume).toHaveBeenCalledTimes(2)
    expect(store.updateNode('living', { name: '书房' })).toBe(true)
    expect(read().walls.get('AB')).toBe(initial.walls.get('AB'))
    expect(volume).toHaveBeenCalledTimes(2)
    expect(store.updateNode(other.id, { position: [1, 0, 2] })).toBe(true)
    expect(read().walls.get('AB')).toBe(initial.walls.get('AB'))
    expect(volume).toHaveBeenCalledTimes(3)
    expect(store.undo()).toBe(true)
    expect(read()).toEqual(initial)
    expect(volume).toHaveBeenCalledTimes(3)
  } finally {
    volume.mockRestore()
  }
  expect(operations.commitTwoPointDrawing(wallTool, level, [3, 0], [3, 4])).toBeNull()
  const split = read()
  const right = split.blocks.get(block.id)!
  expect(right.anchor[0]).toBeCloseTo(4.5)
  expect(split.blocks.get(other.id)!.anchor[0]).toBeCloseTo(1.5)
  expect(store.updateNode(block.id, { position: [1, 0, 3] })).toBe(true)
  expect(read().blocks.get(block.id)!.anchor[0]).toBeCloseTo(1.5)
  expect(store.undo()).toBe(true)
  expect(read()).toEqual(split)
  expect(store.updateNode(right.id, { enclosureStatus: 'open', edges: [] })).toBe(true)
  const open = read()
  expect(open.blocks.has(block.id)).toBe(false)
  expect(open.blocks.has(other.id)).toBe(true)
  expect(open).toEqual(read(openSceneFile(serializeSceneFile(store.getState()), registry).getState()))
  expect(store.undo()).toBe(true)
  expect(read()).toEqual(split)
})

/** 长墙保持原 ID，左室失围后 A 面首段为空，右室仍在相同的第二段 */
test('M5-3d-3 等长稀疏墙段不继承已失围的夜灯', () => {
  const { store, registry, level, room, wall } = fixture('legacy')
  /** id 和 number 是本层正式身份，spans 按内侧环序给出原墙站距 */
  function enclosed(id: string, number: number, spans: [string, number, number][]) {
    return {
      ...room, id, number,
      edges: spans.map(
        /** 每段使用同一方向的原墙区间 */
        ([wallId, from, to]) => ({ edgeId: id + wallId, spans: [{ wallId, from, to }] }),
      ),
    }
  }
  const left = enclosed('left', 1, [['AB', 0, 3], ['mid', 0, 4], ['CD', 3, 6], ['DA', 0, 4]])
  const right = enclosed('right', 2, [['AB', 3, 6], ['CB', 4, 0], ['CD', 0, 3], ['mid', 4, 0]])
  expect(store.addNodes([wall('mid', [3, 0], [3, 4]), left, right]).success).toBe(true)
  /** 每次从当前快照组装两侧区间 */
  function sides() {
    const snapshot = store.getState()
    const floor = getFloorContext(snapshot, registry).nodesByLevel.get(level)!
    const lights = roomDisplay.createLightReceivers()
    lights.addLevel(floor, getRoomMeasurements(floor), snapshot)
    return lights.walls.get('AB')!
  }
  const before = sides()
  expect(before.a[0]?.id).toBe(left.id)
  expect(store.updateNode(left.id, { enclosureStatus: 'open', edges: [] })).toBe(true)
  const after = sides()
  expect(after).not.toBe(before)
  expect(after.a).toHaveLength(2)
  expect(after.a[0]).toBeUndefined()
  expect(after.a[1]?.id).toBe(right.id)
  expect(store.undo()).toBe(true)
  expect(sides()).toEqual(before)
})

/** 推首间时远处的净区和灯位须沿用原对象，墙网越界时仍须拒绝整个批次 */
test('正式推墙只重新量测受影响的独立墙组，失效范围包含新旧位置和墙厚', () => {
  const { store, registry, level, operations, wall, publish } = fixture()
  const draw = operations.commitTwoPointDrawing
  expect(draw(rectangleTool, level, [10, 0], [16, 4])).toBeNull()
  expect(draw(rectangleTool, level, [0, 10], [6, 14])).toBeNull()
  const loose = wall('loose', [20, 1], [20, 3])
  expect(store.addNode(loose).success).toBe(true)
  /** snapshot 取同层正式量测，重开时用新对象对照 */
  function read(snapshot = store.getState()) {
    return getRoomMeasurements(getFloorContext(snapshot, registry).nodesByLevel.get(level)!)
  }
  const original = store.getState()
  const before = read()
  expect(before.size).toBe(3)
  publish.mockClear()
  expect(operations.commitWallCornerMove(original, 'AB', -0.5)).toBe(true)
  const moved = store.getState()
  const after = read()
  expect(after.get('living')!.area).toBeCloseTo(5.8 * 4.3)
  for (const [id, measurement] of before) {
    if (id !== 'living') expect(after.get(id)).toBe(measurement)
  }
  expect(after).toEqual(read(openSceneFile(serializeSceneFile(moved), registry).getState()))
  /** 孤墙进入净区、轴线仍在室外但厚墙挤入、整段穿过外框都必须被正式校验拦住 */
  for (const replacement of [
    wall('loose', [12, 1], [12, 3]),
    { ...wall('loose', [16.5, 1], [16.5, 3]), thickness: 1.4 },
    wall('loose', [9, 2], [17, 2]),
  ]) {
    expect(store.applyNodeChanges([], [replacement]).success).toBe(false)
    expect(store.getState()).toBe(moved)
    for (const [id, measurement] of read()) expect(measurement).toBe(after.get(id))
  }
  expect(publish).toHaveBeenCalledTimes(1)
  expect(store.undo()).toBe(true)
  expect(read()).toEqual(before)
  expect(store.redo()).toBe(true)
  expect(read()).toEqual(after)
  /** 极厚的远墙只扩张自己的投影，不能让其他墙组之间的空带消失 */
  expect(store.updateNode('loose', { start: [60, 1], end: [60, 3], thickness: 8 })).toBe(true)
  const distant = read()
  for (const [id, measurement] of after) expect(distant.get(id)).toBe(measurement)
  /** 支墙接入再撤离，只有实际被挖去凹口的房间需要重新匹配 */
  expect(store.applyNodeChanges([], [wall('loose', [13, 0], [13, 2])]).success).toBe(true)
  const branch = read()
  for (const [id, measurement] of distant) {
    if (measurement.anchor[0] > 10) expect(branch.get(id)!.area).toBeLessThan(measurement.area)
    else expect(branch.get(id)).toBe(measurement)
  }
  expect(store.applyNodeChanges([], [loose]).success).toBe(true)
  expect(read()).toEqual(distant)
})
