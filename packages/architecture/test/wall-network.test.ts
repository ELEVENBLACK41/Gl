/** 验证墙网的临时分段、接点方向、闭环归属与局部联动范围 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import { expect, test } from 'vitest'
import { createWallNode } from '../src/wall/create.js'
import { checkCurveNeighbors } from '../src/wall/definition.js'
import { buildJoinedWallPlans } from '../src/wall/joins.js'
import { buildWallNetwork } from '../src/wall/wall-network.js'

/** id 标记正式墙，start、end 取楼层坐标，offset 为有向弓高 */
function wall(id: string, start: FloorPlanPoint, end: FloorPlanPoint, offset = 0) {
  return {
    ...createWallNode({ parentId: 'floor', start, end, height: 3, curveOffset: offset }),
    id,
  }
}

const a = [0, 0] as const
const b = [6, 0] as const
const c = [3, 4] as const
const d = [4.5, 6] as const

for (const angle of [0, 0.41]) {
  for (const reverse of [false, true]) {
    for (const shuffle of [false, true]) {
      test(`C1 三角墙网 旋转 ${angle} 反向 ${reverse} 逆序 ${shuffle}`, /** 三种接型使用相同的 CB */ () => {
        /** 将点 p 绕原点旋转，贯通墙中点允许投影舍入 */
        function rotate([x, z]: FloorPlanPoint): FloorPlanPoint {
          return [
            x * Math.cos(angle) - z * Math.sin(angle),
            x * Math.sin(angle) + z * Math.cos(angle),
          ]
        }
        const A = rotate(a),
          B = rotate(b),
          C = rotate(c),
          D = rotate(d)
        for (const kind of ['plain', 'split', 'body']) {
          const sides = kind === 'body' ? [wall('AD', A, D)] : [wall('AC', A, C)]
          if (kind === 'split') sides.push(wall('CD', C, D))
          const walls = [wall('CB', C, B), wall('AB', A, B), ...sides]
          if (reverse) for (const side of walls) [side.start, side.end] = [side.end, side.start]
          if (shuffle) walls.reverse()
          const before = structuredClone(walls)
          const inspect = buildWallNetwork(walls)
          const selected = inspect('CB')!
          const part = selected.parts[0]!
          const joint = reverse ? part.end : part.start
          expect(part.closedSides).toBe(1)
          expect((reverse ? part.start : part.end).arms).toHaveLength(2)
          expect(joint.point).toEqual(C)
          expect(joint.arms).toHaveLength(kind === 'plain' ? 2 : 3)
          expect(joint.through).toHaveLength(kind === 'plain' ? 0 : 1)
          expect(selected.affectedIds).toEqual(walls.map(/** 仅直接相接的墙 */ (w) => w.id).sort())
          expect(selected.fixedPoints).toEqual(
            expect.arrayContaining(kind === 'plain' ? [A] : [A, D]),
          )
          expect(selected.fixedPoints).toHaveLength(kind === 'plain' ? 1 : 2)
          if (kind !== 'plain') {
            const through = joint.through[0]!
            expect(through.map(/** 两臂可能出自同一原墙 */ (arm) => arm.wallId).sort()).toEqual(
              kind === 'split' ? ['AC', 'CD'] : ['AD', 'AD'],
            )
            expect(through.map(/** 正式分段与墙身点分别判断 */ (arm) => arm.at)).toEqual(
              kind === 'split' ? expect.arrayContaining(['start', 'end']) : ['body', 'body'],
            )
          }
          if (kind === 'body')
            expect(
              inspect('AD')!
                .parts.map(/** 只有 AC 围合 */ (part) => part.closedSides)
                .sort(),
            ).toEqual([0, 1])
          if (kind === 'split') expect(inspect('CD')!.parts[0]!.closedSides).toBe(0)
          expect(walls).toEqual(before)
        }
      })
    }
  }
}

test('C1 共墙逐段判断，两侧属于同一闭环的悬臂不计共墙', /** 下方闭环只借用上方长墙的中段 */ () => {
  const walls = [
    wall('AB', a, b),
    wall('BC', b, [6, -3]),
    wall('CD', [6, -3], [0, -3]),
    wall('DA', [0, -3], a),
    wall('EF', [1, 0], [1, 3]),
    wall('FG', [1, 3], [5, 3]),
    wall('GH', [5, 3], [5, 0]),
    wall('tail', [1, 3], [2, 2]),
  ]
  const inspect = buildWallNetwork(walls)
  expect(
    inspect('AB')!.parts.map(/** 顺着 AB 看三段的闭合侧数 */ (part) => part.closedSides),
  ).toEqual([1, 2, 1])
  expect(inspect('tail')!.parts[0]!.closedSides).toBe(0)
  expect(inspect('AB')!.affectedIds).toEqual(['AB', 'BC', 'DA', 'EF', 'GH'])
  expect(inspect('AB')!.fixedPoints).toHaveLength(4)
})

test('C1 虚拟 X 点保留两根轴，其他楼层不接入', /** 两墙均未正式切割 */ () => {
  const inspect = buildWallNetwork([
    wall('u', [-2, 0], [2, 0]),
    wall('v', [0, -2], [0, 2]),
    { ...wall('w', a, b), parentId: 'upper' },
  ])
  const selected = inspect('u')!
  expect(selected.parts[0]!.end.through).toHaveLength(2)
  expect(selected.affectedIds).toEqual(['u', 'v'])
  expect(selected.fixedPoints).toHaveLength(2)
  expect(inspect('w')!.affectedIds).toEqual(['w'])
})

test('C1 几何极例：双半圆按真切向围合', /** 只验证有向面积，双半圆不属于可提交的连接类型 */ () => {
  for (const reverse of [true, false]) {
    const walls = [wall('lower', a, b, 3), wall('upper', a, b, -3), wall('empty', [3, -1], [3, 1])]
    if (reverse)
      for (const side of walls) {
        ;[side.start, side.end] = [side.end, side.start]
        side.curveOffset = -side.curveOffset!
      }
    const inspect = buildWallNetwork(walls)
    const arc = inspect('upper')!
    expect(arc.parts[0]!.closedSides).toBe(1)
    expect(arc.affectedIds).toEqual(['lower', 'upper'])
    expect(arc.parts[0]!.start.arms[0]!.curved).toBe(true)
    expect(Math.abs(arc.parts[0]!.start.arms[0]!.direction[1])).toBeCloseTo(1)
    expect(inspect('empty')!.affectedIds).toEqual(['empty'])
  }
})

test('C1 墙身接点舍入不能截断同一贯通墙', /** 落点虽偏离原轴 1 nm，仍在墙身接入容差内 */ () => {
  const walls = [wall('AD', a, b), wall('CB', [3, 1e-9], c)]
  expect(buildJoinedWallPlans(walls).get('CB')!.joinedWallIds).toContain('AD')
  const joint = buildWallNetwork(walls)('CB')!.parts[0]!.start
  expect(joint.through).toHaveLength(1)
  expect(
    joint.through[0]!.map(/** 两臂沿 AD 原轴，不能沿有舍入误差的折线 */ (arm) => arm.direction[1]),
  ).toEqual([expect.closeTo(0, 14), expect.closeTo(0, 14)])
})

test('C1 合法独立弧墙与穿空弦的直墙互不相接', /** 验证正式场景可以接纳该对照 */ () => {
  const walls = [wall('arc', a, b, 3), wall('line', [3, -1], [3, 1])]
  expect(checkCurveNeighbors(walls, new Set())).toBeNull()
  const inspect = buildWallNetwork(walls)
  expect(inspect('line')!.affectedIds).toEqual(['line'])
  expect(inspect('arc')!.affectedIds).toEqual(['arc'])
})

for (const x of [-0.5, 0, 0.5]) {
  test(`C1 双矩形下方外墙横坐标 ${x}，改弯不扩大 AB 的联动范围`, /** 旋转、换向及枚举顺序分开验证 */ () => {
    for (const angle of [0, 0.41]) {
      /** 将点 p 从基准坐标旋转到当前墙网 */
      function point([u, v]: FloorPlanPoint): FloorPlanPoint {
        return [
          u * Math.cos(angle) - v * Math.sin(angle),
          u * Math.sin(angle) + v * Math.cos(angle),
        ]
      }
      for (const reverse of [false, true])
        for (const shuffle of [false, true]) {
          const walls = [
            wall('AB', [0, -3], [4, -3]),
            wall('AC', [0, -3], a),
            wall('BD', [4, -3], [4, 0]),
            wall('CD', [Math.max(0, x), 0], [4, 0]),
            wall('GH', [x, 0], [x, 3], 0.4),
            wall('DF', [4, 0], [4, 3]),
            wall('HF', [x, 3], [4, 3]),
          ]
          if (x !== 0) walls.push(wall('link', [Math.min(x, 0), 0], [Math.max(x, 0), 0]))
          for (const side of walls) {
            const start = point(side.start),
              end = point(side.end)
            side.start = [...(reverse ? end : start)]
            side.end = [...(reverse ? start : end)]
            if (reverse) side.curveOffset = -side.curveOffset!
          }
          if (shuffle) walls.reverse()
          const plans = buildJoinedWallPlans(walls)
          expect(checkCurveNeighbors(walls, new Set(), plans)).toBeNull()
          const inspect = buildWallNetwork(walls)
          const top = inspect('AB')!
          expect(top.affectedIds).toEqual(['AB', 'AC', 'BD'])
          expect(top.fixedPoints).toEqual(expect.arrayContaining([point(a), point([4, 0])]))
          expect(inspect('CD')!.parts[0]!.closedSides).toBe(2)
          expect(inspect('GH')!.parts[0]!.closedSides).toBe(1)
          if (x !== 0) expect(inspect('link')!.parts[0]!.closedSides).toBe(1)
          expect([...plans.get('AB')!.joinedWallIds!].sort()).toEqual(['AC', 'BD'])
        }
    }
  })
}
