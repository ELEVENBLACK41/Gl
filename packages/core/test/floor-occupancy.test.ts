/** 用测试节点验证楼层占用契约、双向碰撞和吸附后的实际轮廓 */
/* 最后修改时间：2026-12-28；Edit By 性感蟑螂-Sliye */

import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import {
  checkFloorPlacement,
  createSceneStore,
  getFloorPlacementObstacles,
  type NodeDefinition,
  NodeRegistry,
  validateSceneDocument,
} from '../src/index.js'
import { BaseNodeSchema } from '../src/schema/index.js'

const ring = z.array(z.tuple([z.number(), z.number()])).min(3)
const prism = BaseNodeSchema.extend({
  type: z.literal('test:prism'),
  footprint: z.object({ outer: ring, holes: z.array(ring).optional() }),
  minY: z.number().default(0),
  maxY: z.number().default(1),
})
const box = BaseNodeSchema.extend({
  type: z.literal('test:box'),
  position: z.tuple([z.number(), z.number(), z.number()]),
  size: z.tuple([z.number(), z.number(), z.number()]).default([1, 1, 1]),
  rotation: z.number().default(0),
})
const registry = new NodeRegistry()
registry.register({
  type: 'test:prism',
  schema: prism,
  /* 测试节点直接声明楼层局部占地和上下高度，无需构造外接长方体 */
  getFloorPlacementVolume({ footprint, minY, maxY }) {
    return { levelId: 'floor', footprint, minY, maxY }
  },
} satisfies NodeDefinition<z.infer<typeof prism>>)
registry.register({
  type: 'test:box',
  schema: box,
  /* position 为长方体底面中心，沿用旧构件的尺寸与朝向契约 */
  getFloorPlacementVolume({ position, size, rotation }) {
    return { levelId: 'floor', position, size, rotation }
  },
} satisfies NodeDefinition<z.infer<typeof box>>)

type Solid = z.infer<typeof prism> | z.infer<typeof box>

/* 公开校验返回的可写文档即便只浅冻结外壳，也不能复用上次查询的包围盒 */
test('可写文档原地修改位置后重新计算碰撞', () => {
  const neighbor = box.parse({ id: 'a', type: 'test:box', parentId: null, position: [10, 0, 0] })
  const result = validateSceneDocument(
    { schemaVersion: 2, units: 'meters', nodes: { a: neighbor }, rootNodeIds: ['a'] },
    registry,
  )
  if (!result.success) throw result.error
  const document = Object.freeze(result.data)
  const candidate = { ...neighbor, id: 'b', position: [0, 0, 0] }
  expect(checkFloorPlacement(candidate, document, registry).status).toBe('clear')
  document.nodes.a!.position = [0, 0, 0]
  expect(checkFloorPlacement(candidate, document, registry).status).toBe('conflict')
})

/* 同一快照只派生当前楼层的邻居，切层、移动原件和正式提交后不能沿用旧结果 */
test('摆放复用同层占用与参考点，移动排除自身，提交后读取新位置', () => {
  const local = new NodeRegistry()
  /* 记录每次从 node 读取占用的情况，用楼层字段区分上下层 */
  const volume = vi.fn((node: z.infer<typeof box> & { level: string }) => ({
    levelId: node.level,
    position: node.position,
    size: node.size,
    rotation: node.rotation,
  }))
  const schema = box.extend({ level: z.string() })
  /* 空轮廓触发长方体四角回退，同时记录参考点派生次数 */
  const floorplan = vi.fn(() => [])
  local.register({ type: 'floor', schema: BaseNodeSchema })
  local.register({
    type: 'test:box',
    placementLevel: 'parent',
    schema,
    getFloorPlacementVolume: volume,
    floorplan,
  })
  const a = schema.parse({
    id: 'a',
    type: 'test:box',
    parentId: 'A',
    level: 'A',
    position: [0, 0, 0],
  })
  const b = { ...a, id: 'b', parentId: 'B', level: 'B' }
  const store = createSceneStore(
    {
      schemaVersion: 2,
      units: 'meters',
      rootNodeIds: ['A', 'B'],
      nodes: {
        A: { id: 'A', type: 'floor', parentId: null },
        B: { id: 'B', type: 'floor', parentId: null },
        a,
        b,
      },
    },
    local,
  )
  const snapshot = store.getState()
  const candidate = { ...a, id: 'draft', position: [1.04, 0, 0.04] } satisfies typeof a
  /* 对同一快照下的 node 切换 mode，movingId 只在移动时传入 */
  function query(node: typeof a, mode: 'reference' | 'snap', movingId?: string) {
    return checkFloorPlacement(node, snapshot, local, {
      movingNodeId: movingId,
      alignmentMode: mode,
    })
  }
  const reference = query(candidate, 'reference')
  const snapped = query(candidate, 'snap')
  expect(reference).toMatchObject({ status: 'clear', volume: { position: candidate.position } })
  expect(snapped).toMatchObject({
    status: 'clear',
    volume: { position: [1, 0, expect.closeTo(0, 9)] },
  })
  expect(volume).toHaveBeenCalledTimes(3)
  expect(floorplan).toHaveBeenCalledTimes(3)
  /* 排除项不变时单独切层，再在同层排除移动原件 */
  expect(query(b, 'snap')).toMatchObject({ nodeId: 'b' })
  expect(query(b, 'snap', b.id)).toMatchObject({
    status: 'clear',
    alignment: { guides: [] },
  })
  /* 历史参数仍须排除自身并返回吸附信息，旧分组不能替换快照派生 */
  expect(checkFloorPlacement(b, snapshot, local, b.id, 'snap')).toMatchObject({
    status: 'clear',
    alignment: { guides: [] },
  })
  /* 同一楼层的缓存也必须随正式快照失效 */
  expect(checkFloorPlacement(b, snapshot, local).status).toBe('conflict')
  expect(store.updateNode('b', { position: [5, 0, 0] })).toBe(true)
  expect(
    checkFloorPlacement(b, store.getState(), local, { alignmentMode: 'reference' }).status,
  ).toBe('clear')
})

test('整组移动同时排除两件原件，按实际占用楼层收集其余构件', /** 根节点也可以向指定楼层提供占用 */ () => {
  const nodes = Object.fromEntries(
    ['a', 'b', 'c'].map(
      /** i 为底面中心横坐标，id 供整组查询排除 */ (id, i) => [
        id,
        box.parse({ id, type: 'test:box', parentId: null, position: [i, 0, 0] }),
      ],
    ),
  )
  const store = createSceneStore(
    { schemaVersion: 2, units: 'meters', rootNodeIds: Object.keys(nodes), nodes },
    registry,
  )
  const snapshot = store.getState()
  const moving = new Set(['a', 'b'])
  expect(getFloorPlacementObstacles(snapshot, registry, 'floor', moving)).toMatchObject([
    { nodeId: 'c', bounds: { x: [1.5, 2.5] } },
  ])
  expect(getFloorPlacementObstacles(snapshot, registry, 'upper', moving)).toEqual([])
  expect(checkFloorPlacement(nodes.a!, snapshot, registry)).toMatchObject({ nodeId: 'a' })
})

/* 由 id、外环 outer 和可选内孔 holes 创建测试用拉伸体 */
function solid(id: string, outer: z.infer<typeof ring>, holes?: z.infer<typeof ring>[]) {
  return prism.parse({
    id,
    type: 'test:prism',
    parentId: null,
    footprint: holes ? { outer, holes } : { outer },
  })
}

/* 让 moving 和 neighbor 依次成为移动原件与邻居，snap 指定是否按参考点对齐 */
function check(moving: Solid, neighbor: Solid, snap = false) {
  const store = createSceneStore(
    {
      schemaVersion: 2,
      units: 'meters',
      rootNodeIds: [moving.id, neighbor.id],
      nodes: { [moving.id]: moving, [neighbor.id]: neighbor },
    },
    registry,
  )
  return checkFloorPlacement(moving, store.getState(), registry, {
    movingNodeId: moving.id,
    alignmentMode: snap ? 'snap' : undefined,
  })
}

/* 验证两种移动方向都得到 expected，避免候选和邻居使用不同的几何规则 */
function expectBoth(a: Solid, b: Solid, expected: 'clear' | 'conflict') {
  expect(check(a, b).status).toBe(expected)
  expect(check(b, a).status).toBe(expected)
}

const elbow = solid('elbow', [
  [0, 0],
  [3, 0],
  [3, 1],
  [1, 1],
  [1, 3],
  [0, 3],
])
const inset = solid('inset', [
  [1, 1],
  [2, 1],
  [2, 2],
  [1, 2],
])

const frame = solid(
  'frame',
  [
    [0, 0],
    [3, 0],
    [3, 3],
    [0, 3],
  ],
  [inset.footprint.outer],
)

/* 两个有限端点相减可能溢出，投影时仍要保留小构件的实际宽度和接触容差 */
test('跨越极大坐标的轮廓双向拦截内部 Box，贴边和分离时放行', () => {
  const wide = solid('wide', [
    [-1e308, 4],
    [1e308, 4],
    [1e308, 6],
    [-1e308, 6],
  ])
  const small = box.parse({
    id: 'small',
    type: 'test:box',
    parentId: null,
    position: [0, 0, 5],
    size: [0.5, 1, 0.5],
  })
  expectBoth(wide, small, 'conflict')
  expectBoth(wide, { ...small, rotation: Math.PI / 5 }, 'conflict')
  expectBoth(wide, { ...small, position: [0, 0, 6.25] }, 'clear')
  expectBoth(wide, { ...small, position: [0, 0, 6.25 - 0.5e-6] }, 'clear')
  expectBoth(wide, { ...small, position: [0, 0, 6.25 - 2e-6] }, 'conflict')
  expectBoth(wide, { ...small, position: [0, 0, 7] }, 'clear')
})

/* 两块正方形只在 (1, 1) 相接，整环包围盒的空白象限不属于任何凸片 */
test('角点相接的子环各自检查轴向区间', () => {
  const touching = solid('touching', [
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 1],
    [2, 2],
    [1, 2],
    [1, 1],
    [0, 1],
  ])
  const small = box.parse({
    id: 'small',
    type: 'test:box',
    parentId: null,
    position: [1.5, 0, 0.5],
    size: [0.5, 1, 0.5],
  })
  expectBoth(touching, small, 'clear')
  expectBoth(touching, { ...small, position: [0.5, 0, 0.5] }, 'conflict')
})

/* 凹角内相邻的两个面仅贴边，横穿墙身和完全重合都应拦截 */
test('多边形双向判定凹角、穿越、重合与高度分离', () => {
  expectBoth(elbow, inset, 'clear')
  const strip = solid('strip', [
    [-1, 1.5],
    [4, 1.5],
    [4, 1.8],
    [-1, 1.8],
  ])
  expectBoth(elbow, strip, 'conflict')
  expectBoth(elbow, { ...elbow, id: 'copy' }, 'conflict')
  expectBoth(elbow, { ...strip, minY: 1, maxY: 2 }, 'clear')
})

test('凹环剖分后的共顶点不得因投影舍入产生穿透', /** 真实台阶轮廓，两片只沿斜边接触 */ () => {
  const a = solid('a', [
    [-0.1, -0.04], [4.2, -0.04], [4.149634737779424, 0.07], [4.04862834452064, 0.04], [0.1, 0.04],
  ])
  const b = solid('b', [
    [4.2, -0.1], [8.1, -0.1], [7.9, 0.1], [4.250641131038208, 0.1], [4.149634737779424, 0.07], [4.2, -0.04],
  ])
  expectBoth(a, b, 'clear')
  expectBoth(a, solid('overlap', b.footprint.outer.map(
    /** 将右侧占地左移 1 mm，真实穿透仍须拒绝 */ ([x, z]) => [x - 0.001, z],
  )), 'conflict')
})

/* 边长略大于容差的方块完全位于 L 形内部，跨越剖分对角线时不能被当成两次贴边 */
test('凹形内部的剖分线不产生接触间隙', () => {
  const tiny = box.parse({
    id: 'tiny',
    type: 'test:box',
    parentId: null,
    position: [0.5, 0, 0.5],
    size: [1.2e-6, 1, 1.2e-6],
  })
  expectBoth(elbow, tiny, 'conflict')
  expectBoth(elbow, { ...tiny, rotation: Math.PI / 4 }, 'conflict')
  expectBoth(elbow, { ...tiny, position: [1, 0, 2] }, 'clear')
  /* 旋转后轴对齐范围变宽，实际宽度仍不足容差的薄片应放行 */
  expectBoth(elbow, { ...tiny, size: [0.5e-6, 1, 0.5], rotation: Math.PI / 4 }, 'clear')
})

/* 轮廓绕向不影响孔内留空，移动任意一方都按真实占地判定 */
test('长方体和多边形都能进入内孔，穿过孔边时拦截', () => {
  const cube = box.parse({ id: 'cube', type: 'test:box', parentId: null, position: [1.5, 0, 1.5] })
  expectBoth(frame, inset, 'clear')
  expectBoth(frame, cube, 'clear')
  expectBoth(frame, { ...cube, position: [1.4, 0, 1.5] }, 'conflict')
  expectBoth(frame, elbow, 'conflict')
})

/* 对齐后整体移动外环和孔洞，原始草稿坐标保持不变 */
test('按最终吸附轮廓判定碰撞并返回预览占用体', () => {
  const target = solid('target', [
    [2.95, 0],
    [4, 0],
    [4, 1],
    [2.95, 1],
  ])
  expect(check(frame, target).status).toBe('conflict')
  const result = check(frame, target, true)
  expect(result.status).toBe('clear')
  if (result.status !== 'clear' || !('footprint' in result.volume)) throw new Error('缺少吸附轮廓')
  expect(result.volume.footprint.outer[1]![0]).toBeCloseTo(2.95)
  expect(result.volume.footprint.holes![0]![0]![0]).toBeCloseTo(0.95)
  expect(frame.footprint.outer[1]).toEqual([3, 0])
})
