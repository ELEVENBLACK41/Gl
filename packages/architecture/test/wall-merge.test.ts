/** 验证直墙及同圆子弧合并保留原方向、远端收口和节点身份，阻止误删带属性或引用的墙段 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { NodeRegistry, type SceneSnapshot } from '@gl/core'
import { expect, test } from 'vitest'
import {
  createWallNode,
  createWallPolygonChanges,
  planWallMerge,
  prepareWallSplit,
  type WallNode,
  wallDefinition,
} from '../src/index.js'

const registry = new NodeRegistry()
registry.register(wallDefinition)
const a = {
  id: 'wall_a',
  type: 'architecture:wall',
  parentId: 'level',
  start: [0, 0],
  end: [2, 0],
  thickness: 0.2,
  height: 3,
  finish: { material: 'oak' },
} satisfies WallNode & { finish: { material: string } }
const b = { ...a, id: 'wall_b', start: a.end, end: [5, 0] } satisfies typeof a

/** nodes 按传入顺序建立只读快照，允许加入异层墙、挂载与引用 */
function scene(...nodes: SceneSnapshot['nodes'][string][]): SceneSnapshot {
  return {
    schemaVersion: 3,
    units: 'meters',
    rootNodeIds: [],
    nodes: Object.fromEntries(nodes.map(/** node 使用正式 ID */ (node) => [node.id, node])),
  }
}

test('四种端序和两种选择顺序始终保留首选墙方向', /** 反转任一段，不依赖节点遍历次序 */ () => {
  for (const left of [a, { ...a, start: a.end, end: a.start }]) {
    for (const right of [b, { ...b, start: b.end, end: b.start }]) {
      for (const [keep, remove] of [
        [left, right],
        [right, left],
      ] as const) {
        const snapshot = scene(right, left)
        const before = structuredClone(snapshot)
        const forward = keep.end[0] > keep.start[0]
        expect(planWallMerge(keep.id, remove.id, snapshot, registry)).toEqual({
          status: 'clear',
          relation: {
            connectedWallIds: [],
            connected: false,
            independent: true,
            hasAttachments: false,
            startConnected: false,
            endConnected: false,
          },
          replacements: [
            { ...keep, start: forward ? a.start : b.end, end: forward ? b.end : a.start },
          ],
          deletionIds: [remove.id],
          ranges: [keep, remove].map(/** wall 按原端序记录在保留墙上的有向区间 */ (wall) => ({
            sourceId: wall.id, wallId: keep.id,
            from: forward ? wall.start[0] : 5 - wall.start[0],
            to: forward ? wall.end[0] : 5 - wall.end[0],
          })),
        })
        expect(snapshot).toEqual(before)
      }
    }
  }
})

test.each([0, 1, -1])('C6 弓高 %s 的墙在远坐标切割并逆序合并，有向区间与 ID 一一对应', /** offset 同时覆盖直墙和两侧弯曲 */ (offset) => {
  const wall = createWallNode({ parentId: a.parentId, height: 3, start: [10000, 10000], end: [10003.2, 10002.4], curveOffset: offset })
  const edit = prepareWallSplit(wall.id, scene(wall), registry)!
  const draft = edit.plan([1, 2.5])
  if (!draft.split) throw new Error(draft.reason)
  const changes = createWallPolygonChanges(wall.parentId, 3, draft.split)
  const parts = [...changes.replacements, ...changes.additions]
  const stations = [0, 1, 2.5, edit.length]
  for (const [i, part] of parts.entries()) {
    const range = changes.ranges[i]!
    expect(range).toMatchObject({ sourceId: wall.id, wallId: part.id })
    expect(range.from).toBeCloseTo(stations[i]!, 9)
    expect(range.to).toBeCloseTo(stations[i + 1]!, 9)
  }
  const middle = parts[1]!
  const keep = { ...middle, start: middle.end, end: middle.start, curveOffset: -(middle.curveOffset ?? 0) }
  const tail = parts[2]!
  const first = parts[0]!
  const result = planWallMerge(keep.id, [tail.id, first.id], scene(keep, tail, first), registry)
  if (result.status !== 'clear') throw new Error(result.reason)
  expect(result.replacements[0]).toMatchObject({ start: wall.end, end: wall.start, id: keep.id })
  expect(result.replacements[0]!.curveOffset).toBeCloseTo(-offset, 9)
  for (const range of result.ranges) {
    const i = parts.findIndex(/** part 为切割时的区间 */ (part) => part.id === range.sourceId)
    expect(range.wallId).toBe(keep.id)
    expect(range.from).toBeCloseTo(edit.length - stations[i === 1 ? 2 : i]!, 9)
    expect(range.to).toBeCloseTo(edit.length - stations[i === 1 ? 1 : i + 1]!, 9)
  }
})

test('乱序多选从中段向两端合并，保留方向、外端状态和首选身份', /** 四段方向交替，右端另接一面墙 */ () => {
  const c = { ...a, id: 'wall_c', start: [7, 0], end: b.end }
  const d = { ...a, id: 'wall_d', start: c.start, end: [9, 0] }
  const side = { ...a, id: 'side', start: d.end, end: [9, 3] }
  const snapshot = scene(a, b, c, d, side)
  const result = planWallMerge(c.id, [a.id, d.id, b.id], snapshot, registry)
  expect(result).toMatchObject({
    status: 'clear',
    replacements: [{ id: c.id, start: d.end, end: a.start }],
    deletionIds: [a.id, d.id, b.id],
    relation: { startConnected: true, endConnected: false, connectedWallIds: [side.id] },
  })
  for (const ids of [[d.id, a.id], [b.id, b.id], [c.id], []])
    expect(planWallMerge(c.id, ids, snapshot, registry).status).toBe('invalid')
})

test('多选中任意一段受保护时整组拒绝', /** 覆盖远端独立属性、引用、内部分支和挂载 */ () => {
  const c = { ...a, id: 'wall_c', start: b.end, end: [7, 0] }
  const link = { id: 'link', type: 'test', parentId: 'level' }
  for (const snapshot of [
    scene(a, b, { ...c, label: '不可丢失' }),
    scene(a, b, c, { ...link, refs: [c.id] }),
    scene(a, b, c, { ...link, parentId: b.id }),
    scene(a, b, c, { ...a, id: 'branch', start: b.end, end: [5, 3] }),
  ]) {
    expect(planWallMerge(a.id, [c.id, b.id], snapshot, registry)).toEqual({
      status: 'invalid',
      reason: expect.any(String),
    })
  }
})

test('斜墙手动切割后可逐段复原，首段保留扩展字段', /** 从真实切割候选依次合并两个切点 */ () => {
  const original = { ...a, end: [5, 3] as [number, number], label: '原墙' }
  const split = prepareWallSplit(a.id, scene(original), registry)!.plan([1.1, 2.7])
  if (!split.split) throw new Error(split.reason)
  let index = 0
  const changes = createWallPolygonChanges(
    a.parentId,
    a.height,
    split.split,
    /** input 与菜单切割一样继承饰面并取得独立身份 */ (input) => ({
      ...a,
      id: `part_${++index}`,
      start: [...input.start],
      end: [...input.end],
    }),
  )
  let kept = changes.replacements[0]!
  for (const [i, part] of changes.additions.entries()) {
    const result = planWallMerge(
      a.id,
      part.id,
      scene(kept, ...changes.additions.slice(i)),
      registry,
    )
    if (result.status !== 'clear') throw new Error(result.reason)
    expect(result.deletionIds).toEqual([part.id])
    kept = result.replacements[0]!
  }
  expect(kept).toEqual(original)
})

test('无效选择、断开、折角、重叠及属性不兼容均无变更', /** 逐项改变第二段 */ () => {
  for (const patch of [
    { id: 'missing' },
    { type: 'block' },
    { parentId: 'other' },
    { curveOffset: 0.1 },
    { height: 4 },
    { thickness: 0.3 },
    { finish: { material: 'stone' } },
    { label: '独立标识' },
    { start: [2.000000001, 0] },
    { end: [5, 1] },
    { end: [1, 0] },
    { start: [1, 0] },
    { cutBridge: { sourceId: a.id, count: 1 } },
  ]) {
    expect(planWallMerge(a.id, b.id, scene(a, { ...b, ...patch }), registry)).toEqual({
      status: 'invalid',
      reason: expect.any(String),
    })
  }
  expect(planWallMerge(a.id, a.id, scene(a), registry).status).toBe('invalid')
  expect(
    planWallMerge(
      a.id,
      b.id,
      scene({ ...a, cutBridge: { sourceId: 'old', count: 2 } }, b),
      registry,
    ).status,
  ).toBe('invalid')
})

test('拒绝公共点的 T、X 及异高穿墙，允许另一层分支和远端邻墙', /** 分支既可能显式拆段也可能从墙身穿过 */ () => {
  const branch = { ...a, id: 'branch', start: a.end, end: [2, 3] }
  for (const extra of [
    [branch],
    [branch, { ...branch, id: 'opposite', end: [2, -3] }],
    [{ ...branch, start: [2, -3] }],
    [{ ...branch, start: [2, -3], height: 4 }],
  ])
    expect(planWallMerge(a.id, b.id, scene(a, b, ...extra), registry).status).toBe('invalid')
  const side = { ...branch, start: a.start, end: [0, 3] }
  const snapshot = scene(a, b, side, { ...branch, id: 'upper', parentId: 'upperLevel' })
  expect(planWallMerge(a.id, b.id, snapshot, registry).status).toBe('clear')
  const short = { ...a, start: [1.9, 0] }
  expect(
    planWallMerge(
      a.id,
      b.id,
      scene(short, b, { ...side, start: short.start, end: [1.9, 3] }),
      registry,
    ),
  ).toMatchObject({ status: 'invalid', reason: expect.stringContaining('接角') })
})

test('远端邻墙的临时切点参与合并前后收口比较', /** 短支墙未形成正式接角，但在邻墙上留有切点 */ () => {
  const side = { ...a, id: 'side', end: [0, 3] }
  const branch = { ...a, id: 'branch', start: [-1, 0.04], end: [0, 0.04] }
  expect(planWallMerge(a.id, b.id, scene(a, b, side, branch), registry).status).toBe('clear')
})

test('保护两侧挂载和被删除段的跨层引用', /** 仅引用保留 ID 时仍可合并 */ () => {
  const node = { id: 'item', type: 'test', parentId: 'otherLevel' }
  for (const parentId of [a.id, b.id]) {
    expect(planWallMerge(a.id, b.id, scene(a, b, { ...node, parentId }), registry).status).toBe(
      'invalid',
    )
  }
  const snapshot = scene(a, b, { ...node, refs: [{ walls: [b.id] }] })
  expect(planWallMerge(a.id, b.id, snapshot, registry)).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('引用'),
  })
  expect(planWallMerge(b.id, a.id, snapshot, registry).status).toBe('clear')
})

test('按墙 ID 索引的扩展数据也保护被引用墙段', /** 引用可能只作为对象键出现 */ () => {
  const snapshot = scene(a, b, {
    id: 'room',
    type: 'test',
    parentId: 'level',
    finishes: { [b.id]: { material: 'oak' } },
  })
  expect(planWallMerge(a.id, b.id, snapshot, registry)).toMatchObject({
    status: 'invalid',
    reason: expect.stringContaining('引用'),
  })
})
