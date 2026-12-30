/** 验证单墙弧线、固定端弯曲候选与直弧、弧弧接角轮廓 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  getSimpleRingWinding,
  NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { expect, test } from 'vitest'
import { type WallNode, wallDefinition } from '../src/index.js'
import { getWallGeometry } from '../src/wall/geometry.js'
import { joinWallCurveEnd, joinWallCurvePair } from '../src/wall/joins.js'
import { buildWallRing } from '../src/wall/plan.js'
import {
  buildWallCurveRing,
  getWallCurveFrame,
  getWallCurveGeometry,
  getWallCurveOffset,
  projectToWallCurve,
} from '../src/wall/wall-curve.js'
import { prepareWallCornerCurve } from '../src/wall/wall-edit.js'

const wall = { start: [0, 0], end: [4, 0], thickness: 0.2 } as const

/** actual 和 expected 为楼层局部坐标或方向，允许三角函数的浮点尾差 */
function expectPoint(actual: FloorPlanPoint, expected: FloorPlanPoint) {
  expect(actual[0]).toBeCloseTo(expected[0], 12)
  expect(actual[1]).toBeCloseTo(expected[1], 12)
}

test('四米弦的正负弓高镜像，弦向偏移不改变弓高', /** 核对实施计划的半米弓高基准 */ () => {
  for (const sign of [1, -1]) {
    const offset = sign * 0.5
    const curve = getWallCurveGeometry(wall, offset)!
    expect(getWallCurveOffset(wall, [9, -offset])).toBe(offset)
    expect(curve.chord.length).toBe(4)
    expect(curve.midpoint).toEqual([2, -offset])
    expect(curve.length).toBeCloseTo(4.164637273156693, 12)
    expect(curve.arc).toMatchObject({
      center: [2, sign * 3.75],
      radius: 4.25,
      innerRadius: 4.15,
      outerRadius: 4.35,
    })
    const start = getWallCurveFrame(curve, 0)!
    const end = getWallCurveFrame(curve, 1)!
    expect(start.point).toBe(wall.start)
    expect(end.point).toBe(wall.end)
    expectPoint(start.tangent, [15 / 17, (-sign * 8) / 17])
    expectPoint(end.normal, [(-sign * 8) / 17, 15 / 17])
    expectPoint(getWallCurveFrame(curve, 0.5)!.point, curve.midpoint)
  }
})

test('缺省和零弓高沿用直墙几何，忽略旧节点同名扩展字段', /** 直线投影也限制在端点之间 */ () => {
  const legacy = { ...wall, curveOffset: 0.5 }
  const curve = getWallCurveGeometry(legacy)!
  expect(curve).toEqual(getWallCurveGeometry(wall, 0))
  expect(curve.arc).toBeNull()
  expect(curve.length).toBe(4)
  expect(buildWallCurveRing(curve)).toEqual(
    buildWallRing(wall.start, wall.end, getWallGeometry(wall)!),
  )
  expect(projectToWallCurve(curve, [1, 3])).toMatchObject({
    point: [1, 0],
    station: 1,
    distance: 3,
  })
  expect(projectToWallCurve(curve, [6, 0])?.point).toEqual(wall.end)
})

test('反向斜墙同时反转弓高，物理轮廓不变，弧长站位互补', /** 内外偏移点都投回同一中心线 */ () => {
  const segment = { start: [-2, 7], end: [1, 11], thickness: 0.4 } as const
  const forward = getWallCurveGeometry(segment, 1)!
  const reverse = getWallCurveGeometry({ ...segment, start: segment.end, end: segment.start }, -1)!
  expect(getWallCurveOffset(segment, forward.midpoint)).toBeCloseTo(1, 12)
  const ring = buildWallCurveRing(forward)!
  const reversed = buildWallCurveRing(reverse)!
  expect(reversed.length).toBe(ring.length)
  for (let i = 0; i < ring.length; i++) {
    expectPoint(reversed[(i + ring.length / 2) % ring.length]!, ring[i]!)
  }
  for (const t of [0, 0.125, 0.5, 0.8, 1]) {
    const { point, tangent, normal } = getWallCurveFrame(forward, t)!
    const opposite = getWallCurveFrame(reverse, 1 - t)!
    expectPoint(opposite.point, point)
    expectPoint(opposite.tangent, [-tangent[0], -tangent[1]])
    expectPoint(opposite.normal, [-normal[0], -normal[1]])
    for (const side of [-0.2, 0.2]) {
      const hit: FloorPlanPoint = [point[0] + side * normal[0], point[1] + side * normal[1]]
      const projected = projectToWallCurve(forward, hit)!
      expectPoint(projected.point, point)
      expect(projected.t).toBeCloseTo(t, 12)
      expect(projected.distance).toBeCloseTo(0.2, 12)
      expect(projected.station + projectToWallCurve(reverse, hit)!.station).toBeCloseTo(
        forward.length,
        12,
      )
    }
  }
})

test('极浅弧保留非零弓高和四分点，投影不退化为圆心相减', /** 绝对圆心已远超弓高所在的精度范围 */ () => {
  const curve = getWallCurveGeometry(wall, 1e-12)!
  const sample = getWallCurveFrame(curve, 0.25)!
  expect(sample.point[0]).toBeCloseTo(1, 12)
  expect(sample.point[1]).toBeCloseTo(-7.5e-13, 22)
  expect(projectToWallCurve(curve, sample.point)?.t).toBeCloseTo(0.25, 12)
  expect(buildWallCurveRing(curve)).toHaveLength(6)
})

test('半圆包含两端和弧顶，背面投影取最近端点', /** 厚墙在内半径仍为正时形成简单环 */ () => {
  const curve = getWallCurveGeometry({ ...wall, thickness: 3.99 }, 2)!
  expect(curve.arc?.angle).toBe(Math.PI)
  expect(curve.length).toBeCloseTo(2 * Math.PI, 12)
  expectPoint(getWallCurveFrame(curve, 0)!.tangent, [0, -1])
  expectPoint(getWallCurveFrame(curve, 1)!.tangent, [0, 1])
  expect(getSimpleRingWinding(buildWallCurveRing(curve)!)).toBe(1)
  expect(projectToWallCurve(curve, [2, 0])?.point).toEqual(wall.start)
  expect(projectToWallCurve(curve, [1, 5])?.point).toEqual(wall.start)
  expect(projectToWallCurve(curve, [3, 5])?.point).toEqual(wall.end)
  expect(projectToWallCurve(curve, [2, -3])?.point).toEqual(curve.midpoint)
})

test('自适应采样保留弧中点，内外侧每段的径向误差不超过半毫米', /** 直接量取弦中点与圆心的距离 */ () => {
  for (const offset of [0.5, -0.5, 2, -2]) {
    const curve = getWallCurveGeometry(wall, offset)!
    const { center, innerRadius, outerRadius } = curve.arc!
    const ring = buildWallCurveRing(curve)!
    const count = ring.length / 2 - 1
    expect(count % 2).toBe(0)
    expect(getSimpleRingWinding(ring)).toBe(1)
    expectPoint(ring[count / 2]!, [2, -offset - 0.1])
    expectPoint(ring[ring.length - 1 - count / 2]!, [2, -offset + 0.1])
    for (const right of [true, false]) {
      const outer = offset > 0 ? right : !right
      const radius = outer ? outerRadius : innerRadius
      const first = right ? 0 : count + 1
      for (let i = first; i < first + count; i++) {
        const [x, z] = ring[i]!
        const [u, v] = ring[i + 1]!
        expect(Math.hypot(x - center[0], z - center[1])).toBeCloseTo(radius, 12)
        const distance = Math.hypot((x + u) / 2 - center[0], (z + v) / 2 - center[1])
        expect(Math.abs(radius - distance)).toBeLessThanOrEqual(0.0005)
      }
    }
  }
})

test('非整数斜墙的正式端点投影保持精确坐标', /** 避免极角尾差把端点误判成墙身 */ () => {
  const curve = getWallCurveGeometry({ ...wall, start: [0.1, 0.2], end: [3.3, 8.4] }, 0.26)!
  expect(projectToWallCurve(curve, [...curve.start])).toMatchObject({
    point: curve.start,
    station: 0,
    distance: 0,
  })
  expect(projectToWallCurve(curve, [...curve.end])).toMatchObject({
    point: curve.end,
    station: curve.length,
    distance: 0,
  })
})

test('取样拒绝非有限比例，坐标精度不足时不返回退化墙带', /** 极大平移使厚度偏移无法表达 */ () => {
  for (const offset of [0, 0.5]) {
    const curve = getWallCurveGeometry(wall, offset)!
    for (const t of [NaN, Infinity, -Infinity]) expect(getWallCurveFrame(curve, t)).toBeNull()
    const far = getWallCurveGeometry({ ...wall, start: [0, 1e16], end: [4, 1e16] }, offset)!
    expect(buildWallCurveRing(far)).toBeNull()
  }
})

test('大坐标舍入超过可视误差或所需分段过多时拒绝生成', /** 两种情况都不能静默返回粗略轮廓 */ () => {
  const far = getWallCurveGeometry({ ...wall, start: [1e13, 1e13], end: [1e13 + 4, 1e13] }, 0.5)!
  expect(buildWallCurveRing(far)).toBeNull()
  const huge = getWallCurveGeometry({ ...wall, end: [1e6, 0] }, 5e5)!
  expect(buildWallCurveRing(huge)).toBeNull()
})

test('拒绝零弦、非法数值、超过半圆和退化内弧', /** 精确输入不自动拉直或截断 */ () => {
  expect(getWallCurveGeometry({ ...wall, end: wall.start }, 0.1)).toBeNull()
  expect(getWallCurveGeometry({ ...wall, end: [NaN, 1] }, 0.1)).toBeNull()
  for (const thickness of [0, -1, 4, 5, Infinity, NaN]) {
    expect(getWallCurveGeometry({ ...wall, thickness }, 2)).toBeNull()
  }
  for (const offset of [2.00001, -2.00001, NaN, Infinity, -Infinity]) {
    expect(getWallCurveGeometry(wall, offset)).toBeNull()
  }
  expect(getWallCurveOffset(wall, [Infinity, 0])).toBeNull()
  expect(projectToWallCurve(getWallCurveGeometry(wall, 0.5)!, [NaN, 0])).toBeNull()
})

const main: WallNode = {
  id: 'main',
  type: 'architecture:wall',
  parentId: 'floor',
  start: [0, 0],
  end: [4, 0],
  height: 3,
  thickness: 0.2,
}
const side: WallNode = { ...main, id: 'side', start: [4, 0], end: [4, 3], thickness: 0.3 }

/** nodes 按传入顺序组成快照，始终选中 main，允许附加其他墙或挂载节点 */
function prepareCorner(...nodes: SceneSnapshot['nodes'][string][]) {
  const registry = new NodeRegistry()
  registry.register(wallDefinition)
  const snapshot: SceneSnapshot = {
    schemaVersion: 3,
    units: 'meters',
    rootNodeIds: [],
    nodes: Object.fromEntries(nodes.map(/** node 保留原引用 */ (node) => [node.id, node])),
  }
  return prepareWallCornerCurve(main.id, snapshot, registry)
}

/** 正向弧带 ring 与反向弧带 reversed 的起始侧相反，错开半圈后应逐点重合 */
function expectReversedRing(ring: readonly FloorPlanPoint[], reversed: readonly FloorPlanPoint[]) {
  expect(reversed).toHaveLength(ring.length)
  for (const [i, point] of ring.entries())
    expectPoint(reversed[(i + ring.length / 2) % ring.length]!, point)
}

test('B1 等高 L 接只改变主墙弓高，换向后弧带重合', /** 交替使用起终点作为公共端 */ () => {
  const source = { ...main, finish: { material: 'oak' } }
  const original = structuredClone([source, side])
  const forward = prepareCorner(source, side)
  const reverse = prepareCorner(
    { ...side, start: side.end, end: side.start },
    { ...source, start: main.end, end: main.start },
  )
  if (forward.status !== 'ready' || reverse.status !== 'ready') throw new Error('应识别 L 接')
  expect(forward.links).toHaveLength(1)
  expect(forward.links[0]!.neighbor).toBe(side)
  expect(forward.links[0]!.endpoint).toBe('end')
  expect(reverse.links[0]!.endpoint).toBe('start')
  expect(reverse.links[0]!.fixed).toBe(side.end)
  for (const offset of [0.5, -0.5]) {
    const a = forward.plan(offset)
    const b = reverse.plan(-offset)
    if (a.status !== 'candidate' || b.status !== 'candidate') throw new Error('应生成弯曲候选')
    expect(a.candidate).toEqual({ ...source, curveOffset: offset })
    expect(a.candidate.start).toBe(main.start)
    expect(a.candidate.end).toBe(main.end)
    expect(a.footprint.curve.arc?.radius).toBe(4.25)
    expectPoint(a.footprint.curve.midpoint, [2, -offset])
    expectReversedRing(a.footprint.outer, b.footprint.outer)
  }
  expect([source, side]).toEqual(original)
})

test('B1 旋转后的 L 接保留浅弧和半圆，越界不截断', /** 弦长 5 米，异层重合墙不参与 */ () => {
  const target: WallNode = { ...main, end: [3, 4] }
  const edit = prepareCorner(
    target,
    { ...side, start: [3, 4], end: [-1, 7] },
    { ...target, id: 'upper', parentId: 'upstairs' },
  )
  if (edit.status !== 'ready') throw new Error(edit.reason)
  for (const curveOffset of [0.001, -0.001, 2.5, -2.5])
    expect(edit.plan(curveOffset)).toMatchObject({
      status: 'candidate',
      candidate: { curveOffset },
    })
  for (const offset of [2.50001, -2.50001, NaN, Infinity])
    expect(edit.plan(offset).status).toBe('invalid')
  expect(edit.plan(0)).toEqual({ status: 'unchanged' })
})

test('C5 等高斜接、远端续接与 T 接开放，拒绝挂载和隐式断接', /** 近邻与本墙内部落点不能充当公共端 */ () => {
  expect(prepareCorner(main).status).toBe('invalid')
  expect(prepareCorner({ ...main, curveOffset: 0.5 }, side).status).toBe('ready')
  expect(prepareCorner(main, { ...side, curveOffset: 0.5 }).status).toBe('ready')
  for (const change of [
    { parentId: 'upstairs' },
    { height: 2 },
    { start: [4, 1e-9] },
    { start: [2, 0] },
  ] satisfies Partial<WallNode>[])
    expect(prepareCorner(main, { ...side, ...change }).status).toBe('invalid')
  expect(prepareCorner(main, { ...side, end: [5, 3] }).status).toBe('ready')
  /* C7 异厚共线切段保留两侧平端，允许准备改弯，实际弓高仍须核对接缝 */
  expect(prepareCorner(main, { ...side, end: [5, 0] }).status).toBe('ready')
  /* 分别在主墙另一端、公共角和邻墙远端续接第三面墙 */
  for (const [start, end] of [
    [main.start, [0, 3]],
    [main.end, [4, -3]],
    [side.end, [6, 3]],
  ] satisfies [WallNode['start'], WallNode['end']][])
    expect(prepareCorner(main, side, { ...side, id: 'third', start, end }).status).toBe('ready')
  for (const parentId of [main.id, side.id])
    expect(prepareCorner(main, side, { id: 'child', type: 'fixture', parentId }).status).toBe(
      'invalid',
    )
})

const left: WallNode = { ...main, id: 'left', start: [0, 3], end: [0, 0] }
const back: WallNode = { ...main, id: 'back', start: [4, 3], end: [0, 3] }

test('B1 矩形单边内外弯只改变目标弓高，四角和对墙固定', /** 邻墙顺序与主墙端点顺序相反 */ () => {
  const source = { ...main, curveOffset: 0, finish: { material: 'oak' } }
  const walls = [side, source, back, left]
  const original = structuredClone(walls)
  const edit = prepareCorner(...walls)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  expect(edit.opposite).toBe(back)
  expect(edit.links).toHaveLength(2)
  expect(edit.links[0]!.neighbor).toBe(left)
  expect(edit.links[0]!.fixed).toBe(left.start)
  expect(edit.links[1]!.neighbor).toBe(side)
  expect(edit.links[1]!.fixed).toBe(side.end)
  for (const offset of [0.5, -0.5, 0.001, -0.001, 2, -2]) {
    const result = edit.plan(offset)
    if (result.status !== 'candidate') throw new Error('应生成矩形单边弯曲候选')
    expect(result.candidate).toEqual({ ...source, curveOffset: offset })
    const { curve } = result.footprint
    expect(curve.start).toBe(source.start)
    expect(curve.end).toBe(source.end)
    expectPoint(curve.midpoint, [2, -offset])
    if (Math.abs(offset) === 0.5) expect(curve.arc?.radius).toBe(4.25)
  }
  for (const offset of [2.00001, -2.00001]) expect(edit.plan(offset).status).toBe('invalid')
  expect(edit.plan(0)).toEqual({ status: 'unchanged' })
  expect(walls).toEqual(original)
})

test('B1 旋转矩形换向并反转弓高后弧带重合', /** 对墙与两臂各自的存储方向独立 */ () => {
  const target: WallNode = { ...main, end: [3, 4] }
  const a: WallNode = { ...left, start: [0, 0], end: [-4, 3] }
  const b: WallNode = { ...side, start: [-1, 7], end: [3, 4] }
  const opposite: WallNode = { ...back, start: a.end, end: b.start }
  const forward = prepareCorner(target, a, b, opposite)
  const reverse = prepareCorner(opposite, b, a, { ...target, start: target.end, end: target.start })
  if (forward.status !== 'ready' || reverse.status !== 'ready') throw new Error('应识别旋转矩形')
  expect(reverse.links[0]!.neighbor).toBe(b)
  expect(reverse.links[1]!.neighbor).toBe(a)
  const first = forward.plan(0.5)
  const second = reverse.plan(-0.5)
  if (first.status !== 'candidate' || second.status !== 'candidate') throw new Error('弯曲失败')
  expectReversedRing(first.footprint.outer, second.footprint.outer)
})

test('C5 按实际接点准备斜对墙、分支和多边形，拒绝原接角不完整的墙', /** 对墙跨层时本层为开口墙链 */ () => {
  /* 两臂远端由两面墙闭合成五边形，不能当作一面矩形对墙 */
  const peak: WallNode['start'] = [2, 4]
  const roof = { ...back, end: peak }
  const slope = { ...back, id: 'slope', start: peak }
  expect(prepareCorner(main, left, side, roof, slope).status).toBe('ready')
  const high: WallNode = { ...side, end: [4, 4] }
  expect(prepareCorner(main, left, high, { ...back, start: high.end }).status).toBe('ready')
  expect(prepareCorner(main, left, side, { ...back, curveOffset: 0.5 }).status).toBe('ready')
  expect(prepareCorner(main, left, side, { ...back, parentId: 'upstairs' }).status).toBe('ready')
  for (const change of [
    { height: 2 },
    { end: [0.000000001, 3] },
  ] satisfies Partial<WallNode>[])
    expect(prepareCorner(main, left, side, { ...back, ...change }).status).toBe('invalid')
  const loop = [main, left, side, back]
  const child = { id: 'child', type: 'fixture', parentId: back.id }
  expect(prepareCorner(...loop, child).status).toBe('invalid')
  const branch: WallNode = { ...left, id: 'branch', start: [0, 3], end: [0, 6] }
  const other: WallNode = { ...side, id: 'other', start: [4, 3], end: [4, 6] }
  expect(prepareCorner(...loop, branch).status).toBe('ready')
  expect(prepareCorner(...loop, branch, other).status).toBe('ready')
})

/** target 和 neighbor 构成原直角，offset 先走 B1 固定端候选，再求单端直弧接缝 */
function joinedCorner(target: WallNode, neighbor: WallNode, offset: number) {
  const edit = prepareCorner(target, neighbor)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  const result = edit.plan(offset)
  if (result.status !== 'candidate') throw new Error('缺少 B1 弯曲候选')
  return joinWallCurveEnd(result.footprint.curve, edit.links)
}

test('B2 单端直弧接角按真实偏移圆收口，两墙共用接缝', /** 分别核对锐角、钝角和异厚 */ () => {
  for (const offset of [0.5, -0.5]) {
    for (const thickness of [0.2, 0.3]) {
      const joined = joinedCorner(main, { ...side, thickness }, offset)
      if (!joined) throw new Error('应生成单端接缝')
      const { curveRing, straightRing } = joined
      expect(getSimpleRingWinding(curveRing)).toBe(1)
      expect(getSimpleRingWinding(straightRing)).toBe(1)
      expect(straightRing[0]).toBe(curveRing[curveRing.length / 2 - 1])
      expect(straightRing[3]).toBe(curveRing[curveRing.length / 2])
      const sign = Math.sign(offset)
      for (const face of [-1, 1]) {
        const radius = 4.25 - sign * face * 0.1
        const x = 4 - (face * thickness) / 2
        const z = sign * (3.75 - Math.sqrt(radius ** 2 - (x - 2) ** 2))
        expectPoint(straightRing[face < 0 ? 0 : 3]!, [x, z])
        expectPoint(straightRing[face < 0 ? 1 : 2]!, [x, 3])
        const half = curveRing.length / 2
        const from = face < 0 ? 0 : half
        for (let i = from; i < from + half; i++) {
          const [u, v] = curveRing[i]!
          expect(Math.hypot(u - 2, v - sign * 3.75)).toBeCloseTo(radius, 12)
          if (i === from) continue
          const [a, b] = curveRing[i - 1]!
          const distance = Math.hypot((a + u) / 2 - 2, (b + v) / 2 - sign * 3.75)
          expect(radius - distance).toBeLessThanOrEqual(0.0005)
        }
      }
    }
  }
})

test('B2 旋转 L 接两墙独立换向时接缝不变', /** 斜弦和邻墙按 3、4、5 直角三角形旋转 */ () => {
  const target: WallNode = { ...main, end: [3, 4] }
  const neighbor: WallNode = { ...side, start: [3, 4], end: [-1, 7] }
  const reversed = { ...neighbor, start: neighbor.end, end: neighbor.start }
  for (const offset of [0.5, -0.5]) {
    const base = joinedCorner(target, neighbor, offset)
    if (!base) throw new Error('缺少旋转接缝')
    for (const other of [neighbor, reversed]) {
      const joined = joinedCorner(
        { ...target, start: target.end, end: target.start },
        other,
        -offset,
      )
      if (!joined) throw new Error('换向后接缝丢失')
      expectReversedRing(base.curveRing, joined.curveRing)
      if (other === reversed) expectReversedRing(base.straightRing, joined.straightRing)
      else expect(joined.straightRing).toEqual(base.straightRing)
    }
  }
})

test('B2 极浅弧保留接缝高度，邻墙换侧时镜像', /** 在远圆心无法表达半厚度时核对直角极限 */ () => {
  for (const sign of [1, -1]) {
    const joined = joinedCorner(main, { ...side, end: [4, sign * 3] }, sign * 1e-16)
    if (!joined) throw new Error('浅弧应当可以收口')
    /* 邻墙换侧后内外角交换存储索引，按世界坐标比较镜像 */
    expectPoint(joined.straightRing[sign > 0 ? 0 : 3]!, [4.15, -sign * 0.1])
    expectPoint(joined.straightRing[sign > 0 ? 3 : 0]!, [3.85, sign * 0.1])
  }
})

test('B2 相切、偏移圆无解、尖角超限或邻墙净长耗尽时拒绝', /** B1 可生成弧带不代表可接角 */ () => {
  const equal = { ...side, thickness: 0.2 }
  for (const offset of [2, -2, 1.99999, -1.5]) expect(joinedCorner(main, equal, offset)).toBeNull()
  expect(joinedCorner(main, { ...equal, end: [4, 0.05] }, -0.5)).toBeNull()
  const thin = { ...main, thickness: 0.02 }
  expect(joinedCorner(thin, { ...side, thickness: 0.02 }, -1.7)).toBeNull()
  const rectangle = prepareCorner(main, side, back, left)
  if (rectangle.status !== 'ready') throw new Error(rectangle.reason)
  const result = rectangle.plan(0.5)
  if (result.status !== 'candidate') throw new Error('缺少矩形候选')
  expect(joinWallCurveEnd(result.footprint.curve, rectangle.links)).toBeNull()
})

test('B2 大坐标下直墙两侧舍入重合时拒绝接角', /** 弧墙仍能成形，直墙的宽度已不可表达 */ () => {
  const x = 1e9
  const target: WallNode = { ...main, start: [x, 0], end: [x + 4, 0] }
  const neighbor: WallNode = { ...side, start: target.end, end: [x + 4, 3], thickness: 1e-10 }
  expect(joinedCorner(target, neighbor, 0.5)).toBeNull()
})

test('B2 接缝不能先切进内圆再穿出', /** 两次穿过内弧的位置可能落在同一采样段内 */ () => {
  const target = { ...main, thickness: 0.5 }
  for (const direction of [1, -1]) {
    const neighbor: WallNode = { ...side, end: [4, direction * 3], thickness: 1 }
    expect(joinedCorner(target, neighbor, -direction * 0.687)).not.toBeNull()
    expect(joinedCorner(target, neighbor, -direction * 0.688)).toBeNull()
  }
})

/** offset 为第二面墙弓高，thickness 为其厚度，length 指定从公共端向上的弦长 */
function adjacentCurve(offset: number, thickness = 0.2, length = 4) {
  return getWallCurveGeometry({ start: [4, 0], end: [4, length], thickness }, offset)!
}

test('B3 两侧接缝取偏移圆近交点，异厚和不同弯向均共用顶点', /** 同时验证有限弧带的采样结果 */ () => {
  for (const offset of [0.5, -0.5]) {
    for (const next of [0.3, -0.3]) {
      for (const thickness of [0.2, 0.3]) {
        const a = getWallCurveGeometry(wall, offset)!
        const b = adjacentCurve(next, thickness)
        const joined = joinWallCurvePair(a, 'end', b, 'start')!
        const swapped = joinWallCurvePair(b, 'start', a, 'end')
        expect(swapped).toEqual({ first: joined.second, second: joined.first })
        const first = buildWallCurveRing(a, { end: joined.first })!
        const second = buildWallCurveRing(b, { start: joined.second })!
        expect(getSimpleRingWinding(first)).toBe(1)
        expect(getSimpleRingWinding(second)).toBe(1)
        expect(first[first.length / 2 - 1]).toBe(second[0])
        expect(first[first.length / 2]).toBe(second.at(-1))
        for (const face of [-1, 1]) {
          const [x, z] = (face < 0 ? joined.first.right : joined.first.left).point
          expect(Math.hypot(x - 4, z)).toBeLessThan(0.6)
          for (const curve of [a, b]) {
            const { center, radius, sign } = curve.arc!
            expect(Math.hypot(x - center[0], z - center[1])).toBeCloseTo(
              radius - sign * face * curve.chord.halfThickness,
              12,
            )
          }
        }
      }
    }
  }
})

test('B3 墙向独立反转后接缝不变', /** 起起、末末与起末连接均按实际朝向配对 */ () => {
  const a = getWallCurveGeometry(wall, 0.5)!
  const b = adjacentCurve(-0.25, 0.3)
  const original = joinWallCurvePair(a, 'end', b, 'start')!
  const reversedA = getWallCurveGeometry({ ...wall, start: a.end, end: a.start }, -0.5)!
  const reversedB = getWallCurveGeometry({ start: b.end, end: b.start, thickness: 0.3 }, 0.25)!
  for (const [first, end] of [
    [a, 'end'],
    [reversedA, 'start'],
  ] as const) {
    for (const [second, start] of [
      [b, 'start'],
      [reversedB, 'end'],
    ] as const) {
      const pair = joinWallCurvePair(first, end, second, start)!
      const right = end === 'end' ? pair.first.right : pair.first.left
      const left = start === 'start' ? pair.second.left : pair.second.right
      expectPoint(right.point, original.first.right.point)
      expectPoint(left.point, original.second.left.point)
    }
  }
})

test('B3 极浅双弧仍保留两侧厚度和延伸方向', /** 独立核对直角极限 */ () => {
  const a = getWallCurveGeometry(wall, 1e-18)!
  const b = adjacentCurve(-1e-19, 0.3)
  const pair = joinWallCurvePair(a, 'end', b, 'start')!
  expectPoint(pair.first.right.point, [4.15, -0.1])
  expectPoint(pair.first.left.point, [3.85, 0.1])
  for (const join of [pair.first, pair.second]) {
    expect(join.right.inset).toBeLessThan(0)
    expect(join.left.inset).toBeGreaterThan(0)
  }
})

test('B3 相切、近切、内圈无交点及短墙耗尽时拒绝', /** 等长直角弦在端部各偏转四十五度时相切 */ () => {
  const tangent = 2 * Math.tan(Math.PI / 8)
  for (const offset of [tangent, -tangent, tangent + 1e-12, -0.6]) {
    const a = getWallCurveGeometry(wall, offset)!
    expect(joinWallCurvePair(a, 'end', adjacentCurve(offset), 'start')).toBeNull()
  }
  const a = getWallCurveGeometry(wall, 0.1)!
  expect(joinWallCurvePair(a, 'end', adjacentCurve(0.001, 0.2, 0.15), 'start')).toBeNull()
  expect(joinWallCurvePair(a, 'start', adjacentCurve(0.3), 'start')).toBeNull()
  expect(
    joinWallCurvePair(getWallCurveGeometry(wall)!, 'end', adjacentCurve(0.3), 'start'),
  ).toBeNull()
})

test('B3 局部接缝可解时整墙采样仍须拒绝回折', /** 第一面墙延伸后越过沿弦方向的极值点 */ () => {
  const a = getWallCurveGeometry(wall, -1.8)!
  const b = getWallCurveGeometry({ ...wall, end: [0, 4] }, -0.6)!
  const pair = joinWallCurvePair(a, 'start', b, 'start')!
  expect(buildWallCurveRing(a)).not.toBeNull()
  expect(buildWallCurveRing(a, { start: pair.first })).toBeNull()
})

test('B3 两侧偏移圆仍有交点时也要限制尖角长度', /** 薄墙逐渐靠拢，接缝超出十倍半厚时拒绝 */ () => {
  const thickness = 0.001
  for (const offset of [-0.6, -0.75]) {
    const a = getWallCurveGeometry({ ...wall, thickness }, offset)!
    const b = adjacentCurve(offset, thickness)
    const { center, innerRadius } = a.arc!
    const [x, z] = b.arc!.center
    expect(Math.hypot(x - center[0], z - center[1])).toBeLessThan(2 * innerRadius)
    const pair = joinWallCurvePair(a, 'end', b, 'start')
    if (offset === -0.6) expect(pair).not.toBeNull()
    else expect(pair).toBeNull()
  }
})

test('B3 偏移圆相切与双交点的分界', /** 两中心相距 5.75√2，等厚内圆半径之和须超过中心距 */ () => {
  const tangentThickness = 8.5 - 5.75 * Math.SQRT2
  for (const delta of [-0.01, -9e-9, 0, 0.01]) {
    const thickness = tangentThickness + delta
    const a = getWallCurveGeometry({ ...wall, thickness }, -0.5)!
    const pair = joinWallCurvePair(a, 'end', adjacentCurve(-0.5, thickness), 'start')
    if (delta === -0.01) {
      const distance = Math.sqrt((4.25 - thickness / 2) ** 2 / 2 - 2.875 ** 2)
      expectPoint(pair!.first.right.point, [4.875 - distance, -0.875 + distance])
    } else expect(pair).toBeNull()
  }
})
