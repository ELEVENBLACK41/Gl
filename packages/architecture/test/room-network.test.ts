/** 验证楼层直墙网分室、墙侧归属、实际净区与 S3 拓扑的一致性 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import { expect, test } from 'vitest'
import { getRoomAdjacencies } from '../src/room/room-adjacency.js'
import { getRoomBoundaries, type RoomBoundary } from '../src/room/room-boundary.js'
import { getGroupedInteriors } from '../src/room/room-face-groups.js'
import { getRoomInteriors } from '../src/room/room-interior.js'
import { createWallNode } from '../src/wall/create.js'
import { buildWallNetwork } from '../src/wall/wall-network.js'

/** id 标记正式墙，start、end 按存档方向给出楼层米制坐标 */
function wall(id: string, start: FloorPlanPoint, end: FloorPlanPoint) {
  return { ...createWallNode({ parentId: 'floor', height: 4, start, end }), id }
}

/** 取四房样例的 X、Z 分界，split 指定每个接点是否已落成正式墙段 */
function grid(split: boolean) {
  const xs = [0, 2.2, 4.59]
  const zs = [0, 4.2, 8.4]
  const walls = []
  for (const [i, x] of xs.entries()) {
    for (const j of split ? [0, 1] : [0]) {
      const k = split ? j + 1 : 2
      walls.push(wall('v' + i + j, [x, zs[j]!], [x, zs[k]!]))
      walls.push(wall('h' + i + j, [xs[j]!, zs[i]!], [xs[k]!, zs[i]!]))
    }
  }
  return walls
}

/** rooms 为同一文档的临时面，返回通过同侧占用检查的共墙区间 */
function shared(rooms: RoomBoundary[]) {
  const result = getRoomAdjacencies(rooms)
  if (result.status !== 'ready') throw new Error(result.reason)
  return result.adjacencies
}

for (const split of [false, true]) {
  test(`M5-1c 四房正式分段 ${split}，方向与输入顺序不改变面积和邻接`, /** 长墙与正式小段应得到相同分区 */ () => {
    for (const angle of [0, 0.41]) {
      /** point 使用与原始墙一致的旋转和平移 */
      function rotate([x, z]: FloorPlanPoint): FloorPlanPoint {
        return [
          23 + x * Math.cos(angle) - z * Math.sin(angle),
          -19 + x * Math.sin(angle) + z * Math.cos(angle),
        ]
      }
      for (const reverse of [false, true]) {
        const walls = grid(split).map(
          /** 翻转交替墙，覆盖共墙左右侧互换 */ (side, i) => {
            const flip = reverse && i % 2 === 0
            return wall(
              side.id,
              rotate(flip ? side.end : side.start),
              rotate(flip ? side.start : side.end),
            )
          },
        )
        if (reverse) walls.reverse()
        const before = structuredClone(walls)
        const rooms = getRoomInteriors(walls)
        expect(walls).toEqual(before)
        expect(rooms).toHaveLength(4)
        const areas = []
        for (const room of rooms) {
          if (room.status !== 'ready') throw new Error(room.reason)
          areas.push(room.area)
          expect(room.boundary.spans).toHaveLength(4)
        }
        areas.sort(/** 只对照面积集合，不靠面序分配身份 */ (a, b) => a - b)
        for (const [i, area] of areas.entries()) expect(area).toBeCloseTo(i < 2 ? 8 : 8.76, 9)
        const neighbors = shared(rooms.map(/** 读取实际房间的参考边界 */ (room) => room.boundary))
        expect(neighbors).toHaveLength(4)
        const inspect = buildWallNetwork(walls)
        for (const edge of neighbors) {
          expect(edge.left).not.toBe(edge.right)
          expect(edge.wallId[1]).toBe('1')
          expect(inspect(edge.wallId)!.parts).toHaveLength(split ? 1 : 2)
          for (const part of inspect(edge.wallId)!.parts) expect(part.closedSides).toBe(2)
          if (edge.wallId.startsWith('v')) expect(edge.to - edge.from).toBeCloseTo(4.2, 9)
        }
        if (!split) {
          const long = neighbors.filter(
            /** 横墙保留原 ID 和以原起点量取的站距 */ (edge) => edge.wallId === 'h10',
          )
          expect(long).toHaveLength(2)
          expect(long[0]!.from).toBe(0)
          expect(long[0]!.to).toBeCloseTo(2.2, 9)
          expect(long[1]!.from).toBe(long[0]!.to)
          expect(long[1]!.to).toBeCloseTo(4.59, 9)
        }
      }
    }
  })
}

const frame = [
  wall('AB', [0, 0], [6, 0]),
  wall('BC', [6, 0], [6, 4]),
  wall('CD', [6, 4], [0, 4]),
  wall('DA', [0, 4], [0, 0]),
]

test('M5-1c 长墙右半段未切出的交叉不应排除左房', /** 右侧短臂没有可用接角，仅拒绝受影响区间 */ () => {
  const rooms = getRoomInteriors([
    ...frame,
    wall('V', [3, 0], [3, 4]),
    wall('short', [5, -0.05], [5, 1]),
  ])
  expect(rooms).toHaveLength(1)
  expect(rooms[0]).toMatchObject({ status: 'ready', area: expect.closeTo(10.64, 9) })
})

test('M5-1c 异厚共线墙按实际端盖补齐背面台阶', /** 同一接缝在无分支和带 T 接时均保留两侧真实墙面 */ () => {
  const sides = [
    ...frame,
    { ...wall('thick', [3, 2], [3, 0]), thickness: 0.3 },
    wall('thin', [3, 2], [3, 4]),
  ]
  for (const branched of [false, true]) {
    const rooms = getRoomInteriors(branched ? [...sides, wall('H', [3, 2], [6, 2])] : sides)
    expect(rooms).toHaveLength(branched ? 3 : 2)
    for (const room of rooms) {
      if (room.status !== 'ready') throw new Error(room.reason)
      if (room.anchor[0] < 3) {
        expect(room.footprint.outer).toContainEqual([2.85, 2])
        expect(room.footprint.outer).toContainEqual([2.9, 2])
        expect(room.area).toBeCloseTo(10.545, 10)
      } else {
        expect(room.area).toBeCloseTo(branched ? (room.anchor[1] < 2 ? 4.95 : 5.04) : 10.545, 10)
      }
    }
  }
})

test('M5-1c T 形分隔的一面长墙分别邻接两间房', /** 西侧房间跨过 T 点，东侧两间共用横墙 */ () => {
  const rooms = getRoomInteriors([...frame, wall('V', [3, 0], [3, 4]), wall('H', [3, 2], [6, 2])])
  expect(rooms).toHaveLength(3)
  const edges = shared(rooms.map(/** 对应同一墙网 */ (room) => room.boundary))
  expect(edges).toHaveLength(3)
  const [a, b] = edges.filter(/** 原墙正向左侧为西侧 */ (edge) => edge.wallId === 'V')
  expect(a!.left).toBe(b!.left)
  expect(a!.right).not.toBe(b!.right)
  expect([a!.from, a!.to, b!.from, b!.to]).toEqual([0, 2, 2, 4])
  for (const room of rooms) {
    if (room.status !== 'ready') throw new Error(room.reason)
    expect(room.area).toBeCloseTo(room.boundary === a!.left ? 10.64 : 5.04, 10)
  }
})

test('M5-1c 往返的支墙不分室，净区扣除墙身一次，锚点避开墙体', /** 支墙中心线长 3 m，伸入净区 2.9 m */ () => {
  for (const reverse of [false, true]) {
    const branch = reverse ? wall('spur', [3, 3], [3, 0]) : wall('spur', [3, 0], [3, 3])
    const walls = [...frame, branch]
    const rooms = getRoomInteriors(walls)
    expect(rooms).toHaveLength(1)
    const room = rooms[0]!
    if (room.status !== 'ready') throw new Error(room.reason)
    expect(buildWallNetwork(walls)('spur')!.parts[0]!.closedSides).toBe(0)
    expect(room.boundary.referenceArea).toBe(24)
    expect(room.boundary.spans.some(/** 支墙不能参与邻接 */ (s) => s.wallId === 'spur')).toBe(false)
    expect(room.area).toBeCloseTo(22.04 - 2.9 * 0.2, 10)
    expect(room.anchor[1] > 3 || Math.abs(room.anchor[0] - 3) > 0.1).toBe(true)
    expect(shared([room.boundary])).toEqual([])
  }
})

test('M5-1c 拒绝同侧区间重叠，异侧只按正长度交集建立邻接', /** 按真实区间构造冲突与端点接触 */ () => {
  const room = getRoomBoundaries(frame)[0]!
  /** from、to 表示原墙有向距离 */
  function side(from: number, to: number) {
    return { ...room, spans: [{ wallId: 'AB', from, to }] }
  }
  expect(getRoomAdjacencies([side(0, 4), side(3, 6)])).toMatchObject({
    status: 'invalid',
    wallId: 'AB',
  })
  expect(getRoomAdjacencies([side(6, 3), side(4, 0)])).toMatchObject({
    status: 'invalid',
    wallId: 'AB',
  })
  expect(shared([side(0, 3), side(6, 3)])).toEqual([])
  expect(shared([side(0, 6), side(3, 0), side(6, 3)])).toHaveLength(2)
  expect(getRoomBoundaries([...frame, wall('overlap', [0, 0], [2, 0])])).toEqual([])
})

/** 同一组冻结墙反复增减邻墙，直接对照原整层求解，包括无效原因、分段方向和支墙回程 */
test('独立墙组与整层追面一致，嵌套、邻接和未切交点不会丢失', () => {
  /** dx、dz 为整体平移量，scale 控制内外环大小，prefix 保持各环身份独立 */
  function outline(prefix: string, dx: number, dz: number, scale = 1) {
    return frame.map(
      /** side 为矩形外框的一条有向边 */
      (side) => wall(prefix + side.id,
        [dx + side.start[0] * scale, dz + side.start[1] * scale],
        [dx + side.end[0] * scale, dz + side.end[1] * scale]),
    )
  }
  const base = [...outline('far', 20, 0), ...outline('lower', 0, 9), ...outline('near', 0, 0)]
  /** 同一层的面输出顺序不参与认领，按原环首墙和站距配对 */
  function ordered(rooms: ReturnType<typeof getRoomInteriors>) {
    return rooms.sort(/** a、b 为原始有向边界 */ (a, b) =>
      JSON.stringify(a.boundary.spans).localeCompare(JSON.stringify(b.boundary.spans)))
  }
  const partition = wall('partition', [3, 4], [3, 0])
  for (const extra of [
    [], [partition], [wall('stub', [3, 0], [3, 2])], outline('hole', 1, 1, 0.25),
    [partition, wall('cross', [0, 2], [6, 2])],
    [wall('close', [3, 1e-9], [3, 2])], [wall('slant', [0, 0], [1, 2])],
    [{ ...wall('arc', [1, 1], [4, 1]), curveOffset: 0.5 }], [],
  ]) {
    const walls = [...base, ...extra]
    for (const side of walls) {
      Object.freeze(side.start)
      Object.freeze(side.end)
      Object.freeze(side)
    }
    const original = [...walls]
    expect(ordered(getGroupedInteriors(walls))).toEqual(ordered(getRoomInteriors(walls)))
    expect(walls).toEqual(original)
  }
})
