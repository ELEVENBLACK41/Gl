/** 核对直墙和弧墙推移与直弧、弧弧公共角拖动的端点联动、真实接角与整组占用 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import {
  getAxisAlignedBounds,
  NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { blockDefinition, createBlockNode } from '@gl/nodes'
import { expect, test } from 'vitest'
import {
  buildJoinedWallPlans,
  createWallCurveValidator,
  createWallThicknessValidator,
  prepareWallActions,
  prepareWallJointMove,
  type WallNode,
  wallDefinition,
} from '../src/index.js'
import { prepareWallCornerMove } from '../src/wall/wall-move.js'

const registry = new NodeRegistry()
registry.register(wallDefinition)
registry.register(blockDefinition)

const main = {
  id: 'main',
  type: 'architecture:wall',
  parentId: 'floor',
  start: [0, 0],
  end: [4, 0],
  thickness: 0.2,
  height: 3,
  finish: { material: 'oak' },
} satisfies WallNode & { finish: { material: string } }
const side = {
  ...main,
  id: 'side',
  start: [4, 0],
  end: [4, 3],
  curveOffset: 0,
} satisfies WallNode & {
  finish: { material: string }
}

/** walls 按传入顺序组成楼层分组，附加节点用来模拟分支、挂载和异层墙 */
function prepare(...walls: SceneSnapshot['nodes'][string][]) {
  const nodes: SceneSnapshot['nodes'] = Object.fromEntries(
    walls.map(/** node 以正式 ID 建索引 */ (node) => [node.id, node]),
  )
  return prepareWallCornerMove(
    'main',
    { schemaVersion: 2, units: 'meters', nodes, rootNodeIds: [] },
    registry,
  )
}

/** walls 包含本次推墙的完整上下文，准备成功后多次位移均从同一对墙起算 */
function planner(...walls: WallNode[]) {
  const result = prepare(...walls)
  if (result.status !== 'ready') throw new Error(result.reason)
  return result.plan
}

/** points 按环序给出顶点，交替反转存储方向以检查接点识别 */
function closedWalls(points: WallNode['start'][]): WallNode[] {
  return points.map(
    /** point 与下一顶点组成第 i 面墙 */ (point, i) => {
      const next = points[(i + 1) % points.length]!
      return {
        ...main,
        id: i ? String(i) : main.id,
        start: i % 2 ? next : point,
        end: i % 2 ? point : next,
      }
    },
  )
}

test('A9-6c 中段两端按原方向补墙，任一端受阻都不放行', /** 交替推移同一草稿，核对两端身份、碰撞与固定邻段 */ () => {
  const a: WallNode = { ...main, id: 'left', start: [-1, 0], end: [0, 0] }
  const b: WallNode = { ...main, id: 'right', start: [5, 0], end: [4, 0] }
  for (const reverse of [false, true]) {
    const selected = reverse ? { ...main, start: main.end, end: main.start } : main
    const move = prepare(b, selected, a)
    if (move.status !== 'ready') throw new Error(move.reason)
    expect(move.validate(0).status).toBe('unchanged')
    expect(move.validate(0.1).status).toBe('invalid')
    let ids: string[] | undefined
    for (const d of [0.5, -0.5, 0.25]) {
      const result = move.validate(reverse ? -d : d)
      if (result.status !== 'clear') throw new Error(result.reason)
      const moved = result.replacements[0]
      expect(result.replacements).toHaveLength(1)
      expect(result.additions).toHaveLength(2)
      expect(result.additions[0]).toMatchObject({ start: selected.start, end: moved.start, finish: main.finish })
      expect(result.additions[1]).toMatchObject({ start: moved.end, end: selected.end, finish: main.finish })
      const current = result.additions.map(/** 按原墙端序比较临时 ID */ (part) => part.id)
      ids ??= current
      expect(current).toEqual(ids)
      expect(new Set(current).size).toBe(2)
      expect(result.footprints.get(main.id)?.joinedWallIds).toEqual(new Set(ids))
    }
    for (const x of [0, 4]) {
      const block = obstacle(x, 0.25)
      const check = prepare(a, selected, b, block)
      if (check.status !== 'ready') throw new Error(check.reason)
      const conflict = check.validate(reverse ? -0.5 : 0.5)
      if (conflict.status !== 'conflict') throw new Error('连接墙穿过障碍')
      expect(conflict.nodeId).toBe(block.id)
      expect(conflict.wallId).toBe(ids![x === selected.start[0] ? 0 : 1])
      expect(check.validate(reverse ? 0.5 : -0.5).status).toBe('clear')
    }
  }
  for (const parentId of ['main', 'left', 'right'])
    expect(prepare(a, main, b, { type: 'fixture', parentId, id: 'door' }).status).toBe('invalid')
})

test('A9-6b 首尾段沿原邻墙求交，自由端平移，旧切点只换轮廓', /** 正反存储都保持原方向和饰面，重复预览不分配身份 */ () => {
  const rest: WallNode = { ...main, id: 'rest', start: [4, 0], end: [6, 0] }
  const corner: WallNode = { ...main, id: 'corner', start: [0, 0], end: [1, 3] }
  for (const reverse of [false, true]) {
    const selected = reverse ? { ...main, start: main.end, end: main.start } : main
    for (const sides of [[], [corner]]) {
      const move = prepare(rest, ...sides, selected)
      if (move.status !== 'ready') throw new Error(move.reason)
      expect(move.validate(0).status).toBe('unchanged')
      expect(move.validate(0.01).status).toBe('invalid')
      let id: string | undefined
      for (const d of [-0.5, 0.5]) {
        const result = move.validate(reverse ? -d : d)
        if (result.status !== 'clear' || !result.addition) throw new Error('缺少连接墙')
        expect(result.replacements).toHaveLength(1 + sides.length)
        expect(result.replacements[0][reverse ? 'end' : 'start']).toEqual([sides.length ? d / 3 : 0, d])
        expect(result.addition).toMatchObject({
          start: reverse ? [4, 0] : [4, d],
          end: reverse ? [4, d] : [4, 0],
          finish: main.finish,
        })
        id ??= result.addition.id
        expect(result.addition.id).toBe(id)
        expect(result.affected.at(-1)).toEqual(rest)
        expect(result.footprints.get(rest.id)?.joinedWallIds).toContain(id)
      }
    }
  }
  const block = obstacle(4, -0.25)
  const blocked = prepare(main, rest, corner, block)
  if (blocked.status !== 'ready') throw new Error(blocked.reason)
  const result = blocked.validate(-0.5)
  if (result.status !== 'conflict') throw new Error('连接墙应被阻挡')
  expect(result.wallId).toBe(result.addition?.id)
  expect(result.nodeId).toBe(block.id)
  expect(blocked.validate(0.5).status).toBe('clear')
  expect(blocked.validate(3).status).toBe('invalid')
  for (const parentId of ['main', 'corner', 'rest'])
    expect(prepare(main, rest, corner, { id: 'door', type: 'fixture', parentId }).status).toBe('invalid')
  expect(prepare(main, rest, corner, { ...corner, id: 'branch', end: [-1, -3] }).status).toBe('invalid')
  const tiny = { ...main, start: [3.9, 0] as WallNode['start'] }
  expect(prepare(tiny, rest).status).toBe('invalid')
  expect(prepare(main, { ...rest, end: [4.1, 0] }).status).toBe('invalid')
  const vertical: WallNode = { ...corner, end: [0, 3] }
  expect(prepare({ ...main, end: [0.1, 0] }, { ...rest, start: [0.1, 0] }, vertical))
    .toMatchObject({ status: 'invalid', blockedId: main.id })
  expect(prepare(main, rest, { ...vertical, end: [0, 0.1] }))
    .toMatchObject({ status: 'invalid', blockedId: main.id })
})

test('A9-6a 单矩形切割后允许推其余三边，固定切点不可越过', /** 交替端序并倒排文档，检查接角和固定段 */ () => {
  const walls = closedWalls([[0, 0], [5.5, 0], [5.5, 2], [5, 2], [0.5, 2], [0, 2]])
  for (const index of [0, 1, 5]) {
    const source = walls.map(/** 只改变测试目标身份 */ (wall, i) => ({
      ...wall, id: i === index ? 'main' : String(i),
    })).reverse()
    const move = prepare(...source)
    if (move.status !== 'ready') throw new Error(move.reason)
    for (const d of [-0.25, 0.25]) {
      const result = move.validate(d)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.replacements).toHaveLength(3)
      expect(result.footprints.size).toBe(6)
      expect(result.replacements.some(/** 中段只参与校验 */ (part) => part.id === '3')).toBe(false)
    }
    if (index !== 0) expect(move.validate(-0.6).status).toBe('invalid')
    expect(prepare(...source, { type: 'fixture', id: 'door', parentId: '3' }).status).toBe('invalid')
    expect(prepare(...source.filter(/** 故意断开中段 */ (part) => part.id !== '3')).status).toBe('invalid')
  }
})

test('A9-6a 异厚主墙的直角不能被短端段截断', /** 主墙厚 0.4 m，邻墙厚 0.1 m，端段原长 0.5 m */ () => {
  const walls = closedWalls([[0, 2], [0, 0], [5, 0], [5, 2], [0.5, 2]])
  for (const wall of walls) wall.thickness = wall.id === 'main' ? 0.4 : 0.1
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(0.1).status).toBe('clear')
  expect(move.validate(0.25).status).toBe('invalid')
})

test('A8-1 凸五、六、八边形逐边双向推移，只改主墙和两邻墙', /** 每轮从不同起点闭合 */ () => {
  const rings: WallNode['start'][][] = [
    [
      [0, 0],
      [6, 0],
      [6, 3],
      [3, 5],
      [0, 3],
    ],
    [
      [0, 0],
      [4, 0],
      [6, 3],
      [4, 6],
      [0, 6],
      [-2, 3],
    ],
    [
      [0, 0],
      [4, 0],
      [6, 2],
      [6, 5],
      [4, 7],
      [0, 7],
      [-2, 5],
      [-2, 2],
    ],
  ]
  for (const points of rings) {
    for (let i = 0; i < points.length; i++) {
      const walls = closedWalls([...points.slice(i), ...points.slice(0, i)])
      const move = prepare(...walls.slice().reverse())
      if (move.status !== 'ready') throw new Error(move.reason)
      const { start, end } = walls[0]!
      const dx = end[0] - start[0]
      const dz = end[1] - start[1]
      for (const d of [-0.5, 0.5]) {
        const result = move.validate(d)
        if (result.status !== 'clear') throw new Error(result.status)
        const [moved, left, right] = result.replacements
        expect(result.replacements).toHaveLength(3)
        expect(moved.id).toBe(main.id)
        for (const [x, z] of [moved.start, moved.end]) {
          expect((dx * (z - start[1]) - dz * (x - start[0])) / Math.hypot(dx, dz)).toBeCloseTo(d, 9)
        }
        expect(left).toEqual({ ...walls.at(-1), [walls.length % 2 ? 'end' : 'start']: moved.start })
        expect(right).toEqual({ ...walls[1], end: moved.end })
        const rebuilt = buildJoinedWallPlans([...result.replacements, ...walls.slice(2, -1)])
        expect(result.footprints).toEqual(rebuilt)
      }
    }
  }
})

test('A8-1 拒绝越过远端、断环和远端分支', /** 远端不参与写入也必须检查连接 */ () => {
  const walls = closedWalls([
    [0, 0],
    [6, 0],
    [6, 3],
    [3, 5],
    [0, 3],
  ])
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(3.1).status).toBe('invalid')
  expect(
    prepare(...walls.filter(/** wall 移除一条固定边 */ (wall) => wall.id !== '2')).status,
  ).toBe('invalid')
  const branch: WallNode = { ...main, id: 'branch', start: [3, 5], end: [3, 7] }
  expect(prepare(...walls, branch).status).toBe('invalid')
})

const recessed: WallNode['start'][] = [
  [0, 0],
  [6, 0],
  [6, 6],
  [4, 6],
  [4, 2],
  [2, 2],
  [2, 6],
  [0, 6],
]

test('A9-6d 任一端受保护或跨点撞物时不能局部收段', /** 反转原墙和旧连接墙端序，切点仍按真实位置匹配 */ () => {
  const a: WallNode = { ...main, id: 'left', start: [-1, 0], end: [0, 0] }
  const b: WallNode = { ...main, id: 'right', start: [4, 0], end: [6, 0] }
  const move = prepare({ ...main, start: main.end, end: main.start }, a, b)
  if (move.status !== 'ready') throw new Error(move.reason)
  const result = move.validate(0.5)
  if (result.status !== 'clear') throw new Error(result.reason)
  const selected = result.replacements[0]
  const old = result.additions.map(/** 旧连接按正式 ID 重开 */ (part, i) => ({
    ...part, id: 'link' + i, start: part.end, end: part.start,
  }))
  const restored = prepare(selected, a, b, ...old)
  if (restored.status !== 'ready') throw new Error(restored.reason)
  expect(restored.validate(-0.49).status).toBe('invalid')
  expect(restored.validate(-0.51).status).toBe('invalid')
  expect(restored.validate(-0.5)).toMatchObject({ status: 'clear', deletionIds: ['link0', 'link1'] })
  for (const part of old) {
    const x = part.start[0]
    const blocked = prepare(selected, a, b, ...old, obstacle(x, 0.25))
    if (blocked.status !== 'ready') throw new Error(blocked.reason)
    expect(blocked.validate(-1).status).toBe('conflict')
    expect(blocked.validate(-0.5).status).toBe('clear')
    const referenced = prepare(selected, a, b, ...old, { type: 'test', id: 'ref', parentId: 'floor', links: [part.id] })
    if (referenced.status !== 'ready') throw new Error(referenced.reason)
    expect(referenced.validate(-1)).toMatchObject({ status: 'invalid', reason: expect.stringContaining(part.id) })
    expect(prepare(selected, a, b, ...old, { id: 'door', type: 'fixture', parentId: part.id }).status).toBe('invalid')
    expect(prepare(selected, a, b, part).status).toBe('invalid')
    const branch = { ...main, id: 'extra', start: [x, -0.25], end: [x + 1, -0.25] }
    expect(prepare(selected, a, b, ...old, branch).status).toBe('invalid')
  }
})

test('A9-6d 手画凹口不能当作分段补墙删除', /** 形状相同也必须保留没有补墙来源的原墙 */ () => {
  const move = prepare(...closedWalls([...recessed.slice(4), ...recessed.slice(0, 4)]))
  if (move.status !== 'ready') throw new Error(move.reason)
  for (const d of [-4, -4.5]) expect(move.validate(d).status).toBe('invalid')
})

test('A8-2 L 形、U 形和斜凹角逐边双向推拉，保留两臂远端', /** 反向环序下邻墙伸缩方向也应正确 */ () => {
  const rings: WallNode['start'][][] = [
    [
      [0, 0],
      [6, 0],
      [6, 2],
      [3, 2],
      [3, 5],
      [0, 5],
    ],
    recessed,
    [
      [0, 0],
      [6, 0],
      [6, 3],
      [3, 2],
      [0, 3],
    ],
    [
      [0, 0],
      [6, 0],
      [2, 2],
      [0, 6],
    ],
  ]
  for (const ring of rings) {
    for (const points of [ring, ring.slice().reverse()]) {
      for (let i = 0; i < points.length; i++) {
        const walls = closedWalls([...points.slice(i), ...points.slice(0, i)])
        const move = prepare(...walls)
        if (move.status !== 'ready') throw new Error(move.reason)
        for (const d of [-0.25, 0.25]) {
          const result = move.validate(d)
          if (result.status !== 'clear') throw new Error(result.status)
          const [moved, left, right] = result.replacements
          expect(left).toEqual({
            ...walls.at(-1),
            [walls.length % 2 ? 'end' : 'start']: moved.start,
          })
          expect(right).toEqual({ ...walls[1], end: moved.end })
          expect(result.footprints).toEqual(
            buildJoinedWallPlans([...result.replacements, ...walls.slice(2, -1)]),
          )
        }
      }
    }
  }
})

test('A8-2 U 形凹口不能合死、贴住外墙或穿过非邻边', /** 底边两端仍有余量时也必须检查凹口底部 */ () => {
  const move = prepare(...closedWalls(recessed))
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(1.79).status).toBe('clear')
  /* 轻微穿透仍在通用摆放的接触容差内，但凹口已经封死 */
  for (const d of [1.8, 1.8000001, 1.99, 2, 3, 5]) expect(move.validate(d).status).not.toBe('clear')
  for (const offset of [0, 10, 100, 1000]) {
    const rotated = prepare(
      ...closedWalls(
        recessed.map(
          /** 按三四五三角形旋转并平移，接触判定应与轴向一致 */ ([x, z]) => [
            offset + 0.8 * x - 0.6 * z,
            offset + 0.6 * x + 0.8 * z,
          ],
        ),
      ),
    )
    if (rotated.status !== 'ready') throw new Error(rotated.reason)
    expect(rotated.validate(1.79).status).toBe('clear')
    expect(rotated.validate(1.8).status).not.toBe('clear')
  }
  const arm = prepare(...closedWalls([...recessed.slice(3), ...recessed.slice(0, 3)]))
  if (arm.status !== 'ready') throw new Error(arm.reason)
  for (const d of [-1.8, 1.8, -2.5, 2.5]) expect(arm.validate(d).status).not.toBe('clear')
  const valid = arm.validate(0.5)
  if (valid.status !== 'clear') throw new Error(valid.status)
  expect(valid.replacements[0]).toMatchObject({ start: [4.5, 6], end: [4.5, 2] })
})

test('两墙端点与节点顺序互换仍共享同一角点', /** 反转主墙时同步反转法向距离 */ () => {
  for (const reverseMain of [false, true]) {
    for (const reverseSide of [false, true]) {
      const a = reverseMain ? { ...main, start: main.end, end: main.start } : main
      const b = reverseSide ? { ...side, start: side.end, end: side.start } : side
      for (const pair of [
        [a, b],
        [b, a],
      ]) {
        const plan = planner(...pair)
        for (const d of [0.5, -0.5, 0.5]) {
          const result = plan(reverseMain ? -d : d)
          if (result.status !== 'candidate') throw new Error(result.status)
          const [moved, linked] = result.replacements
          const joint = [4, d]
          expect(moved).toEqual({
            ...a,
            start: reverseMain ? joint : [0, d],
            end: reverseMain ? [0, d] : joint,
          })
          expect(linked).toEqual({ ...b, [reverseSide ? 'end' : 'start']: joint })
          expect(moved[reverseMain ? 'start' : 'end']).toBe(linked[reverseSide ? 'end' : 'start'])
          expect(linked[reverseSide ? 'start' : 'end']).toBe(b[reverseSide ? 'start' : 'end'])
          const plans = buildJoinedWallPlans(result.replacements)
          for (const wall of pair) {
            expect(plans.get(wall.id)?.outer).toEqual(
              expect.arrayContaining([
                [3.9, d + 0.1],
                [4.1, d - 0.1],
              ]),
            )
          }
        }
        expect(plan(0).status).toBe('unchanged')
      }
    }
  }
  expect(main.end).toEqual([4, 0])
  expect(side.start).toEqual([4, 0])
})

test('旋转后的异厚直角沿主墙法向伸缩，邻墙位于另一侧时缩短方向相反', /** 以三四五三角形构造法向 */ () => {
  const a: WallNode = { ...main, end: [3, 4], thickness: 0.4 }
  const b: WallNode = { ...side, start: [3, 4], end: [7, 1], thickness: 0.15 }
  const plan = planner(a, b, { ...side, id: 'upper', parentId: 'upper-floor', start: [3, 4] })
  expect(plan(-1)).toMatchObject({
    status: 'candidate',
    replacements: [
      { ...a, start: [0.8, -0.6], end: [3.8, 3.4] },
      { ...b, start: [3.8, 3.4] },
    ],
  })
  expect(plan(-4.6).status).toBe('candidate')
  expect(plan(-4.61).status).toBe('invalid')
  expect(plan(6).status).toBe('candidate')
})

test('推墙不能压坏内角、消去邻墙或越过远端后翻转', /** 长度门槛取对侧墙厚，不能按无向长度放行 */ () => {
  const plan = planner(main, side)
  expect(plan(2.8).status).toBe('candidate')
  for (const d of [2.80001, 2.91, 3, 3.1, 6, NaN, Infinity]) expect(plan(d).status).toBe('invalid')
  expect(plan(0.5).status).toBe('candidate')
  expect(plan(-1e-8).status).toBe('unchanged')
  expect(prepare({ ...main, start: [3.9, 0] }, side).status).toBe('invalid')
  /* 即使墙比接点容差更薄，邻墙两端也必须保持可区分 */
  expect(planner({ ...main, thickness: 1e-9 }, side)(2.9999999999).status).toBe('invalid')
  expect(planner({ ...main, thickness: 2e-8 }, side)(3 - 1.5e-8).status).toBe('invalid')
  const x = 1e12
  const distant = planner(
    { ...main, start: [x, 0], end: [x + 4, 0], thickness: 2e-8 },
    { ...side, start: [x + 4, 0], end: [x + 4, 3] },
  )
  expect(distant(2.999999988).status).toBe('invalid')
})

test('旋转与平移产生的舍入尾差不改变完整内角的临界值', /** 4 度时主墙和邻墙都可能略短于理论长度 */ () => {
  const angle = (4 * Math.PI) / 180
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  for (const x of [0, 1000]) {
    const a: WallNode = { ...main, start: [x - 0.2 * c, -0.2 * s], end: [x, 0] }
    const b: WallNode = { ...side, start: a.end, end: [x - 3 * s, 3 * c] }
    const plan = planner(a, b)
    expect(plan(2.8).status).toBe('candidate')
    expect(plan(2.800001).status).toBe('invalid')
  }
})

test('大坐标下缩到临界长度仍保持直角时允许推墙', /** 不能把推前和推后的两次舍入差叠加为斜接偏转 */ () => {
  const angle = (42 * Math.PI) / 180
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const x = 100000
  const a: WallNode = { ...main, start: [x, x], end: [x + 4 * c, x + 4 * s], thickness: 0.02 }
  const b: WallNode = { ...side, start: a.end, end: [x + 4 * c - 3 * s, x + 4 * s + 3 * c] }
  const move = prepare(a, b)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(2.98).status).toBe('clear')
})

test('大位移使斜墙两个端点舍入到同一点时拒绝候选', /** 输入仍为有限数，实际墙轴已退化 */ () => {
  const plan = planner({ ...main, end: [3, 4] }, { ...side, start: [3, 4], end: [-1, 7] })
  expect(plan(-1e20).status).toBe('invalid')
})

test('大坐标吞掉微小位移时保留原墙', /** 有效指针位移在实际端点上可能仍为零 */ () => {
  const x = 1e12
  const plan = planner(
    { ...main, start: [x, 0], end: [x, 4] },
    { ...side, start: [x, 4], end: [x - 3, 4] },
  )
  expect(plan(1e-5).status).toBe('unchanged')
  expect(plan(0.5).status).toBe('candidate')
})

test('邻墙缩短放大角度尾差时拒绝转为斜接', /** 原墙满足直角条件，缩短至 0.2 m 后偏离直角 */ () => {
  const plan = planner(main, { ...side, end: [4 + 2e-10, 3] })
  expect(plan(0.5).status).toBe('candidate')
  expect(plan(2.8).status).toBe('invalid')
})

test('拒绝近似共点、异高和歧义分支', /** 同层不同连接关系必须分别判定 */ () => {
  expect(prepare(main).status).toBe('invalid')
  /* A9-6b 已允许精确共线的自由端补墙，近似共线或同向重叠仍不可推 */
  expect(prepare(main, { ...side, end: [7, 0] }).status).toBe('ready')
  for (const patch of [
    { height: 2 },
    { parentId: 'other' },
    { curveOffset: 0.5 },
    { end: [7, 0.001] },
    { end: [2, 0] },
    { start: [4, 1e-9] },
  ]) {
    expect(prepare(main, { ...side, ...patch }).status).toBe('invalid')
  }
  expect(prepare({ ...main, curveOffset: -0.5 }, { ...side, end: [5, 3] }).status).toBe('invalid')
  for (const parentId of [main.id, side.id]) {
    expect(prepare(main, side, { id: 'opening', type: 'fixture', parentId }).status).toBe('invalid')
  }
  for (const start of [
    [4, 0],
    [4, 3],
    [4, 1],
    [2, 0],
  ]) {
    expect(prepare(main, side, { ...main, id: 'branch', start, end: [6, 5] }).status).toBe(
      'invalid',
    )
  }
})

/** obstacles 保留原有同层占用，两面旧墙需同时排除 */
function validator(...obstacles: SceneSnapshot['nodes'][string][]) {
  const result = prepare(main, side, ...obstacles)
  if (result.status !== 'ready') throw new Error(result.reason)
  return result.validate
}

/** x、z 为小方块底面中心，y 用于验证墙顶贴合和高度分离 */
function obstacle(x: number, z: number, y = 0) {
  return createBlockNode({ parentId: main.parentId, position: [x, y, z], size: [0.02, 0.2, 0.02] })
}

/** endpoint 为主墙活动端，walls 组成正式快照，支持同层障碍 */
function jointMove(endpoint: 'start' | 'end', ...walls: SceneSnapshot['nodes'][string][]) {
  const nodes = Object.fromEntries(
    walls.map(/** node 以墙或障碍原 ID 索引 */ (node) => [node.id, node]),
  )
  return prepareWallJointMove(
    'main',
    endpoint,
    { schemaVersion: 2, units: 'meters', nodes, rootNodeIds: [] },
    registry,
  )
}

test('B7 连接弧墙沿弦法向等距推移，反向存储和邻弧不改变身份', /** 单端 L 接、矩形与多弧闭环共用原两端 */ () => {
  for (const offset of [0.5, -0.5]) {
    const arc = { ...main, curveOffset: offset }
    const left: WallNode = { ...side, id: 'left', start: [0, 3], end: main.start }
    const back: WallNode = { ...main, id: 'back', start: side.end, end: left.start }
    for (const walls of [[side], [left, back, side], [left, back, { ...side, curveOffset: 0.2 }]]) {
      const edit = prepare(...walls, arc)
      if (edit.status !== 'ready') throw new Error(edit.reason)
      expect(edit.validate(0).status).toBe('unchanged')
      for (const distance of [-0.5, 0.5]) {
        const result = edit.validate(distance)
        if (result.status !== 'clear') throw new Error(result.status)
        expect(result.additions).toEqual([])
        expect(result.deletionIds).toEqual([])
        expect(result.replacements).toHaveLength(walls.length === 1 ? 2 : 3)
        const [moved, ...arms] = result.replacements
        expect(moved).toEqual({ ...arc, start: [0, distance], end: [4, distance] })
        for (const arm of arms) {
          if (arm.id === left.id) expect(arm).toEqual({ ...left, end: moved.start })
          else expect(arm).toEqual({ ...walls.at(-1), start: moved.end })
        }
        const band = result.footprints.get(main.id)!.arcBand!
        expect(band.midpoint).toEqual([2, distance - offset])
        expect(band.radius).toBe(4.25)
        expect(result.footprints).toEqual(buildJoinedWallPlans(walls.length === 1
          ? result.replacements : [back, ...result.replacements]))
      }
      expect(edit.validate(3).status).toBe('invalid')
    }
  }
})

test('B7 推弧墙按弧身和邻墙检查障碍，空弦留空，原接角不可丢失', /** 同一手势从受阻位置退回合法落点 */ () => {
  const arc = { ...main, curveOffset: 0.5 }
  const block = obstacle(2, -1)
  const edit = prepare(arc, side, block)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate(-0.5)).toMatchObject({ status: 'conflict', nodeId: block.id, wallId: arc.id })
  expect(edit.validate(-1).status).toBe('clear')
  const other = obstacle(4, -0.25)
  const stretch = prepare(arc, side, other)
  if (stretch.status !== 'ready') throw new Error(stretch.reason)
  expect(stretch.validate(-0.5)).toMatchObject({ status: 'conflict', nodeId: other.id, wallId: side.id })
  expect(prepare(arc, { ...side, end: [5, 3] }).status).toBe('invalid')
  expect(prepare(arc, side, { ...main, id: 'branch', start: side.start, end: [5, 0] }).status).toBe('invalid')
})

test('B7 旋转并反向存储后，弧墙两端沿同一法向移动', /** 主弦单位方向为 (-0.6,-0.8)，侧墙远端固定 */ () => {
  const arc = { ...main, start: [3, 4], end: [0, 0], curveOffset: -0.5 }
  const arm = { ...side, start: arc.start, end: [0.6, 5.8] }
  const edit = prepare(arc, arm)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  const result = edit.validate(0.5)
  if (result.status !== 'clear') throw new Error(result.status)
  const [moved, linked] = result.replacements
  expect(moved).toEqual({ ...arc, start: [3.4, 3.7], end: [0.4, expect.closeTo(-0.3, 12)] })
  expect(linked).toEqual({ ...arm, start: moved.start })
})

test('B7 弧形邻臂不能被压到半圆以下的弦长，回拖可继续', /** 半米弓高要求新弦至少一米 */ () => {
  const edit = prepare({ ...main, curveOffset: 0.5 }, { ...side, curveOffset: 0.5 })
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.validate(2.1).status).toBe('invalid')
  expect(edit.validate(0.5).status).toBe('clear')
})

test('B5 直弧与弧弧角保留有符号弓高和远端，斜接后可继续拖动', /** 交换选中墙类型与邻墙方向 */ () => {
  for (const [offset, next] of [[0, 0.25], [0.5, 0], [-0.3, 0.25]] as const) {
    const first = { ...main, curveOffset: offset }
    const second = { ...side, start: side.end, end: side.start, curveOffset: next, thickness: 0.3 }
    const edit = jointMove('end', second, first)!
    expect(edit.validate(main.end).status).toBe('unchanged')
    const result = edit.validate([4.5, 0.5])
    if (result.status !== 'clear') throw new Error(result.reason)
    const [a, b] = result.replacements
    expect(a.end).toBe(b.end)
    expect(a).toEqual({ ...first, end: [4.5, 0.5] })
    expect(b).toEqual({ ...second, end: a.end })
    expect(result.footprints).toEqual(buildJoinedWallPlans([b, a]))
    for (const node of [a, b]) {
      if (!node.curveOffset) continue
      const band = result.footprints.get(node.id)!.arcBand!
      const chord = Math.hypot(node.end[0] - node.start[0], node.end[1] - node.start[1])
      const rise = Math.abs(node.curveOffset)
      expect(band.radius).toBeCloseTo(chord ** 2 / (8 * rise) + rise / 2, 12)
      expect(band.sweep).toBeCloseTo(4 * Math.atan(2 * node.curveOffset / chord), 12)
    }
    expect(jointMove('end', a, b)!.validate(main.end).status).toBe('clear')
  }
})

test('B5 弧角拒绝短弦、翻转、新接点和同层碰撞', /** 有效候选与失败候选共用按下时的原墙 */ () => {
  const a = { ...main, curveOffset: 0.5 }
  const b = { ...side, curveOffset: 0.25 }
  const edit = jointMove('end', a, b, obstacle(4.5, 0.5))!
  expect(edit.validate([0.8, 0]).status).toBe('invalid')
  expect(edit.validate([0, 4]).status).toBe('invalid')
  expect(edit.validate([4.5, 0.5]).status).toBe('conflict')
  expect(edit.validate([4.25, 0]).status).toBe('clear')
  const third = { ...main, id: 'third', start: [5, 0], end: [6, 0] }
  expect(jointMove('end', a, b, third)!.validate([5, 0]).status).not.toBe('clear')
  expect(jointMove('end', a, b, { ...third, start: main.end })).toBeUndefined()
  expect(jointMove('end', a, b, { id: 'door', parentId: b.id, type: 'fixture' })).toBeUndefined()
})

test('A9 双墙角按原端序共用同一坐标，阻挡、翻转或新增接点拒绝', /** 反向存储与节点顺序不影响资格 */ () => {
  for (const reverse of [false, true]) {
    const a = reverse ? { ...main, start: main.end, end: main.start } : main
    const b = reverse ? { ...side, start: side.end, end: side.start } : side
    const end = reverse ? 'start' : 'end'
    const peer = reverse ? 'end' : 'start'
    const move = jointMove(end, b, a, obstacle(4.5, 1.5))!
    expect(move.validate([4, 0]).status).toBe('unchanged')
    expect(move.validate([0, 0]).status).toBe('invalid')
    expect(move.validate([0, 4]).status).toBe('invalid')
    expect(move.validate([5, 0]).status).toBe('conflict')
    const result = move.validate([3.5, 0.5])
    if (result.status !== 'clear') throw new Error(result.status)
    const [first, second] = result.replacements
    expect(first).toEqual({ ...a, [end]: [3.5, 0.5] })
    expect(second).toEqual({ ...b, [peer]: [3.5, 0.5] })
    expect(first[end]).toBe(second[peer])
    const extra: WallNode = { ...main, id: 'next', start: [5, 0], end: [6, 1] }
    expect(jointMove(end, a, b, extra)!.validate([5, 0]).status).toBe('invalid')
    expect(jointMove(end, a, b, { ...extra, start: [4, 0] })).toBeUndefined()
    expect(jointMove(end, a, b, { id: 'door', parentId: b.id, type: 'fixture' })).toBeUndefined()
  }
})

test('A9 逐角移动三角形、矩形、凸五边形与凹口，候选收口等于正式重建', /** 每次仅替换两条共享端的原墙 */ () => {
  const rings: WallNode['start'][][] = [
    [
      [0, 0],
      [6, 0],
      [3, 4],
    ],
    [
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4],
    ],
    [
      [0, 0],
      [6, 0],
      [6, 3],
      [3, 5],
      [0, 3],
    ],
    recessed,
  ]
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const walls = closedWalls([...ring.slice(i), ...ring.slice(0, i)])
      const [x, z] = walls[0]!.start
      const result = jointMove('start', ...walls)!.validate([x + 0.25, z - 0.25])
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.replacements).toHaveLength(2)
      expect(result.footprints).toEqual(
        buildJoinedWallPlans([...result.replacements, ...walls.slice(1, -1)]),
      )
    }
  }
  expect(jointMove('start', ...closedWalls(recessed))!.validate([3, 4]).status).toBe('invalid')
})

test('A9 拖动 U 形外角不能贴住远端凹口或轻微穿入', /** 凹口不与两面旋转墙直接接角 */ () => {
  const move = jointMove('end', ...closedWalls(recessed))!
  expect(move.validate([6, 2.6]).status).toBe('clear')
  const limit = 2.620794900027478
  for (const z of [limit, limit + 1e-7, limit + 0.1])
    expect(move.validate([6, z]).status).not.toBe('clear')
})

test.each([5, 10])(
  'A9 三角形底边拆为 %d 段后内侧接缝随顶角同步刷新',
  /** count 决定底边段数，内缩边共用三角形内心 */ (count) => {
    const x = count === 5 ? 6 : 10
    const base = Array.from(
      { length: count },
      /** i 为底边分段起点 */ (_, i): WallNode['start'] => [i * 2, 0],
    )
    const walls = closedWalls([[count * 2, 0], [x, 6], ...base])
    const branch: WallNode = { ...main, id: 'branch', start: [x, 0], end: [x, -2] }
    const move = jointMove('end', ...walls, branch)!
    const result = move.validate([x + 0.5, 5.5])
    if (result.status !== 'clear') throw new Error(result.status)
    const original = buildJoinedWallPlans([...walls, branch])
    for (const wall of walls.slice(2)) {
      expect(move.related).toContain(wall)
      /* C6 普通切缝保持垂直，只有顶角、支墙影响到的内缩端需要刷新 */
      const fixed = [wall.start, wall.end].every(/** 两端都不是底角或支墙接点 */ ([u]) => ![0, x, count * 2].includes(u))
      expect(result.changed.has(wall.id)).toBe(!fixed)
      if (fixed) expect(result.footprints.get(wall.id)?.outer).toEqual(original.get(wall.id)?.outer)
    }
    expect(result.footprints).toEqual(
      buildJoinedWallPlans([...result.replacements, ...walls.slice(2), branch]),
    )
  },
)

test('主墙让开但邻墙伸长撞到 Block 时整组拒绝，回拖仍可继续', /** 原墙均未占用新增的半米位置 */ () => {
  const block = obstacle(4, -0.5)
  const validate = validator(block)
  expect(validate(-1)).toMatchObject({ status: 'conflict', wallId: side.id, nodeId: block.id })
  expect(validate(-0.25).status).toBe('clear')
  expect(validate(0.5).status).toBe('clear')
  expect(validate(0).status).toBe('unchanged')
  expect(validate(3).status).toBe('invalid')
})

test('仅直角外伸部分发生穿透也拦截，冲突时保留两面墙的接角预览', /** 障碍在两条平端墙以外 */ () => {
  const block = obstacle(4.04, -1.075)
  const result = validator(block)(-1)
  expect(result).toMatchObject({ status: 'conflict', wallId: main.id, nodeId: block.id })
  if (result.status !== 'conflict') throw new Error(result.status)
  const bounds = getAxisAlignedBounds(blockDefinition.getFloorPlacementVolume(block)!)
  for (const wall of result.replacements) {
    const flat = wallDefinition.getFloorPlacementVolume(wall, undefined)!
    expect(overlapsFloorVolumes(getAxisAlignedBounds(flat), bounds)).toBe(false)
    const outline = result.footprints.get(wall.id)!
    expect(outline.outer).toEqual(
      expect.arrayContaining([
        [3.9, -0.9],
        [4.1, -1.1],
      ]),
    )
  }
})

test('直角外侧贴面、内侧空区和高度分离均放行', /** 真实墙顶为 3 m，平面角点接触遵循占用容差 */ () => {
  const upper = { ...obstacle(4, -0.5), parentId: 'upper' }
  const validate = validator(
    upper,
    obstacle(4, -0.5, 3),
    obstacle(2, -1, 4),
    obstacle(4.11, -0.5),
    obstacle(3.88, -0.88),
    obstacle(4.05, -1.1099995),
  )
  const result = validate(-1)
  if (result.status !== 'clear') throw new Error(result.status)
  expect(result.footprints).toEqual(buildJoinedWallPlans(result.replacements))
  expect(validator(obstacle(4.05, -1.109998))(-1).status).toBe('conflict')
  expect(validator(obstacle(4, -0.5, 2.99))(-1).status).toBe('conflict')
})

test('第三墙接点和仅墙带穿插分别拒绝，不能把碰撞当成自动接墙', /** 一端共线续接时两墙只有端盖接触 */ () => {
  const third = { ...main, id: 'third', start: [-1, -1], end: [0, -1] }
  expect(validator(third)(-1)).toMatchObject({
    status: 'conflict',
    nodeId: third.id,
    wallId: main.id,
    reason: expect.stringContaining('接点'),
  })
  expect(validator({ ...third, start: [1, -1.5], end: [1, -0.5] })(-1)).toMatchObject({
    status: 'conflict',
    nodeId: third.id,
    wallId: main.id,
  })
  expect(validator({ ...third, start: [1, -1.15], end: [3, -1.15] })(-1)).toMatchObject({
    status: 'conflict',
    nodeId: third.id,
    wallId: main.id,
    reason: expect.stringContaining('重叠'),
  })
  expect(validator({ ...third, start: [1, -1.2], end: [3, -1.2] })(-1).status).toBe('clear')
})

test('外部墙也使用正式接角，只有两墙共同伸出的外角碰到主墙', /** 两面外墙分别按平端测试时均与主墙分离 */ () => {
  const start = [-0.08, -1.18]
  const horizontal = { ...main, id: 'horizontal', start, end: [-1, -1.18] }
  const vertical = { ...main, id: 'vertical', start, end: [-0.08, -2] }
  expect(validator(horizontal)(-1).status).toBe('clear')
  expect(validator(vertical)(-1).status).toBe('clear')
  const hit = validator(horizontal, vertical)(-1)
  expect(hit).toMatchObject({ status: 'conflict', wallId: main.id, approximate: false })
  if (hit.status === 'conflict') expect([horizontal.id, vertical.id]).toContain(hit.nodeId)
})

test('同层弧墙只看真实弧带和端盖，极低弧墙仍符合文档独立性规则', /** 空弦与移动墙重合但弧身完全分离 */ () => {
  const arc = { ...main, id: 'arc', start: [-1, -1], end: [5, -1], curveOffset: 3 }
  expect(validator(arc)(-1).status).toBe('clear')
  const cap = { ...arc, start: [-2, -1], end: [0, -1], curveOffset: 0.5 }
  expect(validator(cap)(-1)).toMatchObject({
    status: 'conflict',
    nodeId: arc.id,
    reason: expect.stringContaining('接点'),
  })
  for (const height of [3, 1e-7]) {
    const crossing = { ...arc, start: [1, -1.5], end: [3, -1.5], curveOffset: -0.5, height }
    expect(validator(crossing)(-1)).toMatchObject({
      status: 'conflict',
      wallId: main.id,
      nodeId: arc.id,
      reason: expect.stringContaining('重叠'),
    })
  }
})

test('主墙受阻时也先排除退化的邻墙轮廓', /** 大坐标吞掉邻墙半厚，不能把坏轮廓交给预览 */ () => {
  const a = { ...main, start: [-3, -4], end: [0, 0] }
  const b = { ...side, start: a.end, end: [-4, 3], thickness: 0.002 }
  const block = obstacle(17592186044414.5, -13194139533314)
  const prepared = prepare(a, b, block)
  if (prepared.status !== 'ready') throw new Error(prepared.reason)
  expect(prepared.validate(-21990232555520).status).toBe('invalid')
})

test('被动伸缩的邻墙保留未扩大的历史穿透，新增穿透仍阻断', /** 远端原重叠和新占地分别检查 */ () => {
  const existing = obstacle(4, 2)
  const check = validator(existing)
  expect(check(0.5).status).toBe('clear')
  expect(check(-1).status).toBe('clear')
  const added = obstacle(4, -0.5)
  expect(validator(existing, added)(-1)).toMatchObject({
    status: 'conflict',
    wallId: side.id,
    nodeId: added.id,
  })
  /* 同一个旧障碍横跨接缝，伸长后与邻墙的交集超出原占地 */
  const crossing = createBlockNode({
    parentId: main.parentId,
    position: [4, 0, 0],
    size: [0.1, 1, 0.4],
  })
  expect(validator(crossing)(-1)).toMatchObject({
    status: 'conflict',
    wallId: side.id,
    nodeId: crossing.id,
  })
})

test('转向和异厚不影响接角验收，松开前不会修改正式节点', /** 同一对墙交换方向、连续推移再复核 */ () => {
  const a: WallNode = { ...main, start: [3, 4], end: [0, 0], thickness: 0.4 }
  const b: WallNode = { ...side, start: [7, 1], end: [3, 4], thickness: 0.15 }
  const result = prepare(b, a)
  if (result.status !== 'ready') throw new Error(result.reason)
  for (const d of [1, -1, 4.6]) {
    const checked = result.validate(d)
    if (checked.status !== 'clear') throw new Error(checked.status)
    expect(checked.footprints.get(a.id)?.joinedWallIds).toEqual(new Set([b.id]))
    expect(checked.footprints.get(b.id)?.joinedWallIds).toEqual(new Set([a.id]))
    expect(checked.replacements[0].start).toBe(checked.replacements[1].end)
  }
  expect(a.start).toEqual([3, 4])
  expect(b.end).toEqual([3, 4])
})

const left: WallNode = { ...main, id: 'left', start: [0, 3], end: [0, 0], thickness: 0.3 }
const back: WallNode = { ...main, id: 'back', start: [4, 3], end: [0, 3] }

test('A4 U 形和矩形按主墙起终点排序，两端同步反向伸缩且保留远端', /** 交换存储方向及输入顺序，闭合时对边仅参与接角 */ () => {
  for (const closed of [false, true]) {
    for (let mask = 0; mask < 16; mask++) {
      const walls = [main, left, side, back].map(
        /** index 对应需要反向的墙 */ (wall, index) =>
          mask & (1 << index) ? { ...wall, start: wall.end, end: wall.start } : wall,
      )
      const [a, b, c, d] = walls as [WallNode, WallNode, WallNode, WallNode]
      const move = prepare(c, ...(closed ? [d] : []), b, a)
      if (move.status !== 'ready') throw new Error(move.reason)
      for (const delta of [0.5, -0.75]) {
        const result = move.validate(mask & 1 ? -delta : delta)
        if (result.status !== 'clear') throw new Error(result.status)
        const [moved, ...neighbors] = result.replacements
        expect(neighbors.map(/** wall 保留原 ID */ (wall) => wall.id)).toEqual(
          mask & 1 ? ['side', 'left'] : ['left', 'side'],
        )
        expect(moved.start).toEqual([a.start[0], delta])
        expect(moved.end).toEqual([a.end[0], delta])
        for (const [i, neighbor] of neighbors.entries()) {
          const joint = i === 0 ? moved.start : moved.end
          const near = neighbor.start[1] === delta ? 'start' : 'end'
          expect(neighbor[near]).toBe(joint)
          expect(neighbor[near === 'start' ? 'end' : 'start']).toEqual([joint[0], 3])
        }
        const expected = buildJoinedWallPlans([...result.replacements, ...(closed ? [d] : [])])
        for (const wall of result.replacements)
          expect(result.footprints.get(wall.id)).toEqual(expected.get(wall.id))
        expect(d.start[1]).toBe(3)
      }
    }
  }
})

test('A4 任一端受阻或矩形净深消失时整组拒绝，允许回拖', /** 左右墙分别伸长撞物，短臂决定可推距离 */ () => {
  for (const [x, id] of [
    [0, 'left'],
    [4, 'side'],
  ] as const) {
    const block = obstacle(x, -0.5)
    const move = prepare(main, left, side, back, block)
    if (move.status !== 'ready') throw new Error(move.reason)
    expect(move.validate(-1)).toMatchObject({ status: 'conflict', wallId: id, nodeId: block.id })
    expect(move.validate(0.75).status).toBe('clear')
    expect(move.validate(2.8).status).toBe('invalid')
    expect(move.validate(3.5).status).toBe('invalid')
  }
  const unequal = planner(main, side, { ...left, start: [0, 1] })
  expect(unequal(0.5).status).toBe('candidate')
  expect(unequal(1.1).status).toBe('invalid')
})

test('A4 对边原收口已截短时拒绝外推，正常异厚矩形保留对边轮廓', /** 不能让未参与预览的对边在正式提交时改变形状 */ () => {
  const a: WallNode = { ...left, start: [0, 0.4] }
  const b: WallNode = { ...side, end: [4, 0.4] }
  const c: WallNode = { ...back, start: b.end, end: a.start, thickness: 0.5 }
  expect(prepare(main, a, b, c).status).toBe('invalid')
  const valid = { ...c, thickness: 0.35 }
  const move = prepare(main, a, b, valid)
  if (move.status !== 'ready') throw new Error(move.reason)
  const next = move.validate(-0.25)
  if (next.status !== 'clear') throw new Error(next.status)
  expect(next.footprints.get(valid.id)).toEqual(
    buildJoinedWallPlans([main, a, b, valid]).get(valid.id),
  )
})

test('A4 拒绝错向、外部分支、不完整闭环及带挂载的对边', /** 不能将不支持的组合退化为单端推墙 */ () => {
  const branch = { ...main, id: 'extra', start: [2, 3], end: [2, 5] }
  expect(prepare(main, side, { ...left, start: [0, -3] }).status).toBe('invalid')
  expect(prepare(main, side, left, { ...back, end: [1, 3] }).status).toBe('invalid')
  expect(prepare(main, side, left, { ...back, height: 2 }).status).toBe('invalid')
  expect(prepare(main, side, left, back, branch).status).toBe('invalid')
  expect(prepare(main, side, left, back, { ...branch, start: [0, 0] }).status).toBe('invalid')
  expect(
    prepare(main, side, left, back, { id: 'fixture', type: 'test', parentId: 'back' }).status,
  ).toBe('invalid')
})

/** 两个 4×3 m 矩形共用纵向的 main，坐标方向保持与矩形工具一致 */
function sharedRectangles(): WallNode[] {
  return [
    { ...side, id: 'main' },
    { ...main, id: 'bottom' },
    { ...back },
    { ...left, thickness: 0.2 },
    { ...main, id: 'eastBottom', start: [4, 0], end: [8, 0] },
    { ...main, id: 'eastTop', start: [8, 3], end: [4, 3] },
    { ...main, id: 'east', start: [8, 0], end: [8, 3] },
  ]
}

test('B8-2 弧形共墙推移经过异厚台阶时两臂只共边', /** 弧端中点偏离轴端，厚臂背角形成凹轮廓 */ () => {
  const walls = sharedRectangles()
  walls[0]!.curveOffset = -0.5
  walls[1]!.thickness = 0.08
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(-0.2).status).toBe('clear')
})

test('B8-2 厚度尾差不能让旋转共墙的弧端接缝消失', /** 两臂半厚偏移后的背角在楼层坐标中重合 */ () => {
  const walls = sharedRectangles()
  walls[0]!.curveOffset = -0.5
  walls[1]!.thickness += Number.EPSILON
  const c = Math.cos(0.53)
  const s = Math.sin(0.53)
  for (const wall of walls) {
    for (const key of ['start', 'end'] as const) {
      const [x, z] = wall[key]
      wall[key] = [x * c - z * s, z * c + x * s]
    }
  }
  expect(buildJoinedWallPlans(walls).get('main')?.joinedWallIds?.size).toBe(4)
})

test('C5 异厚共墙开口仍可改弯，斜臂保留平推约束', /** 反转端序并交换墙序，核对同端直臂与远端闭合 */ () => {
  for (const reverse of [false, true]) {
    const walls = sharedRectangles()
    walls[1]!.thickness = 0.3
    if (reverse) {
      for (const wall of walls) [wall.start, wall.end] = [wall.end, wall.start]
      walls.reverse()
    }
    /** group 按给定墙序准备一次固定端弯曲 */
    function bend(group: WallNode[]) {
      const nodes = Object.fromEntries(group.map(/** wall 保持正式 ID */ (wall) => [wall.id, wall]))
      return createWallCurveValidator('main', { schemaVersion: 2, units: 'meters', nodes, rootNodeIds: [] }, registry)
    }
    const edit = bend(walls)
    if (edit.status !== 'ready') throw new Error(edit.reason)
    const result = edit.validate(0.5)
    if (result.status !== 'clear') throw new Error(result.status)
    const curved = walls.map(/** 仅替换弓高 */ (wall) => wall.id === 'main' ? result.candidate : wall)
    const plans = buildJoinedWallPlans(curved)
    expect(plans.get('main')?.joinedWallIds?.size).toBe(4)
    expect(plans.get('bottom')!.outer).toContainEqual([4, -0.15])
    expect(plans.get('eastBottom')!.outer).toContainEqual([4, -0.1])
    for (const wall of curved) expect(plans.get(wall.id)).toEqual(result.footprints!.get(wall.id))
    expect(prepare(...curved).status).toBe('ready')
    const open = bend(walls.filter(/** 去掉一侧对墙 */ (wall) => wall.id !== 'east'))
    if (open.status !== 'ready') throw new Error(open.reason)
    const draft = open.validate(0.5)
    if (draft.status !== 'clear') throw new Error(draft.status)
    expect(draft.footprints!.get('bottom')!.outer).toContainEqual([4, -0.15])
    expect(draft.footprints!.get('eastBottom')!.outer).toContainEqual([4, -0.1])
  }
  const tilted = sharedRectangles()
  tilted[0]!.curveOffset = 0.5
  tilted[1]!.start = tilted[3]!.end = [0, -1]
  tilted[4]!.end = tilted[6]!.start = [8, 1]
  expect(buildJoinedWallPlans(tilted).get('main')?.joinedWallIds?.size).toBe(4)
  expect(prepare(...tilted).status).toBe('invalid')
})

/** tip 为右侧五边形外凸或内凹的顶点，左侧保持矩形 */
function sharedPentagon(tip: WallNode['start']): WallNode[] {
  const walls = sharedRectangles()
  const east = walls.pop()!
  return [...walls, { ...east, end: tip }, { ...east, id: 'return', start: tip }]
}

test('A8-3 相邻多边形只移动共墙与四条臂，斜向贯通边按原轴求交', /** 两个端点分别沿斜边与水平边滑动 */ () => {
  for (const reverse of [false, true]) {
    const walls = sharedPentagon([9, 1.5])
    walls[1]!.start = walls[3]!.end = [0, -1]
    walls[4]!.end = walls[6]!.start = [8, 1]
    if (reverse) {
      walls.reverse()
      for (const wall of walls) [wall.start, wall.end] = [wall.end, wall.start]
    }
    const move = prepare(...walls)
    if (move.status !== 'ready') throw new Error(move.reason)
    for (const d of [-0.5, 0.5]) {
      const result = move.validate(reverse ? -d : d)
      if (result.status !== 'clear') throw new Error(result.status)
      expect(result.replacements).toHaveLength(5)
      const expected = walls.map(
        /** wall 保留未连接到公共端的坐标 */ (wall) => {
          const next = { ...wall }
          for (const key of ['start', 'end'] as const) {
            const [x, z] = wall[key]
            if (x === 4) next[key] = [4 - d, z === 0 ? -d / 4 : z]
          }
          return next
        },
      )
      expect(expected).toEqual(expect.arrayContaining(result.replacements))
      expect(result.footprints).toEqual(buildJoinedWallPlans(expected))
    }
  }
})

test('A8-3 凹口、挂载、外部分支与断环不能漏过共墙校验', /** 固定链不参与提交但限制推移 */ () => {
  const walls = sharedPentagon([5, 1.5])
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(-0.25).status).toBe('clear')
  for (const d of [-0.95, -1.5, -3]) expect(move.validate(d).status).not.toBe('clear')
  expect(prepare(...walls.slice(0, -1)).status).toBe('invalid')
  expect(prepare(...walls, { id: 'door', type: 'fixture', parentId: 'return' }).status).toBe(
    'invalid',
  )
  const branch: WallNode = { ...main, id: 'branch', start: [5, 1.5], end: [6, 1.5] }
  expect(prepare(...walls, branch).status).toBe('invalid')
})

test('A8-3 凹形外墙越过共墙延长线后仍可反推', /** 远处折返段与共墙实体之间有 2 m 间距 */ () => {
  const walls = sharedRectangles()
  const east = walls.pop()!
  const points: WallNode['start'][] = [
    east.start,
    [10, 2],
    [10, 7],
    [4.25, 7],
    [4.25, 5],
    [8, 5],
    east.end,
  ]
  for (let i = 1; i < points.length; i++)
    walls.push({ ...east, id: 'part' + i, start: points[i - 1]!, end: points[i]! })
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  const result = move.validate(-0.5)
  if (result.status !== 'clear') throw new Error(result.status)
  const after = walls.map(
    /** wall 只覆盖提交的五面墙 */ (wall) =>
      result.replacements.find(/** next 按原 ID 匹配 */ (next) => next.id === wall.id) ?? wall,
  )
  const reverse = prepare(...after)
  if (reverse.status !== 'ready') throw new Error(reverse.reason)
  expect(reverse.validate(0.5).status).toBe('clear')
})

test('A8-3 临界斜率的共墙旋转平移后仍可反推', /** 起点臂与共墙夹角的正弦恰为 0.1 */ () => {
  const angle = Math.PI / 60
  /** point 按左右两侧构造斜臂，再将整体旋转三度并平移 */
  function transform(point: WallNode['start']): WallNode['start'] {
    const side = (point[0] - 4) / 4
    const x = point[1] ? side * 3 : side
    const z = point[1] ? 40 : side * Math.sqrt(99)
    return [
      100000 + x * Math.cos(angle) - z * Math.sin(angle),
      100000 + x * Math.sin(angle) + z * Math.cos(angle),
    ]
  }
  const walls = sharedRectangles().map(
    /** wall 以薄墙保留锐角净长 */ (wall) => ({
      ...wall,
      start: transform(wall.start),
      end: transform(wall.end),
      thickness: 0.02,
    }),
  )
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  const result = move.validate(0.5)
  if (result.status !== 'clear') throw new Error(result.status)
  const reverse = prepare(...result.replacements, walls[3]!, walls[6]!)
  if (reverse.status !== 'ready') throw new Error(reverse.reason)
  expect(reverse.validate(-0.5).status).toBe('clear')
})

test('A8-3 矩形对角线两端都是固定转角，不能按共墙平推', /** 保持外墙方向时没有非零解 */ () => {
  const diagonal: WallNode = { ...main, end: [4, 3] }
  const result = prepare(diagonal, { ...main, id: 'bottom' }, side, back, left)
  expect(result).toMatchObject({ status: 'invalid', reason: expect.stringContaining('转角') })
})

test('A10-5 异厚局部推墙继承共墙厚度，回齐只收兼容短段', /** 反向存储并旋转，分别核对外凸与内收 */ () => {
  for (const reverse of [false, true]) {
    /** point 从原矩形局部坐标旋转平移到工作层 */
    function transform([x, z]: WallNode['start']): WallNode['start'] {
      return [13 + x * 0.8 - z * 0.6, 17 + x * 0.6 + z * 0.8]
    }
    const walls = sharedRectangles().map(/** wall 只改底边与对边厚度，竖直共墙仍为 0.20 m */ (wall) => ({
      ...wall,
      id: wall.id === 'main' ? 'shared' : wall.id === 'bottom' ? 'main' : wall.id,
      start: transform(reverse ? wall.end : wall.start),
      end: transform(reverse ? wall.start : wall.end),
      thickness: wall.id === 'bottom' ? 0.3 : wall.id === 'back' ? 0.15 : 0.2,
    }))
    if (reverse) walls.reverse()
    const move = prepare(...walls)
    if (move.status !== 'ready') throw new Error(move.reason)
    for (const distance of [-0.5, 0.5]) {
      const delta = reverse ? -distance : distance
      const result = move.validate(delta)
      if (result.status !== 'clear' || !result.addition) throw new Error(result.status)
      expect(result.addition.thickness).toBe(0.2)
      expect(result.replacements[0].thickness).toBe(0.3)
      const stepped = walls.map(/** 按原 ID 还原正式快照 */ (wall) =>
        result.replacements.find(/** item 为本次实际改动 */ (item) => item.id === wall.id) ?? wall)
      const back = prepare(...stepped, { ...result.addition, id: 'bridge' })
      if (back.status !== 'ready') throw new Error(back.reason)
      expect(back.validate(-delta)).toMatchObject({ status: 'clear', deletionId: 'bridge' })
      const edited = prepare(...stepped, { ...result.addition, id: 'bridge', thickness: 0.3 })
      expect(edited).toMatchObject({ status: 'invalid', reason: expect.stringContaining('bridge') })
    }
  }
})

test('A10-5 异厚 T 接临界长度不因旋转或反向存储误拒', /** 内推 0.30 m 时主墙半厚恰好占短墙的一半 */ () => {
  for (const degrees of [0, 6, 37, 98, 175]) {
    const angle = degrees * Math.PI / 180
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    /** x、z 为双矩形基准的坐标 */
    function point(x: number, z: number): WallNode['start'] {
      return [13 + x * c - z * s, 17 + x * s + z * c]
    }
    const corners = [point(0, -3), point(4, -3), point(0, 0), point(4, 0), point(0, 3), point(4, 3)]
    const edges = [
      ['AB', 0, 1, 0.2], ['AC', 0, 2, 0.15], ['BD', 1, 3, 0.3], ['CD', 2, 3, 0.2],
      ['main', 4, 2, 0.3], ['DF', 3, 5, 0.15], ['EF', 4, 5, 0.2],
    ] as const
    for (const sign of [1, -1]) {
      const walls = edges.map(/** a、b 指向原端点，sign 控制存储方向 */ ([id, a, b, thickness]) => ({
        ...main, id, thickness, start: corners[sign > 0 ? a : b]!, end: corners[sign > 0 ? b : a]!,
      }))
      const move = prepare(...walls)
      if (move.status !== 'ready') throw new Error(move.reason)
      expect(move.validate(0.3 * sign).status, `${degrees}° / ${sign}`).toBe('clear')
      expect(move.validate(0.299999 * sign).status).toBe('invalid')
      expect(move.validate(0.300001 * sign).status).toBe('clear')
    }
  }
})

test('A10-5 主墙让开时仍复核邻墙外角和拖角后的远端收口', /** 右墙厚 0.15 m，主墙厚 0.30 m，远端横墙厚 0.20 m */ () => {
  const a = { ...main, thickness: 0.3 }
  const b = { ...side, thickness: 0.15 }
  const block = obstacle(4.06, -0.39)
  const push = prepare(a, b, left, back, block)
  if (push.status !== 'ready') throw new Error(push.reason)
  expect(push.validate(-0.5)).toMatchObject({ status: 'conflict', wallId: b.id, nodeId: block.id })
  expect(push.validate(-0.1).status).toBe('clear')
  const other: WallNode = { ...main, id: 'other', start: [4.106, 3.09], end: [4.106, 4], thickness: 0.01 }
  const joint = jointMove('end', a, b, left, back, other)!
  const result = joint.validate([2.5, 0])
  if (result.status !== 'conflict') throw new Error(result.status)
  expect(result.nodeId).toBe(other.id)
  const bounds = getAxisAlignedBounds(wallDefinition.getFloorPlacementVolume(other)!)
  for (const node of [...result.replacements, back]) {
    const volume = wallDefinition.getFloorPlacementVolume(node, result.footprints.get(node.id))!
    expect(overlapsFloorVolumes(bounds, getAxisAlignedBounds(volume))).toBe(node.id === back.id)
  }
  expect(joint.validate([3.9, 0]).status).toBe('clear')
})

test('A9-4 齐平外墙只推选中段，两向补墙且固定同轴邻段', /** 共墙竖直，左下边向下外推、向上内收 */ () => {
  for (const reverse of [false, true]) {
    const walls = sharedRectangles().map(/** 选中左侧底边 */ (wall) => ({
      ...wall,
      id: wall.id === 'main' ? 'shared' : wall.id === 'bottom' ? 'main' : wall.id,
      start: reverse ? wall.end : wall.start,
      end: reverse ? wall.start : wall.end,
    }))
    if (reverse) walls.reverse()
    const move = prepare(...walls)
    if (move.status !== 'ready') throw new Error(move.reason)
    const sign = reverse ? -1 : 1
    expect(move.validate(0).status).toBe('unchanged')
    for (const d of [-0.5, 0.5]) {
      const result = move.validate(sign * d)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.footprints.size).toBe(8)
      expect(result.addition?.id).toBeDefined()
      expect([result.addition?.start, result.addition?.end]).toEqual(
        reverse ? [[4, Math.max(d, 0)], [4, Math.min(d, 0)]] : [[4, Math.min(d, 0)], [4, Math.max(d, 0)]],
      )
      expect(result.replacements.map(/** 原 ID */ (node) => node.id).sort()).toEqual(
        d > 0 ? ['left', 'main', 'shared'] : ['left', 'main'],
      )
    }
    for (const d of [0.005, -0.1, 2.8, 3.5]) expect(move.validate(sign * d).status).toBe('invalid')
    const block = obstacle(4, -0.25)
    const blocked = prepare(...walls, block)
    if (blocked.status !== 'ready') throw new Error(blocked.reason)
    expect(blocked.validate(-0.5 * sign)).toMatchObject({ status: 'conflict', nodeId: block.id })
    expect(prepare(...walls, { id: 'child', parentId: 'shared', type: 'test' }).status).toBe('invalid')
    expect(prepare(...walls, { ...main, id: 'extra', start: [4, 0], end: [4, -1] }).status).toBe('invalid')
  }
})

test('A9-2、A9-5 错台同侧伸缩、回齐与反复跨点均从按下位置计算', /** 反转存储方向及枚举顺序后仍从同一物理侧推移 */ () => {
  const points: WallNode['start'][] = [[0, -3], [4, -3], [0, 0], [4, 0], [-0.5, 0], [-0.5, 3], [4, 3]]
  const edges = [
    ['AB', 0, 1], ['AC', 0, 2], ['BD', 1, 3], ['CD', 2, 3],
    ['GC', 4, 2], ['main', 5, 4], ['HF', 5, 6], ['DF', 3, 6],
  ] as const
  for (const reverse of [false, true]) {
    const walls = edges.map(/** a、b 指定墙两端 */ ([id, a, b]) => ({
      ...main, id, start: points[reverse ? b : a]!, end: points[reverse ? a : b]!,
    }))
    if (reverse) walls.reverse()
    const move = prepare(...walls)
    if (move.status !== 'ready') throw new Error(move.reason)
    const sign = reverse ? -1 : 1
    for (const d of [-0.5, 0.25]) {
      const result = move.validate(sign * d)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.replacements.map(/** 按原 ID 比对 */ (wall) => wall.id).sort()).toEqual(['GC', 'HF', 'main'])
      expect(result.footprints.size).toBe(8)
      for (const next of result.replacements) {
        const original = walls.find(/** 匹配原墙 */ (wall) => wall.id === next.id)!
        for (const key of ['start', 'end'] as const) {
          const [x, z] = original[key]
          expect(next[key]).toEqual([x === -0.5 ? x + d : x, z])
        }
      }
    }
    for (const d of [0.31, 0.499, 0.501, 0.69]) expect(move.validate(sign * d).status).toBe('invalid')
    for (const d of [1, 0.5, 0.25, 1, 0.5]) {
      const result = move.validate(sign * d)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.deletionId).toBe(d >= 0.5 ? 'GC' : undefined)
      expect(result.footprints.size).toBe(d === 0.5 ? 7 : 8)
      expect(result.addition !== undefined).toBe(d === 1)
      expect(result.footprints.has('GC')).toBe(d < 0.5)
    }
    for (const fields of [{ finish: { material: 'stone' } }, { label: '不得删除' }, { thickness: 0.24 }]) {
      const edited = prepare(...walls.map(/** 只编辑连接墙 */ (wall) =>
        wall.id === 'GC' ? { ...wall, ...fields } : wall,
      ))
      if (edited.status === 'ready') {
        for (const d of [0.5, 1]) expect(edited.validate(sign * d)).toMatchObject({ status: 'invalid', reason: expect.stringContaining('GC') })
      } else expect(edited.reason).toContain('GC')
    }
    const block = obstacle(-0.75, 0)
    const blocked = prepare(...walls, block)
    if (blocked.status !== 'ready') throw new Error(blocked.reason)
    expect(blocked.validate(-0.5 * sign)).toMatchObject({ status: 'conflict', wallId: 'GC' })
    const across = obstacle(0.25, 0)
    const crossing = prepare(...walls, across)
    if (crossing.status !== 'ready') throw new Error(crossing.reason)
    const conflict = crossing.validate(sign)
    if (conflict.status !== 'conflict') throw new Error('跨点连接墙应被阻挡')
    expect(conflict.nodeId).toBe(across.id)
    expect(conflict.wallId).toBe(conflict.addition?.id)
    for (const extra of [
      { type: 'test', id: 'window', parentId: 'GC' },
      { ...main, id: 'extra', start: [-0.25, 0], end: [-0.25, -1] },
      { ...main, id: 'extension', start: [-0.5, 0], end: [-1, 0] },
    ]) {
      const locked = prepare(...walls, extra)
      expect(locked).toMatchObject({ status: 'invalid', reason: expect.stringContaining('GC') })
    }
    const referenced = prepare(...walls, { type: 'test', id: 'other', parentId: 'floor', links: ['GC'] })
    if (referenced.status !== 'ready') throw new Error(referenced.reason)
    expect(referenced.validate(sign)).toMatchObject({ status: 'invalid', reason: expect.stringContaining('GC') })
    const inner = move.validate(sign)
    if (inner.status !== 'clear' || !inner.addition) throw new Error('缺少内收短墙')
    const inside = walls.filter(/** 只保留固定原墙 */ (wall) =>
      wall.id !== 'GC' && !inner.replacements.some(/** 本轮替换墙 */ (node) => node.id === wall.id),
    )
    const network = [...inside, ...inner.replacements, { ...inner.addition, id: 'CG' }]
    if (reverse) network.reverse()
    const extra = { ...main, id: 'extra', start: [0.25, 0], end: [0.25, 1] }
    expect(prepare(...network, extra)).toMatchObject({ status: 'invalid', reason: expect.stringContaining('CG') })
    const thin = prepare(...walls.map(
      /** 薄墙让直角限长低于 1 cm，单独验证正式分段下限 */ (wall) => ({ ...wall, thickness: 0.005 }),
    ))
    if (thin.status !== 'ready') throw new Error(thin.reason)
    expect(thin.validate(0.49 * sign).status).toBe('clear')
    expect(thin.validate(0.491 * sign)).toMatchObject({ status: 'invalid', reason: '错台推移后余段不足 1 厘米' })
  }
})

test('A9-1 双矩形两侧外墙双向推移，固定两个 T 接与远侧墙带', /** 左右外墙方向相反，分别从原快照推移 */ () => {
  for (const id of ['left', 'east']) {
    const walls = sharedRectangles().map(
      /** 将被推外墙交给测试入口 */ (wall) => ({
        ...wall,
        id: wall.id === 'main' ? 'shared' : wall.id === id ? 'main' : wall.id,
      }),
    )
    const before = buildJoinedWallPlans(walls)
    const move = prepare(...walls)
    if (move.status !== 'ready') throw new Error(move.reason)
    const x = id === 'left' ? 0 : 8
    for (const d of [-0.5, 0.5]) {
      const result = move.validate(d)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.replacements).toHaveLength(3)
      for (const wall of walls) {
        const next = result.replacements.find(/** 按原 ID 对照 */ (node) => node.id === wall.id)
        if (wall.start[0] !== x && wall.end[0] !== x) {
          expect(next).toBeUndefined()
          expect(result.footprints.get(wall.id)).toEqual(before.get(wall.id))
          continue
        }
        for (const key of ['start', 'end'] as const) {
          const [u, z] = wall[key]
          expect(next?.[key]).toEqual([u === x ? x + (x ? -d : d) : u, z])
        }
      }
    }
    for (const d of [3.8, 4, 4.5]) expect(move.validate(d).status).toBe('invalid')
    for (const offset of [0.25, 0.57]) {
      const block = obstacle(x ? x + offset : -offset, -0.08)
      const blocked = prepare(...walls, block)
      if (blocked.status !== 'ready') throw new Error(blocked.reason)
      expect(blocked.validate(-0.5)).toMatchObject({ status: 'conflict', nodeId: block.id })
    }
  }
})

test('A7 整边共墙按原 ID 只动五面，方向和枚举顺序不改变两侧接缝', /** 分别推向两个围合区，核对外边和墙带 */ () => {
  for (const reverse of [false, true]) {
    const walls = sharedRectangles()
    if (reverse) {
      walls.reverse()
      for (const wall of walls) [wall.start, wall.end] = [wall.end, wall.start]
    }
    const before = buildJoinedWallPlans(walls)
    const move = prepare(...walls)
    if (move.status !== 'ready') throw new Error(move.reason)
    for (const d of [-0.5, 0.5]) {
      const result = move.validate(reverse ? -d : d)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.replacements).toHaveLength(5)
      expect(result.footprints.size).toBe(7)
      for (const original of walls) {
        const candidate = result.replacements.find(
          /** node 按原墙身份查找 */ (node) => node.id === original.id,
        )
        if (original.id === 'left' || original.id === 'east') {
          expect(candidate).toBeUndefined()
          expect(result.footprints.get(original.id)).toEqual(before.get(original.id))
          continue
        }
        for (const key of ['start', 'end'] as const) {
          const [x, z] = original[key]
          expect(candidate?.[key]).toEqual([x === 4 ? x - d : x, z])
        }
        expect(result.footprints.get(original.id)?.joinedWallIds).toEqual(
          before.get(original.id)?.joinedWallIds,
        )
      }
    }
  }
})

test('A7 异厚横墙的台阶随接点平移', /** T 接背面各自保持原半厚，不能误判为截短 */ () => {
  const walls = sharedRectangles()
  walls[1]!.thickness = 0.25
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  const result = move.validate(0.5)
  if (result.status !== 'clear') throw new Error(result.reason)
  expect(result.footprints.get('bottom')!.outer).toContainEqual([3.5, -0.125])
  expect(result.footprints.get('eastBottom')!.outer).toContainEqual([3.5, -0.1])
  expect(move.validate(3.81).status).toBe('invalid')
})

test('A7 极薄横墙不能让固定对边的直角被截短', /** 横墙半厚小于点位容差，不能把直角误判为异厚 T 接的连续侧 */ () => {
  const walls = sharedRectangles()
  walls[0]!.thickness = 0.05
  walls[1]!.thickness = 1e-8
  walls[2]!.thickness = 1e-8
  walls[3]!.thickness = 0.3
  const move = prepare(...walls)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(3.81).status).toBe('invalid')
  expect(move.validate(3.6).status).toBe('clear')
})

test('A7 两侧净空、碰撞和闭合资格必须同时成立', /** 任何一侧受阻都要保留完整七墙预览或拒绝 */ () => {
  const walls = sharedRectangles()
  for (const d of [-1, 1]) {
    const block = obstacle(4 - d, 1.5)
    const move = prepare(...walls, block)
    if (move.status !== 'ready') throw new Error(move.reason)
    expect(move.validate(d)).toMatchObject({ status: 'conflict', wallId: 'main', nodeId: block.id })
    expect(move.validate(d * 0.5).status).toBe('clear')
    for (const limit of [3.8, 4, 5]) expect(move.validate(limit * d).status).toBe('invalid')
  }
  expect(prepare(...walls.slice(0, -1)).status).toBe('invalid')
  expect(prepare(...walls, { id: 'door', type: 'fixture', parentId: 'bottom' }).status).toBe(
    'invalid',
  )
  expect(prepare(...walls, { ...main, id: 'diagonal', end: [4, 3] }).status).toBe('invalid')
})

test('A6 已分段 T/X 接只移动选中轴，另一轴保留远端和各段身份', /** 不同枚举顺序和方向均按原 ID 检查 */ () => {
  const next: WallNode = { ...main, id: 'next', start: main.end, end: [8, 0] }
  const lower: WallNode = { ...side, id: 'lower', start: [4, -2], end: main.end }
  for (const extra of [[], [lower]]) {
    for (let mask = 0; mask < 16; mask++) {
      const group = [main, next, side, ...extra].map(
        /** wall 按 mask 单独反转 */ (wall, index) =>
          mask & (1 << index) ? { ...wall, start: wall.end, end: wall.start } : wall,
      )
      const move = prepare(...(mask % 2 ? group.reverse() : group))
      if (move.status !== 'ready') throw new Error(move.reason)
      const result = move.validate(mask % 2 ? -0.5 : 0.5)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.replacements).toHaveLength(group.length)
      for (const original of group) {
        const moved = result.replacements.find(
          /** wall 保留原 ID */ (wall) => wall.id === original.id,
        )!
        for (const end of ['start', 'end'] as const) {
          const [x, z] = original[end]
          expect(moved[end]).toEqual([x, z === 0 ? 0.5 : z])
        }
        expect(result.footprints.get(original.id)?.joinedWallIds?.size).toBe(group.length - 1)
      }
    }
  }
})

test.each([
  [8, 2, 0.2, 2.8],
  [1, 0, 0.02, 2.98],
] as const)(
  'A6 大坐标下旋转 %d 度的 X 缩短后仍能反推',
  /** degrees 为旋转角，skew 为支墙偏移，thickness 和 distance 使余段接近收口极限 */
  (degrees, skew, thickness, distance) => {
    const c = Math.cos((degrees * Math.PI) / 180)
    const s = Math.sin((degrees * Math.PI) / 180)
    /** x、z 是绕原点旋转前的局部坐标 */
    function point(x: number, z: number): [number, number] {
      return [100000 + x * c - z * s, 100000 + x * s + z * c]
    }
    const joint = point(4, 0)
    const walls = [
      { ...main, thickness, start: point(0, 0), end: joint },
      { ...main, thickness, id: 'next', start: joint, end: point(8, 0) },
      { ...side, thickness, id: 'lower', start: point(4 - skew, -3), end: joint },
      { ...side, thickness, start: joint, end: point(4 + skew, 3) },
    ]
    const move = prepare(...walls)
    if (move.status !== 'ready') throw new Error(move.reason)
    const result = move.validate(distance)
    if (result.status !== 'clear') throw new Error(result.reason)
    const reopened = prepare(...result.replacements)
    if (reopened.status !== 'ready') throw new Error(reopened.reason)
    const back = reopened.validate(-distance)
    if (back.status !== 'clear') throw new Error(back.reason)
    expect(back.replacements[0].end[0]).toBeCloseTo(joint[0], 8)
    expect(back.replacements[0].end[1]).toBeCloseTo(joint[1], 8)
  },
)

test('A6 斜交 X 的接点沿贯通墙滑动，同轴两段按新交点分配长度', /** 混合正式与临时分段，贯通墙端点不动 */ () => {
  const next: WallNode = { ...main, id: 'next', start: main.end, end: [8, 0] }
  const cross: WallNode = { ...side, start: [1, -3], end: [7, 3] }
  const move = prepare(next, cross, main)
  if (move.status !== 'ready') throw new Error(move.reason)
  const result = move.validate(1)
  if (result.status !== 'clear') throw new Error(result.reason)
  expect(result.replacements).toEqual([
    { ...main, start: [0, 1], end: [5, 1] },
    { ...next, start: [5, 1], end: [8, 1] },
    cross,
  ])
  const reopened = prepare(...result.replacements)
  if (reopened.status !== 'ready') throw new Error(reopened.reason)
  expect(reopened.validate(-1)).toMatchObject({
    status: 'clear',
    replacements: [main, next, cross],
  })
  expect(move.validate(2.99).status).toBe('invalid')
})

test('A6 未拆墙身按原 ID 滑动接点，不把显示分段写成新墙', /** 横墙和竖墙分别贯通，覆盖 T 接两个方向和 X 交 */ () => {
  for (const x of [2, 4]) {
    for (const z of [-1, 0]) {
      if (x === 4 && z === 0) continue
      const cross: WallNode = { ...side, start: [x, z], end: [x, 3] }
      const move = prepare(main, cross)
      if (move.status !== 'ready') throw new Error(move.reason)
      const result = move.validate(0.5)
      if (result.status !== 'clear') throw new Error(result.reason)
      expect(result.replacements).toEqual([
        { ...main, start: [0, 0.5], end: [4, 0.5] },
        z === 0 ? { ...cross, start: [x, 0.5] } : cross,
      ])
      expect(result.footprints.get(cross.id)?.outer).not.toEqual(
        buildJoinedWallPlans([main, cross]).get(cross.id)?.outer,
      )
      expect(move.validate(3.1).status).toBe('invalid')
    }
  }
})

test('A6 贯通墙的历史重叠与正式拆段结论一致，移动接缝新增的穿透仍拒绝', /** 竖墙上臂已有重叠，旧横墙占用区另放一个方块 */ () => {
  const upper: WallNode = { ...side, end: [4, 3] }
  const lower: WallNode = { ...side, id: 'lower', start: [4, -3], end: [4, 0] }
  const through: WallNode = { ...upper, start: lower.start }
  const horizontal: WallNode = { ...main, end: [8, 0] }
  const next: WallNode = { ...main, id: 'next', start: main.end, end: horizontal.end }
  const added = obstacle(3.93, 0)
  for (const group of [
    [main, through],
    [main, upper, lower],
  ]) {
    for (const z of [0.2, 0]) {
      const stationary = prepare(...group, obstacle(4.07, z))
      if (stationary.status !== 'ready') throw new Error(stationary.reason)
      expect(stationary.validate(0.5).status).toBe('clear')
    }
  }
  for (const group of [
    [horizontal, through],
    [main, next, upper, lower],
    [main, through],
    [main, upper, lower],
  ]) {
    const move = prepare(...group, obstacle(4, 2))
    if (move.status !== 'ready') throw new Error(move.reason)
    expect(move.validate(0.5).status).toBe('clear')
    const blocked = prepare(...group, added)
    if (blocked.status !== 'ready') throw new Error(blocked.reason)
    expect(blocked.validate(0.5)).toMatchObject({ status: 'conflict', nodeId: added.id })
  }
})

test('A6 短余段、歧义和额外连接受阻，同轴延伸段撞物整组回退', /** 极薄墙也保留绘墙的 1 cm 下限 */ () => {
  const next: WallNode = { ...main, id: 'next', start: main.end, end: [8, 0] }
  const thin = prepare({ ...main, thickness: 0.001 }, { ...next, thickness: 0.001 }, side)
  if (thin.status !== 'ready') throw new Error(thin.reason)
  expect(thin.validate(2.991).status).toBe('invalid')
  expect(thin.validate(2.99).status).toBe('clear')
  const block = obstacle(7, 1)
  const move = prepare(main, next, side, block)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(1)).toMatchObject({ status: 'conflict', wallId: next.id, nodeId: block.id })
  expect(move.validate(-1).status).toBe('clear')
  for (const extra of [
    { ...side, id: 'fork', end: [5, -3] },
    { ...side, id: 'overlap', end: [4, 5] },
    { ...side, id: 'remote', start: [8, 0], end: [8, 3] },
    { id: 'opening', type: 'fixture', parentId: next.id },
  ])
    expect(prepare(main, side, next, extra).status).toBe('invalid')
  /* 近似共轴的两段若都指向左侧，不能把重叠的 Y 接当成贯通 T 接 */
  expect(prepare(main, side, { ...next, end: [1, 1e-9] }).status).toBe('invalid')
})

test('A5 三角形推边保留顶点、斜率与两面净长，反向存储结果一致', /** 两腰长 5 m，底角半角余切为 2 */ () => {
  const base: WallNode = { ...main, end: [6, 0] }
  const a: WallNode = { ...left, start: [3, 4], thickness: 0.2 }
  const b: WallNode = { ...side, start: base.end, end: a.start }
  for (const sign of [1, -1]) {
    const move =
      sign === 1
        ? prepare(base, a, b)
        : prepare({ ...b, start: b.end, end: b.start }, a, {
            ...base,
            start: base.end,
            end: base.start,
          })
    if (move.status !== 'ready') throw new Error(move.reason)
    for (const d of [3.8, 4, 4.1]) expect(move.validate(sign * d).status).toBe('invalid')
    for (const d of [-0.5, 0.5]) {
      const next = move.validate(sign * d)
      if (next.status !== 'clear') throw new Error(next.reason)
      const [moved, first, second] = next.replacements
      const x = d * 0.75
      expect(moved.start).toEqual([sign === 1 ? x : 6 - x, d])
      expect(moved.end).toEqual([sign === 1 ? 6 - x : x, d])
      expect(first.end).toBe(moved.start)
      expect(sign === 1 ? second!.start : second!.end).toBe(moved.end)
      const outer = next.footprints.get(base.id)!.outer
      expect(Math.abs(outer[1]![0] - outer[0]![0])).toBeCloseTo(6 - 2 * x + sign * 0.4, 10)
      expect(Math.abs(outer[2]![0] - outer[3]![0])).toBeCloseTo(6 - 2 * x - sign * 0.4, 10)
    }
  }
})

test('A5 锐角与钝角保留邻墙方向，自由端只沿法向移动', /** 斜接越过固定端或延伸撞物时拒绝 */ () => {
  for (const x of [3, 5]) {
    const arm: WallNode = { ...side, end: [x, 3] }
    const block = obstacle(4 - (x - 4) / 6, -0.5)
    const move = prepare(main, arm, block)
    if (move.status !== 'ready') throw new Error(move.reason)
    expect(move.validate(-1)).toMatchObject({
      status: 'conflict',
      wallId: arm.id,
      nodeId: block.id,
    })
    expect(move.validate(3.1).status).toBe('invalid')
    expect(move.validate(1.5)).toMatchObject({
      status: 'clear',
      replacements: [{ start: [0, 1.5], end: [(4 + x) / 2, 1.5] }, { end: [x, 3] }],
    })
  }
})

test('A5 位移放大十倍的临界斜接提交后仍可反推', /** 重新读取缩短后的邻墙，角度舍入不能锁住原墙 */ () => {
  const arm: WallNode = { ...side, end: [4 + Math.sqrt(99), 1] }
  const move = prepare(main, arm)
  if (move.status !== 'ready') throw new Error(move.reason)
  const next = move.validate(0.3)
  if (next.status !== 'clear') throw new Error(next.reason)
  const reopened = prepare(...next.replacements)
  if (reopened.status !== 'ready') throw new Error(reopened.reason)
  const restored = reopened.validate(-0.3)
  if (restored.status !== 'clear') throw new Error(restored.reason)
  expect(restored.replacements[0].end[0]).toBeCloseTo(4, 10)
  expect(prepare(main, { ...arm, end: [14, 1] })).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('近乎平行'),
  })
})

test('A5 只允许唯一斜接，不能把同端分支、两臂交叉或近邻当成三角形', /** 交换枚举顺序也不允许任选一条分支 */ () => {
  const arm: WallNode = { ...left, start: [6, 5], thickness: 0.2 }
  const fork: WallNode = { ...side, id: 'fork', end: [5, 3] }
  expect(prepare(main, arm, side).status).toBe('ready')
  for (const group of [
    [main, side, fork],
    [fork, side, main],
  ]) {
    expect(prepare(...group).status).toBe('invalid')
  }
  expect(prepare(main, arm, { ...side, end: [4, 4] }).status).toBe('invalid')
  expect(prepare(main, arm, { ...side, end: [6, 5 + 1e-9] }).status).toBe('invalid')
})

test('A5 梯形斜边固定对边，开口两臂延长至交叉前就须保留净宽', /** 外推收窄时不可让主墙翻向 */ () => {
  const a: WallNode = { ...left, start: [-2, 3] }
  const b: WallNode = { ...side, end: [6, 3] }
  const c: WallNode = { ...back, start: b.end, end: a.start }
  for (const extra of [[], [c]]) {
    const move = prepare(b, ...extra, main, a)
    if (move.status !== 'ready') throw new Error(move.reason)
    for (const d of [-3.1, -3, -2.95]) expect(move.validate(d).status).toBe('invalid')
    const result = move.validate(0.75)
    if (result.status !== 'clear') throw new Error(result.reason)
    expect(result.replacements[0]).toMatchObject({ start: [-0.5, 0.75], end: [4.5, 0.75] })
    if (extra.length)
      expect(result.footprints.get(c.id)).toEqual(buildJoinedWallPlans([main, a, b, c]).get(c.id))
  }
})

test('C3 墙身预览长度按邻墙身份配对，不把固定 AD 写回文档', /** 正向和反向的伸缩臂及固定墙顺序必须与预览订阅一致 */ () => {
  const ab: WallNode = { ...main, id: 'AB', end: [6, 0] }
  const ad: WallNode = { ...main, id: 'AD', end: [4.5, 6] }
  for (const reverse of [false, true]) {
    const cb: WallNode = { ...main, start: reverse ? [6, 0] : [3, 4], end: reverse ? [3, 4] : [6, 0] }
    const move = prepare(cb, ad, ab)
    if (move.status !== 'ready') throw new Error(move.reason)
    const result = move.validate(reverse ? -0.24 : 0.24)
    if (result.status !== 'clear') throw new Error(result.status)
    expect(result.affected.slice(1).map(/** 预览行 ID */ node => node.id))
      .toEqual(move.neighbors.map(/** 原属性栏行 ID */ node => node.id))
    expect(result.replacements.map(/** 只提交真实变化的墙 */ node => node.id)).toEqual(['main', 'AB'])
    expect(result.affected.find(/** AD 只刷新接缝 */ node => node.id === 'AD')).toEqual(ad)
  }
})

test('C3 贯通轴远端再分段不改变伸缩范围，新增占用与越过原接点均拒绝', /** 延长 CD 至 E，D 仍为固定点 */ () => {
  const cb: WallNode = { ...main, start: [3,4], end: [6,0] }
  const ab: WallNode = { ...main, id: 'AB', end: cb.end }
  const ac: WallNode = { ...main, id: 'AC', end: cb.start }
  const cd: WallNode = { ...main, id: 'CD', start: cb.start, end: [4.5,6] }
  const de: WallNode = { ...main, id: 'DE', start: cd.end, end: [6,8] }
  const block = obstacle(4.5 + 0.8 * 0.5, 2 + 0.6 * 0.5)
  const move = prepare(cb, ab, ac, cd, de, block)
  if (move.status !== 'ready') throw new Error(move.reason)
  expect(move.validate(0.5)).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(move.validate(2.5).status).toBe('invalid')
  for (const d of [0.24,-0.24]) {
    const result = move.validate(d)
    if (result.status !== 'clear') throw new Error(result.status)
    expect(result.replacements).toHaveLength(4)
    expect(result.replacements.find(/** 只检查 CD 的原始远端 */ node => node.id === 'CD')!.end).toEqual(cd.end)
  }
})

test.each(['支墙调厚', '底边调厚', '滑动'])('C4 分段三角形%s时整圈预览与重算一致', /** action 决定改变支墙厚度、底边厚度或接点位置 */ (action) => {
  const walls: WallNode[] = [
    { ...main, id: 'slope', start: [5, 0], end: [0, 3] },
    { ...main, id: 'left', start: [0, 3], end: [0, 0] },
  ]
  for (let i = 0; i < 5; i++) {
    walls.push({ ...main, id: 'base' + i, start: [i, 0], end: [i + 1, 0] })
    if (i) walls.push({ ...main, id: 'arm' + i, start: [i, 0], end: [i, -2] })
  }
  const nodes = Object.fromEntries(walls.map(/** 以墙 ID 保留原段 */ (node) => [node.id, node]))
  const snapshot: SceneSnapshot = { schemaVersion: 2, units: 'meters', nodes, rootNodeIds: [] }
  const original = buildJoinedWallPlans(walls)
  const id = action === '底边调厚' ? 'base4' : 'arm4'
  const thickness = createWallThicknessValidator(id, snapshot, registry)
  if (thickness.status !== 'ready') throw new Error(thickness.reason)
  const result = action === '滑动'
    ? prepareWallJointMove(id, 'start', snapshot, registry)!.validate([4.2, 0.1])
    : thickness.validateValue(0.3)
  if (result.status !== 'clear') throw new Error(result.status)
  const changed = 'replacements' in result ? result.replacements : [result.candidate]
  const latest = buildJoinedWallPlans(walls.map(/** 按实际提交顺序重建 */ (node) =>
    changed.find(/** replacement 为正式写入项 */ (replacement) => replacement.id === node.id) ?? node))
  for (const [key, plan] of latest) {
    const preview = 'changed' in result && !result.changed.has(key) ? undefined : result.footprints?.get(key)
    expect((preview ?? original.get(key))?.outer, key).toEqual(plan.outer)
  }
})

test('C4 旋转与交换选中臂不改变 T 点落位，反向存储仍保留远端', /** 每次从同一物理接点出发，指针偏离轴线半米 */ () => {
  for (const angle of [0, 0.41, -1.7]) for (const reverse of [false, true]) {
    /** x 和 z 是旋转前的楼层坐标 */
    function point(x: number, z: number): WallNode['start'] {
      return [x * Math.cos(angle) - z * Math.sin(angle), x * Math.sin(angle) + z * Math.cos(angle)]
    }
    const arms = [point(-4, 0), point(3, 0), point(0, 3)].map(
      /** far 为原固定端，i 区分异厚贯通段和支墙 */ (far, i) => ({
        ...main, id: String(i), thickness: i === 1 ? 0.3 : 0.2,
        start: reverse ? far : point(0, 0), end: reverse ? point(0, 0) : far,
      }))
    const nodes = Object.fromEntries(arms.map(/** 按正式身份建索引 */ (arm) => [arm.id, arm]))
    const endpoint = reverse ? 'end' : 'start'
    for (const arm of arms) {
      const move = prepareWallJointMove(arm.id, endpoint, { schemaVersion: 2, units: 'meters', nodes, rootNodeIds: [] }, registry)!
      expect(move.validate(point(0, 0.5)).status).toBe('unchanged')
      expect(move.validate(point(-5, 0)).status).toBe('invalid')
      const result = move.validate(point(0.4, 0.5))
      if (result.status !== 'clear') throw new Error(result.status)
      expect(result.replacements).toHaveLength(3)
      const joint = result.replacements[0][endpoint]
      for (const i of [0, 1] as const) expect(joint[i]).toBeCloseTo(point(0.4, 0)[i], 10)
      for (const node of result.replacements) {
        expect(node[endpoint]).toBe(joint)
        expect(node).toEqual({ ...nodes[node.id], [endpoint]: joint })
      }
    }
  }
})

test('C4 整墙上相邻 T 点各自限位，调厚、滑动均保留另一支墙', /** 贯通墙共三个临时区间，右侧接点不能被跨过 */ () => {
  const host: WallNode = { ...main, id: 'host', end: [8, 0] }
  const branch: WallNode = { ...side, id: 'main' }
  const next: WallNode = { ...side, id: 'next', start: [6, 0], end: [6, -3] }
  const move = jointMove('start', host, branch, next)!
  expect(move.owners).toEqual(new Set(['main', 'host']))
  expect(move.validate([6.5, 0]).status).toBe('invalid')
  const result = move.validate([4.5, 0.25])
  if (result.status !== 'clear') throw new Error(result.status)
  expect(result.replacements).toEqual([{ ...branch, start: [4.5, 0] }])
  expect(result.footprints.get(host.id)).toEqual(buildJoinedWallPlans([host, ...result.replacements, next]).get(host.id))
  const snapshot: SceneSnapshot = { schemaVersion: 2, units: 'meters', nodes: { host, main: branch, next }, rootNodeIds: [] }
  for (const wall of [branch, host]) {
    const edit = createWallThicknessValidator(wall.id, snapshot, registry)
    if (edit.status !== 'ready') throw new Error(edit.reason)
    const thick = edit.validateValue(0.3)
    if (thick.status !== 'clear') throw new Error(thick.status)
    const plans = buildJoinedWallPlans([host, branch, next].map(/** 只替换所选原墙 */ (node) =>
      node === wall ? thick.candidate : node))
    expect(thick.footprints?.get(host.id)).toEqual(plans.get(host.id))
  }
})

test('C4 T 点回拖解除碰撞，X 点无唯一轴时保持锁定和独立调厚', /** 正式四段与墙身接入共用轴线约束 */ () => {
  const right: WallNode = { ...main, id: 'right', start: main.end, end: [8, 0] }
  const upper: WallNode = { ...side, id: 'upper', end: [4, -3] }
  const block = obstacle(4.5, 1.5)
  const move = jointMove('end', main, side, right, block)!
  expect(move.validate([5, 0])).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(move.validate([3.5, 0]).status).toBe('clear')
  expect(jointMove('end', main, side, right, { id: 'door', parentId: right.id, type: 'fixture' })).toBeUndefined()
  for (const cross of [[side, upper], [{ ...side, start: upper.end }]]) {
    const nodes = Object.fromEntries([main, right, ...cross].map(/** 以正式墙身份索引 */ (node) => [node.id, node]))
    const actions = prepareWallActions(main, { schemaVersion: 2, units: 'meters', nodes, rootNodeIds: [] }, registry)
    expect(actions.joints.end).toBeUndefined()
    expect(actions.endpointReasons.end).toContain('多条贯通轴')
    expect(actions.thickness.status).toBe('ready')
  }
})

test('C3 连续共墙只重算本地接缝，保留远处墙体的正式碰撞', /** 逐层连接 24 个矩形，上边推移只改变上方三面墙 */ () => {
  const walls: WallNode[] = [main]
  for(let i=0;i<24;i++) {
    const z = i*3
    walls.push(
      {...main, id:'l'+i, start:[0,z], end:[0,z+3]},
      {...main, id:'r'+i, start:[4,z], end:[4,z+3]},
      {...main, id:'b'+i, start:[0,z+3], end:[4,z+3]},
    )
  }
  const move=prepare(...walls)
  if(move.status!=='ready') throw new Error(move.reason)
  const result=move.validate(0.2)
  if(result.status!=='clear') throw new Error(result.status)
  expect(result.affected.map(/** 仅第一排 */ node=>node.id).sort()).toEqual(['l0','main','r0'])
  expect(result.footprints.size).toBeLessThan(20)
  expect(move.validate(3.1).status).toBe('invalid')
  const slide = jointMove('start', ...walls.slice(1, 3), ...walls.slice(4), { ...walls[3]!, id: 'main' }, { ...main, id: 'top' })!
  expect(slide.related.length).toBeLessThan(8)
  const shifted = slide.validate([0, 3.2])
  if (shifted.status !== 'clear') throw new Error(shifted.status)
  expect(shifted.footprints.size).toBeLessThan(20)
})
