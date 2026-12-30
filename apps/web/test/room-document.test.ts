/** 用编辑器真实注册表核对 v3 房间加载、旧档迁移和提交失败的隔离 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import {
  createWallNode,
  planRoomAdditions,
  type RoomNode,
  RoomNodeSchema,
  roomDefinition,
} from '@gl/architecture'
import { type FloorPlanPoint, validateSceneDocument } from '@gl/core'
import { createDefaultScene, levelDefinition } from '@gl/nodes'
import { expect, test, vi } from 'vitest'
import {
  loadSceneDocument,
  openSceneFile,
  sceneFileError,
  serializeSceneFile,
} from '../src/lib/scene-file'
import { createEditorSceneRegistry } from '../src/lib/scene-registry'

const registry = createEditorSceneRegistry()

/** wallId 标识原墙，from、to 按原墙起点量米 */
function span(wallId: string, from: number, to: number) {
  return { wallId, from, to }
}

/** 保留一面反向墙，便于核对存档方向与环首轮转 */
function fixture() {
  const initial = createDefaultScene(registry)
  if (!initial.success) throw initial.error
  const document = initial.data
  const levels = Object.values(document.nodes).filter(
    /** 从默认文档取两层 */ (node) => node.type === levelDefinition.type,
  )
  const level = levels[0]!.id
  const upper = levels[1]!.id

  /** id、start、end 为墙身份及存档端序 */
  function wall(id: string, start: FloorPlanPoint, end: FloorPlanPoint) {
    return { ...createWallNode({ parentId: level, height: 4, start, end }), id }
  }
  const walls = [
    wall('AB', [0, 0], [6, 0]),
    wall('CB', [6, 4], [6, 0]),
    wall('CD', [6, 4], [0, 4]),
    wall('DA', [0, 4], [0, 0]),
  ]
  for (const node of walls) document.nodes[node.id] = node
  const room: RoomNode = {
    type: roomDefinition.type,
    id: 'room_a',
    parentId: level,
    number: 16,
    name: '客厅',
    enclosureStatus: 'enclosed',
    floor: { elevation: 0, finish: 'oak' },
    ceiling: { height: 4, finish: 'plaster' },
    edges: [
      { edgeId: 'south', spans: [span('AB', 0, 6)] },
      { edgeId: 'east', spans: [span('CB', 4, 0)] },
      { edgeId: 'north', spans: [span('CD', 0, 6)] },
      { edgeId: 'west', spans: [span('DA', 0, 4)] },
    ],
  }
  return { document, room, upper, wall }
}

test('M5-2a v3 轮转环首与同墙分段保留正式身份和表面意图', /** 环首落在原墙中间 */ () => {
  const { document, room } = fixture()
  room.edges[0]!.spans = [span('AB', 0, 2), span('AB', 2, 4)]
  room.edges.unshift({ edgeId: 'extra', spans: [span('AB', 4, 6)] })
  room.edges.push(room.edges.splice(1, 1)[0]!)
  document.nodes[room.id] = { ...room, custom: { label: '保留' } }
  const before = structuredClone(document)
  const store = loadSceneDocument(document, registry)
  expect(store.getState().schemaVersion).toBe(3)
  expect(store.getState()).toEqual(before)
  expect(document).toEqual(before)
  expect(registry.get(room.type)?.schema).toBe(RoomNodeSchema)
  expect(registry.get(room.type)?.getFloorPlacementVolume).toBeUndefined()
  const text = serializeSceneFile(store.getState())
  const reopened = openSceneFile(text, registry)
  expect(reopened.getState()).toEqual(before)
  expect(reopened.undo()).toBe(false)
})

test('M5-2a 共墙两侧按区间认领，不能跨分隔墙认领外框', /** 纵墙从下到上，左右两室各有一条反向边 */ () => {
  const { document, room, wall } = fixture()
  document.nodes.V = wall('V', [3, 0], [3, 4])
  const store = loadSceneDocument(document, registry)
  expect(store.addNode(room).success).toBe(false)
  const left = structuredClone(room)
  left.edges[0]!.spans = [span('AB', 0, 3)]
  left.edges[1]!.spans = [span('V', 0, 4)]
  left.edges[2]!.spans = [span('CD', 3, 6)]
  const right = { ...structuredClone(room), id: 'room_b', number: 17 }
  right.edges[0]!.spans = [span('AB', 3, 6)]
  right.edges[2]!.spans = [span('CD', 0, 3)]
  right.edges[3]!.spans = [span('V', 4, 0)]
  expect(store.addNodes([left, right]).success).toBe(true)
  const snapshot = store.getState()
  expect(openSceneFile(serializeSceneFile(snapshot), registry).getState()).toEqual(snapshot)
  /* 投影容差不能让左右两间房同时占用 AB 的同侧区间 */
  const overlapping = structuredClone(left)
  overlapping.edges[0]!.spans[0]!.to += 5e-9
  expect(store.applyNodeChanges([], [overlapping]).success).toBe(false)
  expect(
    validateSceneDocument(
      { ...snapshot, nodes: { ...snapshot.nodes, [left.id]: overlapping } },
      registry,
    ).success,
  ).toBe(false)
  expect(store.applyNodeChanges([], [], ['V']).success).toBe(false)
  expect(store.getState()).toBe(snapshot)
  expect(store.undo()).toBe(true)
  expect(store.getState().nodes[left.id]).toBeUndefined()
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(snapshot)
})

test('M5-2a 失围记录不占边界，同层仍占编号，不同层可重号', /** 保留失围记录，不根据墙网自动复闭 */ () => {
  const { document, room, upper } = fixture()
  const open = { ...room, enclosureStatus: 'open' as const, edges: [] }
  const store = loadSceneDocument(document, registry)
  expect(store.addNode(open).success).toBe(true)
  expect(store.addNode({ ...room, id: 'duplicate' }).success).toBe(false)
  expect(store.addNode({ ...open, id: 'upper', parentId: upper }).success).toBe(true)
  expect(store.addNode({ ...room, id: 'other', number: 17 }).success).toBe(true)
  const reopened = openSceneFile(serializeSceneFile(store.getState()), registry)
  expect(reopened.getState().nodes[open.id]).toEqual(open)
})

/* 只替换反例涉及的字段，整组始终经过真实加载和 Store 提交 */
const sample = fixture().room.edges
const south = sample[0]!
const east = sample[1]!
const north = sample[2]!
const west = sample[3]!

/** first 覆盖南侧墙区间，其余三条边沿用有效样例 */
function replaceSouth(first: ReturnType<typeof span>) {
  return { edges: [{ ...south, spans: [first] }, east, north, west] }
}

const invalidRooms: [string, Record<string, unknown>, string][] = [
  ['微小越界', replaceSouth(span('AB', 0, 6.000000005)), 'edges.0.spans.0.to'],
  ['缺墙', replaceSouth(span('missing', 0, 6)), 'edges.0.spans.0.wallId'],
  ['反向越段', replaceSouth(span('AB', 7, 0)), 'edges.0.spans.0.from'],
  ['负站距', replaceSouth(span('AB', -1, 6)), 'edges.0.spans.0.from'],
  ['零段', replaceSouth(span('AB', 0, 0)), 'edges.0.spans.0.to'],
  ['反向', replaceSouth(span('AB', 6, 0)), 'edges'],
  ['开口', { edges: [south, east, north] }, 'edges'],
  ['乱序', { edges: [west, north, east, south] }, 'edges'],
  ['重复边', { edges: [south, { ...east, edgeId: south.edgeId }, north, west] }, 'edges.1.edgeId'],
  [
    '跨角拼边',
    { edges: [{ ...south, spans: [...south.spans, ...east.spans] }, north, west] },
    'edges.0.spans.1',
  ],
  ['失围残留', { enclosureStatus: 'open' }, 'edges'],
  ['非法编号', { number: 1.5 }, 'number'],
  ['错误父级', { parentId: 'AB' }, 'parentId'],
  ['地面偏移', { floor: { elevation: 1 } }, 'floor.elevation'],
  ['顶面无效', { ceiling: { height: 0 } }, 'ceiling.height'],
  ['墙顶不齐', { ceiling: { height: 3 } }, 'ceiling.height'],
]

test.each(invalidRooms)(
  'M5-2a %s 在加载和提交时均拒绝且定位字段',
  /** patch 构造坏值，path 是预期字段 */ (_, patch, path) => {
    const { document, room } = fixture()
    const store = loadSceneDocument(document, registry)
    const before = store.getState()
    const invalid = { ...room, ...patch }
    document.nodes[room.id] = invalid
    const result = store.addNode(invalid)
    if (result.success) throw new Error('无效房间不应通过校验')
    const location = 'nodes.' + room.id + '.' + path
    expect(sceneFileError(result.error)).toContain(location)
    expect(store.getState()).toBe(before)
    try {
      openSceneFile(JSON.stringify(document), registry)
      expect.fail('损坏文件不应打开')
    } catch (error) {
      expect(sceneFileError(error)).toContain(location)
    }
  },
)

test('M5-2a 墙网未变时可改名，非首墙修改和新增隔墙仍必须重新求面', /** 复用几何不能绕过净区检查 */ () => {
  const { document, room, wall } = fixture()
  document.nodes[room.id] = room
  const store = loadSceneDocument(document, registry)
  expect(store.updateNode(room.id, { name: '起居室' })).toBe(true)
  const before = store.getState()
  expect(store.updateNode('CD', { thickness: 8 })).toBe(false)
  expect(store.addNode(wall('V', [3, 0], [3, 4])).success).toBe(false)
  expect(store.getState()).toBe(before)
  expect(store.updateNode('AB', { end: [7, 0] })).toBe(true)
  expect(store.getState().nodes[room.id]).toBe(before.nodes[room.id])
})

test('M5-2a 同层重号、重复认领、异层引用和无净区均不能通过文档校验', /** 直接走公共校验入口 */ () => {
  const { document, room, upper } = fixture()
  document.nodes[room.id] = room
  /** path 为当前坏数据对应的节点字段 */
  function rejected(path: string) {
    const result = validateSceneDocument(document, registry)
    if (result.success) throw new Error('无效文档不应通过校验')
    expect(sceneFileError(result.error)).toContain(path)
  }
  document.nodes.second = { ...room, id: 'second' }
  rejected('nodes.second.number')
  document.nodes.second.number = 17
  rejected('nodes.second.edges')
  delete document.nodes.second
  document.nodes.AB!.parentId = upper
  rejected('nodes.room_a.edges.0.spans.0.wallId')
  document.nodes.AB!.parentId = room.parentId
  document.nodes.AB!.thickness = 5
  document.nodes.CD!.thickness = 5
  rejected('nodes.room_a.edges')
})

test('M5-2a 室内孤墙半厚下溢时不能把整间当作可用净区', /** 旧数据允许极薄墙，房间校验不得漏掉无法量测的墙 */ () => {
  const { document, room, wall } = fixture()
  document.nodes.thin = { ...wall('thin', [2, 2], [4, 2]), thickness: Number.MIN_VALUE }
  const store = loadSceneDocument(document, registry)
  expect(store.addNode(room).success).toBe(false)
  expect(store.updateNode('thin', { start: [2, 5], end: [4, 5] })).toBe(true)
  expect(store.addNode(room).success).toBe(true)
})

test('M5-2a 已关联墙被改坏时不发布，保留原有重做分支', /** 复核所有已存在的房间，不只检查被改节点 */ () => {
  const { document, room } = fixture()
  document.nodes[room.id] = room
  const store = loadSceneDocument(document, registry)
  expect(store.updateNode(room.id, { name: '新名称' })).toBe(true)
  expect(store.undo()).toBe(true)
  const before = store.getState()
  const history = store.getHistoryState()
  const publish = vi.fn()
  store.subscribe(publish)
  expect(store.updateNode('AB', { height: 3 })).toBe(false)
  expect(store.applyNodeChanges([], [], ['DA']).success).toBe(false)
  expect(store.updateNode('AB', { end: [5, 0] })).toBe(false)
  expect(store.getState()).toBe(before)
  expect(store.getHistoryState()).toBe(history)
  expect(publish).not.toHaveBeenCalled()
  expect(store.redo()).toBe(true)
  expect(store.getState().nodes[room.id]!.name).toBe('新名称')
})

test.each([1, 2] as const)(
  'M5-2a v%i 闭环迁移不自动建房，也不接管同名类型',
  /** version 标明旧档来源 */ (version) => {
    const { document, room } = fixture()
    const old = { ...document, schemaVersion: version }
    old.nodes.AB!.custom = { room: '原扩展字段' }
    const before = structuredClone(old)
    const loaded = loadSceneDocument(old, registry)
    expect(loaded.getState()).toEqual({ ...old, schemaVersion: 3 })
    expect(old).toEqual(before)
    old.nodes[room.id] = room
    expect(/** 旧版本中尚未定义此类节点 */ () => loadSceneDocument(old, registry)).toThrow(
      'nodes.room_a.type',
    )
  },
)

test('M5-2b 补墙和新房一次发布，失败不占号，撤销重做与 v3 重开保留身份', /** 旧档保留一圈无主墙 */ () => {
  const { document, room, wall } = fixture()
  const level = room.parentId
  const store = loadSceneDocument({ ...document, schemaVersion: 2 }, registry)
  const sides = [
    wall('EF', [10, 0], [16, 0]),
    wall('GF', [16, 6], [16, 0]),
    wall('GH', [16, 6], [10, 6]),
  ]
  expect(store.addNodes(sides).success).toBe(true)
  const before = store.getState()
  const history = store.getHistoryState()
  const publish = vi.fn()
  store.subscribe(publish)
  const last = wall('HE', [10, 6], [10, 0])
  /** 每次确认均从当前快照和待补墙重新规划，不提前占号 */
  function plan() {
    const additions = planRoomAdditions(level, 4, Object.values(store.getState().nodes), [last])
    expect(additions).toHaveLength(1)
    return additions[0]!
  }
  const rejected = plan()
  expect(rejected.number).toBe(1)
  const invalid = { ...rejected, ceiling: { height: 3 } }
  expect(store.applyNodeChanges([last, invalid], []).success).toBe(false)
  expect(store.getState()).toBe(before)
  expect(store.getHistoryState()).toBe(history)
  expect(publish).not.toHaveBeenCalled()

  const created = plan()
  expect(created.number).toBe(1)
  expect(store.applyNodeChanges([last, created], []).success).toBe(true)
  expect(publish).toHaveBeenCalledTimes(1)
  const after = store.getState()
  expect(after.nodes[created.id]).toEqual(created)
  expect(after.nodes.HE).toEqual(last)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(after)
  const reopened = openSceneFile(serializeSceneFile(after), registry).getState()
  expect(reopened).toEqual(after)
  const nodes = Object.values(reopened.nodes)
  expect(planRoomAdditions(level, 4, nodes, [last])).toEqual([])
  expect(planRoomAdditions(level, 4, nodes, [wall('far', [20, 0], [22, 0])])).toEqual([])
})
