/** 复验共享长墙按区间受光、单室熄灯、支墙凹口和室内构件归属 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, SceneSnapshot } from '@gl/core'
import { createBlockNode } from '@gl/nodes'
import { ExtrudeGeometry, Shape, Vector2 } from 'three'
import { expect, test } from 'vitest'
import { createLightReceivers } from '../src/room/light-receivers.js'
import { getRoomInteriors } from '../src/room/room-interior.js'
import type { getRoomMeasurements } from '../src/room/validate-room-document.js'
import { createWallNode } from '../src/wall/create.js'
import { buildWallCurveMesh } from '../src/wall/curve-mesh.js'
import { getWallGeometry } from '../src/wall/geometry.js'
import { buildJoinedWallPlans } from '../src/wall/joins.js'
import { groupWallFaces } from '../src/wall/render.js'
import type { WallCurveFootprint } from '../src/wall/wall-curve.js'

/** start 和 end 使用楼层局部坐标，反向画墙也要映射到同一物理侧 */
function wall(start: FloorPlanPoint, end: FloorPlanPoint) {
  return createWallNode({ start, end, parentId: 'level', height: 4 })
}

/** 内外墙均保持整段，十字交点仅由墙网临时分段 */
const outer = [
  wall([0, 0], [8, 0]),
  wall([8, 0], [8, 8]),
  wall([8, 8], [0, 8]),
  wall([0, 8], [0, 0]),
]

/** walls 产生本层量测，blocks 为待分配物件，off 只排除指定房间的自动光，保留原墙网 */
function receivers(
  walls: typeof outer,
  blocks: ReturnType<typeof createBlockNode>[],
  off?: string,
) {
  const snapshot: SceneSnapshot = { schemaVersion: 3, units: 'meters', rootNodeIds: [], nodes: {} }
  const nodes: Record<string, SceneSnapshot['nodes'][string]> = {}
  const measurements: ReturnType<typeof getRoomMeasurements> = new Map()
  for (const room of getRoomInteriors(walls)) {
    if (room.status !== 'ready') throw new Error(room.reason)
    const id = room.anchor.map(/** value 取整消除几何舍入 */ (value) => Math.round(value)).join(',')
    nodes[id] = { id, type: 'architecture:room', parentId: 'level', ceiling: { height: 4 } }
    if (id !== off) measurements.set(id, room)
  }
  const result = createLightReceivers()
  result.addLevel(blocks, measurements, { ...snapshot, nodes })
  return result
}

/** reverse 将弧端和弓高同时反向，只有向室内的侧面有权重，重新分配时可单独熄灯 */
test.each([false, true])('M5-4b 弧墙受光沿真实侧面，反向 %s', (reverse) => {
  const arc = reverse
    ? { ...wall([8, 0], [0, 0]), curveOffset: -1 }
    : { ...outer[0]!, curveOffset: 1 }
  const walls = [arc, ...outer.slice(1)]
  const plan = buildJoinedWallPlans(walls).get(arc.id)! as WallCurveFootprint
  const mesh = buildWallCurveMesh(plan, 4, { cap: 0, a: 1, b: 2 })
  const lights = receivers(walls, []).walls.get(arc.id)!
  const light = (reverse ? lights.b : lights.a)[0]!
  groupWallFaces(mesh, plan.curve.chord, plan, lights)
  const offsets = mesh.getAttribute('roomLightOffset')
  const positions = mesh.getAttribute('position')
  for (const group of mesh.groups) {
    const inside = group.materialIndex === (reverse ? 2 : 1)
    for (let i = group.start; i < group.start + group.count; i++) {
      const v = mesh.index!.getX(i)
      expect(offsets.getW(v)).toBe(inside ? 1 : 0)
      if (!inside) continue
      expect(positions.getX(v) + 4 - 3.6 * offsets.getX(v)).toBeCloseTo(light.anchor[0], 5)
      expect(positions.getZ(v) - 3.6 * offsets.getY(v)).toBeCloseTo(light.anchor[1], 5)
    }
  }
  groupWallFaces(mesh, plan.curve.chord, plan)
  expect(offsets.array.every(/** 熄灯后不保留上一房间偏移 */ (v) => v === 0)).toBe(true)
  mesh.dispose()
})

/** 按三角形位置反推真实灯位，四个区间必须能分别熄灭，端面不受室内光影响 */
test.each([true, false])('四房共墙反向 %s，熄灭一室保留另外三间', (reverse) => {
  const shared = reverse ? wall([4, 8], [4, 0]) : wall([4, 0], [4, 8])
  const walls = [...outer, shared, wall([0, 4], [8, 4])]
  const plan = buildJoinedWallPlans(walls).get(shared.id)!
  const frame = getWallGeometry(shared)!
  const shape = new Shape(
    plan.outer.map(
      /** x 和 z 转到以共墙中心为原点的拉伸平面 */
      ([x, z]) => new Vector2(x - 4, 4 - z),
    ),
  )
  const geometry = new ExtrudeGeometry(shape, { depth: 4, bevelEnabled: false })
  const position = geometry.getAttribute('position')
  const blocks = [2, 6].flatMap(
    /** x 为两列房间中心 */ (x) =>
      [2, 6].map(
        /** z 为两排房间中心 */ (z) =>
          createBlockNode({ parentId: 'level', position: [x, 0, z], rotation: 0.4 }),
      ),
  )
  for (const off of [undefined, '2,2', '6,6', undefined]) {
    const lights = receivers(walls, blocks, off)
    expect(lights.lightAnchors.size).toBe(off ? 3 : 4)
    if (off) expect(lights.lightAnchors.has(off)).toBe(false)
    groupWallFaces(geometry, frame, plan, lights.walls.get(shared.id))
    const offset = geometry.getAttribute('roomLightOffset')
    const seen = new Set<string>()
    for (const group of geometry.groups) {
      for (let i = group.start; i < group.start + group.count; i++) {
        const x = position.getX(i)
        const z = -position.getY(i)
        const id = [x < 0 ? 2 : 6, z < 0 ? 2 : 6].join(',')
        if (!group.materialIndex || id === off) {
          expect(offset.getW(i)).toBe(0)
          continue
        }
        expect(offset.getW(i)).toBe(1)
        expect(x - offset.getX(i) * 3.6).toBeCloseTo(x < 0 ? -2 : 2)
        expect(z - offset.getY(i) * 3.6).toBeCloseTo(z < 0 ? -2 : 2)
        seen.add(id)
      }
    }
    expect(seen.size).toBe(off ? 3 : 4)
    for (const block of blocks) {
      const id = [block.position[0], block.position[2]].join(',')
      expect(lights.blocks.get(block.id)?.id).toBe(id === off ? undefined : id)
    }
  }
  geometry.dispose()
})

/** 嵌套内圈正向存储。外室灯只能照到内圈背面，不能照到孔内或跨孔的物件 */
test('M5-4c 内外间各认领孔壁一侧，熄灭内间时外灯不串入', () => {
  const inner = [
    wall([2, 2], [6, 2]), wall([6, 2], [6, 6]),
    wall([6, 6], [2, 6]), wall([2, 6], [2, 2]),
  ]
  const inside = createBlockNode({ parentId: 'level', position: [4, 0, 4] })
  const outside = createBlockNode({ parentId: 'level', position: [1, 0, 4] })
  const across = createBlockNode({ parentId: 'level', position: [4, 0, 4], size: [7, 1, 1] })
  for (const off of [undefined, '4,4']) {
    const result = receivers([...outer, ...inner], [inside, outside, across], off)
    const faces = result.walls.get(inner[0]!.id)!
    expect(faces.a[0]?.id).toBe(off ? undefined : '4,4')
    expect(faces.b[0]).toBeDefined()
    expect(result.blocks.get(outside.id)).toBe(faces.b[0])
    expect(result.blocks.get(inside.id)).toBe(faces.a[0])
    expect(result.blocks.has(across.id)).toBe(false)
  }
})

/** 支墙形成凹口，长条的四个角都在室内也不能跨过墙身，贴墙则允许 */
test('支墙两面属于同一室，越墙、越顶、室外物件不受光', () => {
  const spur = wall([4, 0], [4, 3])
  const blocks = [
    createBlockNode({ parentId: 'level', position: [3.4, 0, 2] }),
    createBlockNode({ parentId: 'level', position: [4, 0, 2], size: [3, 1, 1] }),
    createBlockNode({ parentId: 'level', position: [2, 3.1, 2] }),
    createBlockNode({ parentId: 'level', position: [9, 0, 2] }),
  ]
  const result = receivers([...outer, spur], blocks)
  const faces = result.walls.get(spur.id)!
  expect(faces.a[0]).toBeDefined()
  expect(faces.b[0]).toBe(faces.a[0])
  expect([...result.blocks.keys()]).toEqual([blocks[0]!.id])
})

/** 斜墙包围盒的外角不能接收房间灯，第二层相同位置的物件不能借用下层灯位 */
test('旋转净区按真实边界判定，叠层只消费本层房间', () => {
  const diamond = [
    wall([0, 4], [4, 0]),
    wall([4, 0], [8, 4]),
    wall([8, 4], [4, 8]),
    wall([4, 8], [0, 4]),
  ]
  const blocks = [
    createBlockNode({ parentId: 'level', position: [1, 0, 1] }),
    createBlockNode({ parentId: 'level', position: [4, 0, 4], rotation: Math.PI / 4 }),
  ]
  const result = receivers(diamond, blocks)
  const upper = createBlockNode({ parentId: 'upper', position: [4, 0, 4] })
  result.addLevel([upper], new Map(), {
    schemaVersion: 3,
    units: 'meters',
    nodes: {},
    rootNodeIds: [],
  })
  expect([...result.blocks.keys()]).toEqual([blocks[1]!.id])
})
