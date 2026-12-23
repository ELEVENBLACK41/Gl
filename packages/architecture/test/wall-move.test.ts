/** 核对等高直墙 L 接的端点联动、真实接角和整组占用 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  getAxisAlignedBounds,
  NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { blockDefinition, createBlockNode } from '@gl/nodes'
import { expect, test } from 'vitest'
import { buildJoinedWallPlans, type WallNode, wallDefinition } from '../src/index.js'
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

test('只接受互为唯一邻墙的等高直角，拒绝近似共点和墙身交点', /** 同层不同连接关系必须分别判定 */ () => {
  expect(prepare(main).status).toBe('invalid')
  for (const patch of [
    { height: 2 },
    { parentId: 'other' },
    { curveOffset: 0.5 },
    { end: [5, 3] },
    { end: [7, 0] },
    { start: [4, 1e-9] },
    { start: [4, -1] },
    { start: [2, 0], end: [2, 3] },
    { start: [2, -1], end: [2, 3] },
  ]) {
    expect(prepare(main, { ...side, ...patch }).status).toBe('invalid')
  }
  expect(prepare({ ...main, curveOffset: -0.5 }, side).status).toBe('invalid')
  for (const parentId of [main.id, side.id]) {
    expect(prepare(main, side, { id: 'opening', type: 'fixture', parentId }).status).toBe('invalid')
  }
  for (const start of [
    [0, 0],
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
