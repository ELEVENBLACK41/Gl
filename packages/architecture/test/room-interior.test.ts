/** 验证实际接角墙面围成的净区、净距、内部锚点和无有效净空时的结果 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, measurePlanSegment } from '@gl/core'
import { expect, test } from 'vitest'
import { containsPoint, getRoomInteriors } from '../src/room/room-interior.js'
import { createWallNode } from '../src/wall/create.js'
import { buildJoinedWallPlans } from '../src/wall/joins.js'
import type { WallNode } from '../src/wall/schema.js'

/** points 按环序给出中心线角点，厚度与楼层使用同一组基准值 */
function enclose(points: readonly FloorPlanPoint[]) {
  return points.map(
    /** start 与下一个角点构成一面正式墙 */ (start, i) =>
      createWallNode({
        parentId: 'floor',
        height: 4,
        start,
        end: points[(i + 1) % points.length]!,
      }),
  )
}

/** walls 应只围合一间有效房间，复用正式接角结果并核对输入没有被修改 */
function singleRoom(walls: WallNode[]) {
  const plans = buildJoinedWallPlans(walls)
  const before = structuredClone({ walls, plans })
  const rooms = getRoomInteriors(walls, plans)
  expect({ walls, plans }).toEqual(before)
  expect(rooms).toHaveLength(1)
  const room = rooms[0]!
  if (room.status !== 'ready') throw new Error(room.reason)
  return room
}

/** actual 和 expected 均是未舍入的楼层局部坐标 */
function checkPoint(actual: FloorPlanPoint, expected: FloorPlanPoint) {
  expect(actual[0]).toBeCloseTo(expected[0], 8)
  expect(actual[1]).toBeCloseTo(expected[1], 8)
}

for (const thickness of [0.2, 0.3]) {
  test(`M5-1b 长墙厚 ${thickness} m 时沿有向区间核对四角、净距与面积`, /** 旋转、平移后反转任意墙 */ () => {
    for (const angle of [0, 0.41]) {
      /** point 使用相同刚体变换，远离原点以排查直接累加世界坐标的误差 */
      function transform([x, z]: FloorPlanPoint): FloorPlanPoint {
        return [
          x * Math.cos(angle) - z * Math.sin(angle) + 100000,
          x * Math.sin(angle) + z * Math.cos(angle) - 50000,
        ]
      }
      const walls = enclose([
        transform([0, 0]),
        transform([6, 0]),
        transform([6, 4]),
        transform([0, 4]),
      ])
      walls[0]!.thickness = thickness
      const inset = thickness / 2
      const corners = [
        transform([0.1, inset]),
        transform([5.9, inset]),
        transform([5.9, 3.9]),
        transform([0.1, 3.9]),
      ]
      for (let mask = 0; mask < 16; mask++) {
        const sides = walls.map(
          /** 第 i 位翻转第 i 面墙，保持正式 ID */ (wall, i) =>
            mask & (1 << i) ? { ...wall, start: wall.end, end: wall.start } : wall,
        )
        const { boundary, area, footprint, anchor } = singleRoom([
          sides[2]!,
          sides[1]!,
          sides[3]!,
          sides[0]!,
        ])
        expect(boundary.referenceArea).toBeCloseTo(24, 8)
        expect(area).toBeCloseTo(thickness === 0.2 ? 22.04 : 21.75, 8)
        checkPoint(anchor, transform([3, (inset + 3.9) / 2]))
        expect(footprint.outer).toHaveLength(4)
        for (const [i, span] of boundary.spans.entries()) {
          const index = walls.findIndex(
            /** 按墙 ID 对齐两次计算的环首 */ (wall) => wall.id === span.wallId,
          )
          const start = footprint.outer[i]!
          checkPoint(start, corners[index]!)
          const edge = measurePlanSegment(start, footprint.outer[(i + 1) % 4]!)!
          expect(edge.length).toBeCloseTo(index % 2 === 0 ? 5.8 : 3.9 - inset, 8)
        }
      }
    }
  })
}

test('M5-1b 三四五三角形保留内心，斜边反向后面积不变', /** 内切圆半径从 1 m 变成 0.9 m */ () => {
  const walls = enclose([
    [0, 0],
    [4, 0],
    [0, 3],
  ])
  for (const reverse of [false, true]) {
    const slope = walls[1]!
    const room = singleRoom([
      walls[2]!,
      reverse ? { ...slope, start: slope.end, end: slope.start } : slope,
      walls[0]!,
    ])
    expect(room.area).toBeCloseTo(4.86, 10)
    checkPoint(room.anchor, [1, 1])
    expect(room.footprint.outer).toHaveLength(3)
  }
})

test('M5-1b 净空耗尽后既无面积也无锚点，仍保留失败的原边界', /** 覆盖刚好贴合、挤穿与斜角限长 */ () => {
  const triangle = enclose([
    [0, 0],
    [4, 0],
    [0, 3],
  ])
  for (const wall of triangle) wall.thickness = 2
  for (const walls of [
    enclose([
      [0, 0],
      [4, 0],
      [4, 0.2],
      [0, 0.2],
    ]),
    enclose([
      [0, 0],
      [4, 0],
      [4, 0.15],
      [0, 0.15],
    ]),
    triangle,
  ]) {
    const rooms = getRoomInteriors(walls)
    expect(rooms).toHaveLength(1)
    expect(rooms[0]).toMatchObject({ status: 'invalid', reason: expect.any(String) })
    expect(rooms[0]!.boundary.spans).toHaveLength(walls.length)
    expect(rooms[0]).not.toHaveProperty('anchor')
    expect(rooms[0]).not.toHaveProperty('area')
  }
  expect(
    singleRoom(
      enclose([
        [0, 0],
        [4, 0],
        [4, 0.21],
        [0, 0.21],
      ]),
    ).area,
  ).toBeCloseTo(0.038, 10)
})

test('M5-1b 三角形底边分段后仍以原内心为锚点', /** 额外的共线接点只分开区间，不改变净区形状 */ () => {
  const room = singleRoom(
    enclose([
      [0, 0],
      [2, 0],
      [4, 0],
      [0, 3],
    ]),
  )
  expect(room.footprint.outer).toHaveLength(4)
  expect(room.area).toBeCloseTo(4.86, 10)
  checkPoint(room.anchor, [1, 1])
})

test('M5-1b 旋转后的共线分段不改变矩形净区', /** 保留两个等厚区间，接缝舍入不能产生凹角 */ () => {
  const cos = Math.cos(0.41)
  const sin = Math.sin(0.41)
  const walls = enclose(
    [
      [0, 0],
      [3, 0],
      [6, 0],
      [6, 4],
      [0, 4],
    ].map(/** x、z 是旋转前的中心线坐标 */ ([x, z]) => [x! * cos - z! * sin, x! * sin + z! * cos]),
  )
  const room = singleRoom(walls)
  expect(room.footprint.outer).toHaveLength(5)
  expect(room.area).toBeCloseTo(22.04, 10)
  checkPoint(room.anchor, [3 * cos - 2 * sin, 3 * sin + 2 * cos])
})

test.each([
  [0.2000001, 0.02],
  [4, 5e-7],
])(
  'M5-1b 内墙不能被摆放容差忽略，中心线间距 %s m，内墙厚 %s m',
  /** depth 控制净深，thickness 控制独立内墙宽度，两种情形均覆盖净区中心 */
  (depth, thickness) => {
    const walls = enclose([
      [0, 0],
      [6, 0],
      [6, depth],
      [0, depth],
    ])
    const inner = createWallNode({
      parentId: 'floor',
      start: [2, depth / 2],
      end: [4, depth / 2],
      height: 4,
      thickness,
    })
    expect(getRoomInteriors([...walls, inner])[0]).toMatchObject({
      status: 'invalid',
      reason: expect.stringContaining('墙体'),
    })
  },
)

/** x、z 是中心线左上角，size 为正方形边长 */
function square(x: number, z: number, size: number) {
  return enclose([[x, z], [x + size, z], [x + size, z + size], [x, z + size]])
}

test('M5-4c 三层嵌套和并列孔只扣直接外墙皮，锚点不在孔内', /** 轮换墙序并反向存储，额外楼层不参与 */ () => {
  const walls = [...square(0, 0, 14), ...square(2, 2, 8), ...square(4, 4, 4), ...square(11, 3, 2)]
  for (const group of [walls, [...walls].reverse().map(/** 墙和环均反向 */ (w) => ({ ...w, start: w.end, end: w.start }))]) {
    const rooms = getRoomInteriors([...group, ...square(1, 1, 1).map(/** 上层独立 */ (w) => ({ ...w, parentId: 'up' }))])
      .filter(/** 按层定位测试结果 */ (room) => room.boundary.levelId === 'floor')
      .sort(/** 从外框到最小一间 */ (a, b) => b.boundary.referenceArea - a.boundary.referenceArea)
    expect(rooms).toHaveLength(4)
    for (const [i, room] of rooms.entries()) {
      if (room.status !== 'ready') throw new Error(room.reason)
      const { outer, holes = [] } = room.footprint
      expect(holes).toHaveLength([2, 1, 0, 0][i]!)
      expect(room.area).toBeCloseTo([13.8 ** 2 - 8.2 ** 2 - 2.2 ** 2, 7.8 ** 2 - 4.2 ** 2, 3.8 ** 2, 1.8 ** 2][i]!, 9)
      expect(containsPoint(outer, room.anchor)).toBe(true)
      for (const hole of holes) expect(containsPoint(hole, room.anchor)).toBe(false)
    }
  }
})

test('M5-4c 内室贯通共墙后仍只留一个孔，筛选外间时不能漏孔', /** 内室两净区之间的共墙只占地一次 */ () => {
  const outer = square(0, 0, 10)
  const inner = square(2, 2, 6)
  const cross = createWallNode({ parentId: 'floor', height: 4, start: [5, 2], end: [5, 8] })
  const walls = [...outer, ...inner, cross]
  const rooms = getRoomInteriors(walls)
  expect(rooms).toHaveLength(3)
  const only = getRoomInteriors(walls, undefined, /** 仅重算外间 */ (ring) => ring.referenceArea === 100)
  expect(only).toHaveLength(1)
  expect(only[0]).toMatchObject({ status: 'ready', area: expect.closeTo(9.8 ** 2 - 6.2 ** 2, 9) })
  expect(only[0]).toEqual(rooms.find(/** 与全层求解一致 */ (room) => room.boundary.referenceArea === 100))
})

test.each([-0.5, 0.5])('M5-4c 孔壁弓高 %s 时只沿实际外弧扣孔', /** rise 为内间第一面墙的有向弓高 */ (rise) => {
  const inner = square(3, 3, 4)
  inner[0] = { ...inner[0]!, curveOffset: rise }
  const walls = [...square(0, 0, 10), ...inner]
  const plans = buildJoinedWallPlans(walls)
  const [outer] = getRoomInteriors(walls, plans, /** 只量测大房间 */ (ring) => ring.referenceArea === 100)
  if (outer?.status !== 'ready') throw new Error('外间未形成带孔净区')
  const hole = outer.footprint.holes![0]!
  const strip = plans.get(inner[0]!.id)!.outer
  for (const point of strip.slice(0, strip.length / 2)) expect(hole).toContainEqual(point)
  expect(containsPoint(hole, [5, 2.9 - rise / 2])).toBe(rise > 0)
  expect(containsPoint(hole, outer.anchor)).toBe(false)
})

test('M5-4c 内圈墙带封死窄通道时拒绝整个外间', /** 两侧余片不等宽，禁止只返回较大片 */ () => {
  const walls = [...square(0, 0, 10), ...enclose([[1, 0.2], [4, 0.2], [4, 9.8], [1, 9.8]])]
  const room = getRoomInteriors(walls).find(/** 按中心线取外间 */ (r) => r.boundary.referenceArea === 100)
  expect(room).toMatchObject({ status: 'invalid', reason: expect.stringContaining('分片') })
})

test('M5-1b 内部孤墙或墙带伸入时不沿用整间面积，异层与外侧不受影响', /** 外墙中心线不必进入净区 */ () => {
  const walls = enclose([
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
  ])
  for (const z of [2, -0.05]) {
    const extra = createWallNode({
      parentId: 'floor',
      height: 4,
      start: [2, z],
      end: [4, z],
      thickness: 0.4,
    })
    expect(getRoomInteriors([...walls, extra])[0]).toMatchObject({
      status: 'invalid',
      reason: expect.stringContaining('墙体'),
    })
    expect(singleRoom([...walls, { ...extra, parentId: 'upper' }]).area).toBeCloseTo(22.04, 10)
  }
  const other = enclose([
    [8, 0],
    [14, 0],
    [14, 4],
    [8, 4],
  ])
  const rooms = getRoomInteriors([...walls, ...other])
  expect(rooms).toHaveLength(2)
  for (const room of rooms) expect(room.status).toBe('ready')
})
