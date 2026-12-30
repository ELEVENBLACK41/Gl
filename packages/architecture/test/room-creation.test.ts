/** 验证只新增直墙时的独立矩形建房、边界身份与同层编号 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import { expect, test } from 'vitest'
import { planRoomAdditions } from '../src/room/room-creation.js'
import { getRoomInteriors } from '../src/room/room-interior.js'
import type { RoomNode } from '../src/room/schema.js'
import { createWallNode } from '../src/wall/create.js'
import { buildRectangleWallSegments } from '../src/wall/draft.js'
import {
  createWallPolygonChanges,
  createWallPolygonValidator,
} from '../src/wall/polygon-wall-network.js'

/** start、end 沿用原墙端序，统一使用四米层高与默认墙厚 */
function wall(start: FloorPlanPoint, end: FloorPlanPoint) {
  return createWallNode({ parentId: 'floor', height: 4, start, end })
}

/** x、z 为六米矩形的起点，沿正式绘墙路径只补齐已有墙之间的缺口 */
function rectangle(x = 0, z = 0, existing: ReturnType<typeof wall>[] = []) {
  const validate = createWallPolygonValidator(existing, 'floor')
  const plan = validate([[x, z]], [x + 6, z + 6], 'rectangle')
  if (plan.kind !== 'close') throw new Error('矩形应能闭合')
  const changes = createWallPolygonChanges('floor', 4, plan)
  expect(changes.replacements).toEqual([])
  return changes.additions
}

test('M5-2b 一笔矩形与逐边闭合得到同一净区，复用已有反向墙', /** 同时检查正式边界与默认表面 */ () => {
  const borrowed = wall([6, 0], [0, 0])
  const added = rectangle(0, 0, [borrowed])
  expect(added).toHaveLength(3)
  const walls = [borrowed, ...added]
  const before = structuredClone(walls)
  expect(planRoomAdditions('floor', 4, [], walls.slice(0, 3))).toEqual([])
  for (const n of [0, 1, 3]) {
    const rooms = planRoomAdditions('floor', 4, walls.slice(0, n), walls.slice(n))
    expect(rooms).toHaveLength(1)
    const room = rooms[0]!
    expect(room).toMatchObject({
      type: 'architecture:room',
      parentId: 'floor',
      number: 1,
      enclosureStatus: 'enclosed',
      floor: { elevation: 0 },
      ceiling: { height: 4 },
    })
    expect(room).not.toHaveProperty('area')
    expect(room.edges).toHaveLength(4)
    expect(new Set(room.edges.map(/** 逻辑边各自有身份 */ (edge) => edge.edgeId)).size).toBe(4)
    const spans = room.edges.flatMap(/** 只读取正式有向区间 */ (edge) => edge.spans)
    expect(spans).toContainEqual({ wallId: borrowed.id, from: 6, to: 0 })
    expect(spans.map(/** 保留原墙身份 */ (span) => span.wallId).sort()).toEqual(
      walls.map(/** 对照实际墙网 */ (side) => side.id).sort(),
    )
  }
  expect(getRoomInteriors(walls)[0]).toMatchObject({
    status: 'ready',
    area: expect.closeTo(33.64, 9),
  })
  expect(walls).toEqual(before)
})

test('M5-2b 旋转矩形的同一直边可以借用两段旧墙，环首在分段点也只生成四条逻辑边', /** 交替反向并打乱顺序 */ () => {
  const a = wall([1.5, 2], [0, 0])
  const b = wall([1.5, 2], [3, 4])
  const rooms = planRoomAdditions(
    'floor',
    4,
    [a, b],
    [wall([-1, 7], [-4, 3]), wall([-4, 3], [0, 0]), wall([3, 4], [-1, 7])],
  )
  expect(rooms).toHaveLength(1)
  expect(rooms[0]!.edges).toHaveLength(4)
  expect(rooms[0]!.edges).toContainEqual({
    edgeId: expect.any(String),
    spans: [
      { wallId: a.id, from: 2.5, to: 0 },
      { wallId: b.id, from: 0, to: 2.5 },
    ],
  })
})

test('M5-2b 分段点的浮点偏差不能把直边截成两条逻辑边', /** 西侧中点的 X 略小于两端 */ () => {
  const mid: FloorPlanPoint = [-1e-15, 3]
  const west = [wall([0, 6], mid), wall(mid, [0, 0])]
  const rooms = planRoomAdditions('floor', 4, west, rectangle().slice(0, 3))
  expect(rooms).toHaveLength(1)
  expect(rooms[0]!.edges).toHaveLength(4)
  expect(rooms[0]!.edges[3]!.spans).toHaveLength(2)
})

test('M5-2b 旧闭环不补建，同层失围占号，多个新房按位置取最小空号', /** 反序输入不得改变分配次序 */ () => {
  const old = rectangle()
  const open: RoomNode = {
    id: 'open',
    parentId: 'floor',
    type: 'architecture:room',
    number: 1,
    enclosureStatus: 'open',
    edges: [],
    floor: { elevation: 0 },
    ceiling: { height: 4 },
  }
  const nodes = [
    ...old,
    open,
    { ...open, id: 'upper', parentId: 'upper', number: 2 },
    { ...open, id: 'third', number: 3 },
  ]
  const left = rectangle(10, 0)
  const right = rectangle(20, 0)
  expect(planRoomAdditions('floor', 4, nodes, [left[0]!])).toEqual([])
  for (const additions of [[...right, ...left], [...left, ...right].reverse()]) {
    const rooms = planRoomAdditions('floor', 4, nodes, additions)
    expect(rooms.map(/** 核对实际分配顺序 */ (room) => room.number)).toEqual([2, 4])
    for (const [i, group] of [left, right].entries()) {
      const ids = new Set(group.map(/** 以墙身份定位对应房间 */ (side) => side.id))
      expect(ids.has(rooms[i]!.edges[0]!.spans[0]!.wallId)).toBe(true)
    }
  }
})

test('M5-2b 排除跨层、墙顶不齐、空净区、非矩形以及分支墙网', /** 不以四个顶点替代正交和净区检查 */ () => {
  const walls = rectangle()
  const other = { ...walls[0]!, parentId: 'upper' }
  const narrow = buildRectangleWallSegments([0, 0], [6, 0.2]).map(
    /** 墙厚刚好耗尽净深 */ ({ start, end }) => wall(start, end),
  )
  expect(planRoomAdditions('floor', 3, [], walls)).toEqual([])
  for (const additions of [
    [other, ...walls.slice(1)],
    [{ ...walls[0]!, height: 3 }, ...walls.slice(1)],
    narrow,
    [wall([0, 0], [6, 0]), wall([6, 0], [7, 6]), wall([7, 6], [0, 6]), wall([0, 6], [0, 0])],
    [...walls, wall([3, 0], [3, 6])],
    [...walls, wall([2, 2], [4, 2])],
  ])
    expect(planRoomAdditions('floor', 4, [], additions)).toEqual([])
})
