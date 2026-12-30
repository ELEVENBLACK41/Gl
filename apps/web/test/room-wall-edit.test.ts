/** 以真实墙体预览、编辑命令和 v3 文档复验矩形房间的联动与拒绝路径 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import {
  createWallMoveValidator,
  createWallNode,
  createWallPolygonValidator,
  createWallThicknessValidator,
  planRoomAdditions,
  prepareWallCornerMove,
  prepareWallJointMove,
  type RoomNode,
  roomDefinition,
} from '@gl/architecture'
import { getFloorContext, type FloorPlanPoint } from '@gl/core'
import { createBlockNode, createDefaultScene, levelDefinition } from '@gl/nodes'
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

test('M5-2c 已认领矩形拒绝拖斜、改弯、切割与绘制接入，失败保留重做', /** 对照相同快照的预览和确认 */ () => {
  const { store, registry, operations, level, publish } = fixture()
  expect(operations.commitWallThickness(store.getState(), 'AB', 0.3)).toBe(true)
  expect(store.undo()).toBe(true)
  publish.mockClear()
  const before = store.getState()
  const history = store.getHistoryState()
  const joint = prepareWallJointMove('AB', 'start', before, registry)
  expect(joint?.validate([0.5, 0]).status).not.toBe('clear')
  expect(operations.commitWallJointMove(before, 'AB', 'start', [0.5, 0])).toBe(false)
  expect(operations.prepareWallCurve(before, 'AB')).toBeUndefined()
  expect(operations.commitWallCurve(before, 'AB', 0.5)).toBe(false)
  expect(operations.prepareSplit(before, 'AB')).toBeUndefined()
  const validate = createWallPolygonValidator(Object.values(before.nodes), level, {
    registry,
    height: 4,
  })
  for (const [a, b] of [
    [
      [3, 0],
      [3, -2],
    ],
    [
      [0, 0],
      [-2, 0],
    ],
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
    /* 本轮尚未迁移房间边界引用，紧贴新房再画相邻矩形应整笔拒绝 */
    expect(draw(rectangleTool, level, [16, 0], [20, 6])).toContain('接入房间')
    expect(store.getState()).toBe(after)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(after)
    expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
  },
)
