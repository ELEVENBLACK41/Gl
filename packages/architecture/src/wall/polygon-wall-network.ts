/** 规划 Polygon 与同层正式墙的接入、分段及闭合 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, projectToSegmentInterior } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { createWallNode } from './create.js'
import type { WallSegment } from './geometry.js'
import { buildPolygonWallSegments, planWallPolygonClosure } from './polygon.js'
import { type WallNode, WallNodeSchema } from './schema.js'

/* 从活动楼层已提交的墙体读取两端，保留原始坐标与所属墙 ID */
export function collectWallEndpoints(nodes: Iterable<Readonly<BaseNode>>, levelId: string | null) {
  return collectWallSnapTargets(nodes, levelId).endpoints
}

/* 对 levelId 的正式墙建立端点列表与墙身索引，两种吸附共享同一次快照读取 */
export function collectWallSnapTargets(
  nodes: Iterable<Readonly<BaseNode>>,
  levelId: string | null,
) {
  const endpoints: { nodeId: string; point: FloorPlanPoint; height: number }[] = []
  const bodies = new Map<string, { start: FloorPlanPoint; end: FloorPlanPoint; height: number }>()
  for (const node of nodes) {
    if (!levelId || node.parentId !== levelId || node.type !== WallNodeSchema.shape.type.value)
      continue
    const { start, end, height } = WallNodeSchema.parse(node)
    bodies.set(node.id, { start, end, height })
    endpoints.push(
      { nodeId: node.id, point: start, height },
      { nodeId: node.id, point: end, height },
    )
  }
  return { endpoints, bodies }
}

/* point 已由绘制工具吸附，用投影容差消除斜墙中心线的浮点误差 */
function wallStation(wall: WallNode, point: FloorPlanPoint) {
  const [x, z] = point
  if (x === wall.start[0] && z === wall.start[1]) return 0
  const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
  if (x === wall.end[0] && z === wall.end[1]) return length
  const projected = projectToSegmentInterior(point, wall.start, wall.end)
  if (!projected || Math.hypot(x - projected[0], z - projected[1]) > 1e-8) return null
  return Math.hypot(x - wall.start[0], z - wall.start[1])
}

/* segment 与 wall 共线时按原墙方向比较投影区间，只有正长度的交集会产生重墙 */
function overlapsWall(wall: WallNode, segment: { start: FloorPlanPoint; end: FloorPlanPoint }) {
  const dx = wall.end[0] - wall.start[0]
  const dz = wall.end[1] - wall.start[1]
  const length = Math.hypot(dx, dz)
  const ux = dx / length
  const uz = dz / length
  const ax = segment.start[0] - wall.start[0]
  const az = segment.start[1] - wall.start[1]
  const bx = segment.end[0] - wall.start[0]
  const bz = segment.end[1] - wall.start[1]
  if (Math.abs(ax * uz - az * ux) > 1e-8 || Math.abs(bx * uz - bz * ux) > 1e-8) return false
  const a = ax * ux + az * uz
  const b = bx * ux + bz * uz
  return Math.min(length, Math.max(a, b)) - Math.max(0, Math.min(a, b)) > 1e-8
}

/* nodes 提供正式墙快照；预览和提交都按 levelId 内原墙的存储方向计划分段 */
export function createWallPolygonValidator(
  nodes: Iterable<Readonly<BaseNode>>,
  levelId: string | null,
) {
  const walls: WallNode[] = []
  for (const node of nodes) {
    if (node.parentId === levelId && node.type === WallNodeSchema.shape.type.value) {
      /* 首段沿用原墙 ID，保留快照中的扩展字段，几何计算使用校验后的墙体参数 */
      walls.push({ ...node, ...WallNodeSchema.parse(node) })
    }
  }

  /* points 是已接受的角点，point 是本次候选落点，规划期间不创建节点或写入场景 */
  return function validatePoint(points: readonly FloorPlanPoint[], point: FloorPlanPoint) {
    const result = planWallPolygonClosure(points, point)
    const first = points[0]
    const last = points.at(-1)
    if (result.kind === 'invalid') return result
    if (!first || !last) return { kind: 'append' as const }

    const segments = result.segments ?? [{ start: last, end: point }]
    const splits = []
    let joins = false
    for (const wall of walls) {
      const endStation = wallStation(wall, point)
      if (endStation !== null) joins = true
      /* 草稿与旧墙部分或全部重叠都会产生双层墙，独立的 T 接仍可通过 */
      if (
        segments.some(
          /* segment 是待创建的新墙，包括草稿首边拆出的两个部分 */
          (segment) => overlapsWall(wall, segment),
        )
      )
        return { kind: 'invalid' as const, reason: '墙段与已有墙重叠' }

      const cuts = new Map<number, FloorPlanPoint>()
      for (const contact of [first, point]) {
        const station = contact === point ? endStation : wallStation(wall, contact)
        if (
          station !== null &&
          station > 0 &&
          (contact[0] !== wall.end[0] || contact[1] !== wall.end[1])
        )
          cuts.set(station, contact)
      }
      if (cuts.size) {
        const ordered = [...cuts].sort(/* 按原墙起点到接点的距离排序 */ ([a], [b]) => a - b)
        splits.push({
          wall,
          segments: buildPolygonWallSegments([
            wall.start,
            ...ordered.map(/* 每个接点沿用草稿的精确坐标 */ ([, cut]) => cut),
            wall.end,
          ]),
        })
      }
    }
    if (result.kind !== 'append') return { ...result, splits }
    /* 与正式墙接上即可结束本条草稿，是否构成房间取决于新旧墙的实际连通关系 */
    if (joins)
      return {
        kind: 'borrowed-close' as const,
        segments: buildPolygonWallSegments([...points, point]),
        splits,
      }
    return result
  }
}

/* 确认后将 plan 中的草稿按 levelId 和 height 建墙，原墙按已排序的切点分段 */
export function createWallPolygonChanges(
  levelId: string,
  height: number,
  plan: {
    segments: readonly WallSegment[]
    splits: readonly { wall: WallNode; segments: readonly WallSegment[] }[]
  },
) {
  const additions = plan.segments.map(
    /* 每条草稿 segment 使用当前楼层的层高 */
    (segment) => createWallNode({ ...segment, parentId: levelId, height }),
  )
  const replacements: WallNode[] = []
  for (const { wall, segments } of plan.splits) {
    /* 首段只改终点，保留原 ID 和扩展字段；后续段只继承楼层和构造尺寸 */
    replacements.push({ ...wall, end: [...segments[0]!.end] })
    const { parentId, height: wallHeight, thickness } = wall
    for (const segment of segments.slice(1)) {
      additions.push(createWallNode({ parentId, height: wallHeight, thickness, ...segment }))
    }
  }
  return { additions, replacements }
}
