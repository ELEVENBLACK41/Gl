/** 验证独立弧墙与 Block 的双向占用、端盖和采样点之间的真实接触 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  checkFloorPlacement,
  createSceneStore,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getFloorContext,
  NodeRegistry,
  overlapsFloorVolumes,
} from '@gl/core'
import {
  BlockNodeSchema,
  blockDefinition,
  buildingDefinition,
  createBlockNode,
  createDefaultScene,
  levelDefinition,
  siteDefinition,
} from '@gl/nodes'
import { expect, test } from 'vitest'
import { createWallNode, wallDefinition } from '../src/index.js'
import { buildWallCurveFootprint, getWallCurveFrame } from '../src/wall/wall-curve.js'

/** offset 为有向弓高，angle 用于把弧极值转到两个可视采样点之间 */
function sample(offset = 0.5, angle = 0) {
  const x = 2 * Math.cos(angle)
  const z = 2 * Math.sin(angle)
  const wall = createWallNode({ parentId: 'level', start: [-x, -z], end: [x, z], height: 3 })
  const plan = buildWallCurveFootprint(wall, offset)!
  const bounds = getAxisAlignedBounds(wallDefinition.getFloorPlacementVolume(wall, plan)!)
  const count = plan.outer.length / 2 - 1
  /** center 为底面中心，rotation 是绕 Y 的角度，expected 为双向预期，y 指定底标高 */
  function check(center: FloorPlanPoint, rotation: number, expected: boolean, y = 0) {
    const block = createBlockNode({
      parentId: wall.parentId,
      position: [center[0], y, center[1]],
      size: [0.002, 0.2, 0.02],
      rotation,
    })
    const other = getAxisAlignedBounds(blockDefinition.getFloorPlacementVolume(block))
    expect(overlapsFloorVolumes(bounds, other)).toBe(expected)
    expect(overlapsFloorVolumes(other, bounds)).toBe(expected)
  }
  return { wall, plan, count, bounds, check }
}

test('外弧极值落在两采样点之间时，粗筛仍能发现微小穿入', /** 弧顶平行于 Block 侧面 */ () => {
  const { plan, count } = sample()
  const rotated = sample(0.5, -plan.curve.arc!.angle / (2 * count))
  const { point } = getWallCurveFrame(rotated.plan.curve, 0.5 + 0.5 / count)!
  rotated.check([point[0], point[1] - 0.11 + 0.0001], 0, true)
  rotated.check([point[0], point[1] - 0.11], 0, false)
  rotated.check([point[0], point[1] - 0.11 + 0.5e-6], 0, false)
  rotated.check([point[0], point[1] - 0.11 + 2e-6], 0, true)
})

test('跨越采样接缝的窄 Block 不重复扣除接触容差', /** 构件宽度超过一微米，两半分别不足一微米 */ () => {
  const { bounds } = sample()
  const narrow = getAxisAlignedBounds({
    position: [0, 0, -0.5],
    size: [1.5e-6, 0.2, 0.02],
    rotation: 0,
  })
  expect(overlapsFloorVolumes(bounds, narrow)).toBe(true)
  expect(overlapsFloorVolumes(narrow, bounds)).toBe(true)
})

test('半圆端角与斜放 Block 的真实面法向同样执行一微米容差', /** 只让方块一条斜边靠近墙端角 */ () => {
  const { bounds } = sample(2)
  for (const depth of [0.85e-6, 1.5e-6]) {
    const u = (0.01 - depth) / Math.SQRT2
    const other = getAxisAlignedBounds({
      position: [2.1 + u, 0, u],
      size: [0.02, 0.2, 0.02],
      rotation: -Math.PI / 4,
    })
    expect(overlapsFloorVolumes(other, bounds)).toBe(depth > 1e-6)
    expect(overlapsFloorVolumes(bounds, other)).toBe(depth > 1e-6)
  }
})

test('完整落在墙高内的倾斜凸体不因跨过采样接缝漏报', /** 横向宽度只有一微米半 */ () => {
  const { bounds } = sample()
  const block = createBlockNode({
    parentId: 'level',
    position: [0, 0, -0.5],
    size: [1.5e-6, 0.2, 0.02],
  })
  for (const vertex of block.topology.vertices) {
    if (vertex.position[1] > 0) vertex.position[2] += 0.005
  }
  const tilted = getAxisAlignedBounds(
    blockDefinition.getFloorPlacementVolume(BlockNodeSchema.parse(block)),
  )
  expect(tilted).toHaveProperty('convex')
  expect(overlapsFloorVolumes(tilted, bounds)).toBe(true)
  expect(overlapsFloorVolumes(bounds, tilted)).toBe(true)
})

test('跨弧顶的窄弧带不能因调换两侧顺序改变判定', /** 右侧小弧几乎为直线 */ () => {
  const { bounds } = sample()
  const wall = createWallNode({
    parentId: 'level',
    start: [0, -0.7],
    end: [0, -0.3],
    thickness: 1.5e-6,
    height: 3,
  })
  const other = getAxisAlignedBounds(
    wallDefinition.getFloorPlacementVolume(wall, buildWallCurveFootprint(wall, 1e-9)!)!,
  )
  expect(overlapsFloorVolumes(bounds, other)).toBe(true)
  expect(overlapsFloorVolumes(other, bounds)).toBe(true)
})

test('同心半圆相贴允许，实质穿入双向拦截', /** 每条弧的采样数量可以不同 */ () => {
  const { bounds } = sample(2)
  for (const radius of [2.2, 2.199]) {
    const wall = createWallNode({
      parentId: 'level',
      start: [-radius, 0],
      end: [radius, 0],
      height: 3,
    })
    const other = getAxisAlignedBounds(
      wallDefinition.getFloorPlacementVolume(wall, buildWallCurveFootprint(wall, radius)!)!,
    )
    expect(overlapsFloorVolumes(bounds, other)).toBe(radius < 2.2)
    expect(overlapsFloorVolumes(other, bounds)).toBe(radius < 2.2)
  }
})

test('弧身与空弦分开判定，端盖和上下贴合只算接触', /** 半圆的两端切向平行于 Z */ () => {
  for (const offset of [2, -2]) {
    const { check } = sample(offset)
    const sign = Math.sign(offset)
    check([0, 0], 0, false)
    check([0, -offset], 0, true)
    check([0, -offset], 0, false, 3)
    check([0, -offset], 0, false, -0.2)
    check([0, -offset], 0, true, 2.999)
    for (const x of [-2, 2]) {
      check([x, sign * 0.01], 0, false)
      check([x, sign * 0.009], 0, true)
    }
  }
})

test('双向摆放按同一显式弧带排除原件，旧文档仍按直墙读取', /** 在隔离注册表提供弓高，不向正式节点增添字段 */ () => {
  const registry = new NodeRegistry()
  for (const definition of [siteDefinition, buildingDefinition, levelDefinition, blockDefinition])
    registry.register(definition)
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const parentId = Object.values(scene.data.nodes).find(
    /** 取默认工作层 */ (n) => n.type === levelDefinition.type,
  )!.id
  const wall = createWallNode({ parentId, start: [-2, 0], end: [2, 0], height: 3 })
  const plan = buildWallCurveFootprint(wall, 0.5)!
  registry.register({
    ...wallDefinition,
    /** 本样例只有一面正式墙，显示和邻居查询共用这一份轮廓 */
    buildFloorPlans: () => new Map([[wall.id, plan]]),
    /** node 为当前墙，候选没有正式轮廓时显式提供独立弧带 */
    getFloorPlacementVolume(node: typeof wall, footprint = plan) {
      return wallDefinition.getFloorPlacementVolume(node, footprint)
    },
  })
  const store = createSceneStore(scene.data, registry)
  const block = createBlockNode({ parentId, position: [0, 0, 0], size: [0.15, 0.2, 0.15] })
  expect(store.addNodes([wall, block]).success).toBe(true)
  const snapshot = store.getState()
  expect(getFloorContext(snapshot, registry).footprints.get(wall.id)).toBe(plan)
  expect(checkFloorPlacement(block, snapshot, registry, { movingNodeId: block.id }).status).toBe(
    'clear',
  )
  expect(checkFloorPlacement(wall, snapshot, registry, { movingNodeId: wall.id }).status).toBe(
    'clear',
  )
  expect(store.updateNode(block.id, { position: [0, 0, -0.5] })).toBe(true)
  const moved = store.getState()
  for (const [candidate, obstacle] of [
    [wall, block],
    [block, wall],
  ] as const) {
    expect(
      checkFloorPlacement(moved.nodes[candidate.id]!, moved, registry, {
        movingNodeId: candidate.id,
      }),
    ).toMatchObject({
      status: 'conflict',
      nodeId: obstacle.id,
    })
  }
  const legacy = { ...wall, curveOffset: 0.5 }
  expect(wallDefinition.getFloorPlacementVolume(legacy, undefined)).toMatchObject({
    size: [4, 3, 0.2],
  })
})

test('内弧与显示折线之间的空隙能放下小构件', /** 正弯与反弯都按真实圆弧复核 */ () => {
  for (const offset of [0.5, -0.5]) {
    const { plan, count, check } = sample(offset)
    const { point, normal, tangent } = getWallCurveFrame(plan.curve, 0.5 / count)!
    const rotation = -Math.atan2(tangent[1], tangent[0])
    const d = Math.sign(offset) * 0.1101
    check([point[0] + normal[0] * d, point[1] + normal[1] * d], rotation, false)
  }
})
