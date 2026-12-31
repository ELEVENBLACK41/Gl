/** 验证独立墙环的顺序、原墙有向距离、楼层隔离与只读查询 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import { expect, test } from 'vitest'
import { getRoomBoundaries } from '../src/room/room-boundary.js'
import { planRoomAdditions } from '../src/room/room-creation.js'
import { containsPoint, getRoomInteriors } from '../src/room/room-interior.js'
import { createWallNode } from '../src/wall/create.js'
import { wallJunctionTolerance } from '../src/wall/wall-junctions.js'
import { buildWallNetwork } from '../src/wall/wall-network.js'

/** id 用于核对原墙身份，start、end 是按存储方向给出的楼层局部端点 */
function wall(id: string, start: FloorPlanPoint, end: FloorPlanPoint) {
  return { ...createWallNode({ parentId: 'floor', start, end, height: 4 }), id }
}

const a = [0, 0] as const
const b = [6, 0] as const
const c = [6, 4] as const
const d = [0, 4] as const
const rectangle = [wall('AB', a, b), wall('CB', c, b), wall('CD', c, d), wall('AD', a, d)]

test('M5-1a 独立矩形保持环序与原墙米制方向', /** 遍历四面墙的全部端序组合 */ () => {
  for (const angle of [0, 0.41]) {
    /** point 旋转后平移到远离原点的楼层坐标 */
    function transform([x, z]: FloorPlanPoint): FloorPlanPoint {
      return [
        x * Math.cos(angle) - z * Math.sin(angle) + 128,
        x * Math.sin(angle) + z * Math.cos(angle) - 64,
      ]
    }
    for (let mask = 0; mask < 16; mask++) {
      const walls = rectangle.map(
        /** 第 i 位决定是否翻转对应原墙 */ ({ id, start, end }, i) =>
          mask & (1 << i)
            ? wall(id, transform(end), transform(start))
            : wall(id, transform(start), transform(end)),
      )
      const rooms = getRoomBoundaries([walls[2]!, walls[0]!, walls[3]!, walls[1]!])
      expect(rooms).toHaveLength(1)
      const { referenceArea, spans } = rooms[0]!
      expect(referenceArea).toBeCloseTo(24, 10)
      expect(spans).toHaveLength(4)
      const first = spans.findIndex(
        /** 只对齐环首，不重排其他区间 */ (span) => span.wallId === 'AB',
      )
      let perimeter = 0
      for (const [i, side] of rectangle.entries()) {
        const { wallId, from, to } = spans[(first + i) % spans.length]!
        const length = i % 2 ? 4 : 6
        const reverse = Boolean(mask & (1 << i)) !== (i % 2 === 1)
        expect(wallId).toBe(side.id)
        expect(from).toBeCloseTo(reverse ? length : 0, 10)
        expect(to).toBeCloseTo(reverse ? 0 : length, 10)
        perimeter += Math.abs(to - from)
      }
      expect(perimeter).toBeCloseTo(20, 10)
    }
  }
})

test('M5-1a 同址两层各自闭合，查询不改写正式墙与 S3 连接结果', /** 两层使用不同的正式 ID */ () => {
  const upper = rectangle.map(
    /** 复用墙形，改变归属和身份 */ (side) => ({
      ...side,
      id: `upper-${side.id}`,
      parentId: 'upper',
    }),
  )
  const walls = [...rectangle, ...upper]
  const before = structuredClone(walls)
  const connections = buildWallNetwork(walls)('AB')
  const rooms = getRoomBoundaries(walls)
  expect(rooms).toHaveLength(2)
  for (const [level, sides] of [
    ['floor', rectangle],
    ['upper', upper],
  ] as const) {
    const room = rooms.find(/** 以楼层定位，不能依赖遍历次序 */ (item) => item.levelId === level)!
    expect(room.referenceArea).toBe(24)
    expect(room.spans.map(/** 读取原墙 ID */ (span) => span.wallId).sort()).toEqual(
      sides.map(/** 按层核对整圈墙的身份 */ (side) => side.id).sort(),
    )
  }
  expect(walls).toEqual(before)
  expect(buildWallNetwork(walls)('AB')).toEqual(connections)
})

test('M5-1a 开口、跨层、悬臂和共线折返均不能产生有界面', /** 缺口大于正式墙网接点容差 */ () => {
  const open = rectangle.slice(0, 3)
  expect(getRoomBoundaries(open)).toEqual([])
  expect(getRoomBoundaries([...open, wall('AD', [0, wallJunctionTolerance * 2], d)])).toEqual([])
  expect(getRoomBoundaries([...open, { ...rectangle[3]!, parentId: 'upper' }])).toEqual([])
  expect(getRoomBoundaries([wall('AB', a, b), wall('tail', [3, 0], [3, 2])])).toEqual([])
  expect(
    getRoomBoundaries([wall('AB', a, b), wall('BE', b, [3, 0]), wall('EA', [3, 0], a)]),
  ).toEqual([])
})

test('M5-1c 外伸支墙不分室，穿越两边的墙分室，弧墙仍不按弦闭合', /** 原 M5-1a 限制随分支识别解除 */ () => {
  const outside = getRoomBoundaries([...rectangle, wall('branch', a, [-1, -1])])
  expect(outside).toHaveLength(1)
  expect(outside[0]!.spans).toHaveLength(4)
  const divided = getRoomBoundaries([...rectangle, wall('cross', [2, -1], [2, 5])])
  expect(divided).toHaveLength(2)
  for (const room of divided) {
    const span = room.spans.find(/** 交叉墙两端各有一米在房外 */ (span) => span.wallId === 'cross')!
    expect([span.from, span.to].sort()).toEqual([1, 5])
  }
})

test('M5-4b 弧带超出采样预算时不能按弦建房', /** 直线替代时本可闭合，弧线必须明确放弃该面 */ () => {
  const arc = { ...wall('arc', [0, 0], [100000, 0]), curveOffset: 50000 }
  const rest = [
    wall('right', [100000, 0], [100000, 4]),
    wall('back', [100000, 4], [0, 4]),
    wall('left', [0, 4], [0, 0]),
  ]
  expect(planRoomAdditions('floor', 4, [arc], rest)).toEqual([])
  const straight = { ...arc, curveOffset: 0 }
  expect(planRoomAdditions('floor', 4, [straight], rest)).toHaveLength(1)
})

test.each([0.05, 0.5, 1, 1.5, -0.05, -0.5, -1, -1.5])(
  'M5-4b 弓高 %s m 的反向存储不改变净区，参考面积与弧长按圆弓解析式计算',
  /** rise 为 AB 有向弓高，净区左右界在 x=0.1、5.9，顶边在 z=3.9 */
  (rise) => {
    const sign = Math.sign(rise)
    const s = Math.abs(rise)
    const radius = (9 + s * s) / (2 * s)
    const angle = 2 * Math.asin(3 / radius)
    const r = radius - sign * 0.1
    const sweep = 2 * Math.asin(2.9 / r)
    const z = sign * (radius - s - Math.sqrt(r * r - 2.9 ** 2))
    const area = 5.8 * (3.9 - z) + sign * r * r * (sweep - Math.sin(sweep)) / 2
    for (const reverse of [false, true]) {
      const arc = reverse ? { ...wall('AB', b, a), curveOffset: -rise } : { ...rectangle[0]!, curveOffset: rise }
      const walls = [arc, ...rectangle.slice(1)]
      const [face] = getRoomInteriors(walls)
      if (face?.status !== 'ready') throw new Error(face?.reason ?? '未识别弧墙环')
      const span = face.boundary.spans.find(/** 仅核对中心弧 */ (part) => part.wallId === 'AB')!
      expect(span.to - span.from).toBeCloseTo((reverse ? -1 : 1) * radius * angle, 10)
      expect(face.boundary.referenceArea).toBeCloseTo(24 + sign * radius ** 2 * (angle - Math.sin(angle)) / 2, 9)
      expect(Math.abs(face.area - area)).toBeLessThan(0.0035)
      expect(containsPoint(face.footprint.outer, face.anchor)).toBe(true)
      expect(containsPoint(face.footprint.outer, [3, 0.1 - rise / 2])).toBe(rise > 0)
      expect(planRoomAdditions('floor', 4, [arc], walls.slice(1))[0]?.edges).toHaveLength(4)
    }
  },
)

test.each([
  wall('共线重叠', [3, 0], [4, 0]),
  wall('短臂交叉', [3, -0.05], [3, 2]),
  { ...wall('异高交叉', [3, -1], [3, 2]), height: 3 },
])(
  'M5-1a 墙网未切分的 $id 仍影响独立性',
  /** other 与 AB 相交，放到另一层后不再影响本层 */ (other) => {
    expect(getRoomBoundaries([...rectangle, other])).toEqual([])
    expect(getRoomBoundaries([...rectangle, { ...other, parentId: 'upper' }])).toHaveLength(1)
  },
)

test('M5-1a 三角形按同一规则追面，不限定四条边', /** 直角三角形中心线边长为 6、4 和其斜边 */ () => {
  const rooms = getRoomBoundaries([wall('AB', a, b), wall('CB', c, b), wall('CA', c, a)])
  expect(rooms).toHaveLength(1)
  expect(rooms[0]!.referenceArea).toBe(12)
  expect(rooms[0]!.spans).toHaveLength(3)
  expect(rooms[0]!.spans).toContainEqual({ wallId: 'CB', from: 4, to: 0 })
})
