/** 规划直墙闭合出的矩形房间，提供分室共用的逻辑边和同层编号 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { isRectangle } from '../wall/draft.js'
import { getWallGeometry } from '../wall/geometry.js'
import type { WallFootprint } from '../wall/joins.js'
import { type WallNode, WallNodeSchema } from '../wall/schema.js'
import type { RoomBoundary } from './room-boundary.js'
import { getRoomInteriors } from './room-interior.js'
import { type RoomNode, RoomNodeSchema } from './schema.js'

/** a、b 为相邻原墙的单位法向。简单环不会共线折返，沿用逻辑边校验的方向容差 */
function parallel(a: FloorPlanPoint, b: FloorPlanPoint) {
  return Math.abs(a[0] * b[1] - a[1] * b[0]) <= 1e-10
}

/** boundary 为直墙环，walls 按正式 ID 索引。由最小转角起步，避免环首把同一直边截成两条 */
export function rectangleSides(
  boundary: RoomBoundary,
  walls: ReadonlyMap<string, WallNode>,
): { start: FloorPlanPoint; spans: RoomNode['edges'][number]['spans'] }[] | undefined {
  const parts = boundary.spans.map(
    /** span 只使用原墙在本房间内的有向区间 */ (span) => {
      const wall = walls.get(span.wallId)!
      const { normal } = getWallGeometry(wall)!
      return { start: pointAt(wall, span.from), end: pointAt(wall, span.to), normal, spans: [span] }
    },
  )
  let first = -1
  for (const [i, part] of parts.entries()) {
    /* 分段点可能因投影舍入比两端更靠左，不能作为矩形的起始转角 */
    if (parallel(parts.at(i - 1)!.normal, part.normal)) continue
    const [x, z] = part.start
    const head = parts[first]?.start
    if (!head || x < head[0] || (x === head[0] && z < head[1])) first = i
  }
  if (first < 0) return
  const sides: typeof parts = []
  for (let i = 0; i < parts.length; i++) {
    const part = parts[(first + i) % parts.length]!
    const last = sides.at(-1)
    if (last && parallel(last.normal, part.normal)) {
      last.end = part.end
      last.spans.push(...part.spans)
    } else sides.push(part)
  }
  return isRectangle(sides) ? sides : undefined
}

/** wall 为正式直墙，distance 从原墙起点量取，完整端点沿用原值 */
export function pointAt(wall: WallNode, distance: number): FloorPlanPoint {
  if (distance === 0) return wall.start
  const { length, normal } = getWallGeometry(wall)!
  if (distance === length) return wall.end
  return [wall.start[0] + distance * normal[1], wall.start[1] - distance * normal[0]]
}

/** used 包含失围房间的占号，游标仅在本轮新增候选间共享 */
export function roomNumberAllocator(used: ReadonlySet<number>) {
  let number = 1
  /** 依次取得同层最小可用编号 */
  return function nextNumber() {
    while (used.has(number)) number++
    return number++
  }
}

/**
 * nodes 是编辑前的正式节点，additions 只含本次新建的墙，不含切割或替换
 * levelId 限定目标层，levelHeight 是该层解析高度。返回值与新增墙一起交给 Store 校验并发布
 */
export function planRoomAdditions(
  levelId: string,
  levelHeight: number,
  nodes: Iterable<Readonly<BaseNode>>,
  additions: readonly WallNode[],
): RoomNode[] {
  return prepareRoomAdditions(levelId, levelHeight, nodes, additions).map(
    /** plan 只在正式构造时分配身份 */ (plan) => plan.create(),
  )
}

/**
 * 在 levelId 层以解析高度 levelHeight 复核闭环，plans 可复用候选墙网的接角
 * nodes 是不含 additions 的原墙网。移动前完全独立的墙不属于任何旧环，可从原网取出再按落点放回
 */
export function prepareRoomAdditions(
  levelId: string,
  levelHeight: number,
  nodes: Iterable<Readonly<BaseNode>>,
  additions: readonly WallNode[],
  plans?: ReadonlyMap<string, WallFootprint>,
) {
  const walls = new Map<string, WallNode>()
  const used = new Set<number>()
  for (const node of nodes) {
    if (node.parentId !== levelId) continue
    if (node.type === WallNodeSchema.shape.type.value) walls.set(node.id, node as WallNode)
    if (node.type === RoomNodeSchema.shape.type.value) used.add((node as RoomNode).number)
  }
  const added = new Set<string>()
  for (const wall of additions) {
    if (wall.parentId !== levelId || walls.has(wall.id)) continue
    walls.set(wall.id, wall)
    added.add(wall.id)
  }
  if (!added.size) return []

  /* 只增墙时，新独立环必含至少一段新墙。旧环即使从未建房也不参与本次分配 */
  const interiors = getRoomInteriors(
    [...walls.values()],
    plans,
    /** walk 仅存在于分支墙网，分室和共墙引用留给后续变更规划 */
    ({ walk, spans }) =>
      !walk && spans.some(/** 匹配本次墙网差集 */ (span) => added.has(span.wallId)),
  )
  const candidates = []
  for (const interior of interiors) {
    if (interior.status !== 'ready') continue
    const { boundary, area } = interior
    if (
      boundary.spans.some(
        /** 旧墙也须齐顶 */ (span) => walls.get(span.wallId)!.height !== levelHeight,
      )
    )
      continue
    const sides = rectangleSides(boundary, walls)
    if (!sides) continue
    const [x, z] = sides[0]!.start
    candidates.push({ x, z, key: sides[0]!.spans[0]!.wallId, sides, area })
  }
  candidates.sort(
    /** a、b 先按楼层局部位置，再按规范环首的原墙身份排列 */
    (a, b) => a.x - b.x || a.z - b.z || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  )
  const nextNumber = roomNumberAllocator(used)
  return candidates.map(
    /** sides 已按环序排列，area 只供预览，编号游标仅在本次规划内前进 */ ({ sides, area }) => {
      const assigned = nextNumber()
      /** 确认才创建房间和逻辑边，避免在拖动期间消耗正式 ID */
      function create(): RoomNode {
        return {
          id: `room_${globalThis.crypto.randomUUID()}`,
          type: RoomNodeSchema.shape.type.value,
          parentId: levelId,
          number: assigned,
          enclosureStatus: 'enclosed',
          edges: sides.map(
            /** spans 保留正式墙的方向和区间，边身份独立于墙 ID */ ({ spans }) => ({
              edgeId: `edge_${globalThis.crypto.randomUUID()}`,
              spans,
            }),
          ),
          floor: { elevation: 0 },
          ceiling: { height: levelHeight },
        }
      }
      return { area, create }
    },
  )
}
