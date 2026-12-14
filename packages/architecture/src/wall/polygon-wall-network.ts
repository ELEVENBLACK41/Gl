/** 统一绘制墙段的重叠和占用检查，规划 Polygon 接入、分段及闭合 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  getAxisAlignedBounds,
  type NodeRegistry,
  overlapsFloorVolumes,
  projectToSegmentInterior,
} from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { createWallNode, defaultWallThickness } from './create.js'
import { wallDefinition } from './definition.js'
import { buildRectangleWallSegments } from './draft.js'
import type { WallSegment } from './geometry.js'
import { buildJoinedWallPlans } from './joins.js'
import { buildPolygonWallSegments, planWallPolygonClosure } from './polygon.js'
import { type WallNode, WallNodeSchema } from './schema.js'

interface WallPlan {
  segments: readonly WallSegment[]
  splits: readonly { wall: WallNode; segments: readonly WallSegment[] }[]
}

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

/* nodes 提供正式快照，levelId 限定工作层，placement 提供绘制层高与同层构件的占用能力 */
export function createWallPolygonValidator(
  nodes: Iterable<Readonly<BaseNode>>,
  levelId: string | null,
  placement?: { registry: NodeRegistry; height: number },
) {
  const walls = new Map<string, WallNode>()
  const obstacles: ReturnType<typeof getAxisAlignedBounds>[] = []
  for (const node of nodes) {
    if (node.parentId !== levelId) continue
    if (node.type === WallNodeSchema.shape.type.value) {
      /* 首段沿用原墙 ID，保留快照中的扩展字段，几何计算使用校验后的墙体参数 */
      walls.set(node.id, { ...node, ...WallNodeSchema.parse(node) })
    } else {
      const volume = placement?.registry.get(node.type)?.getFloorPlacementVolume?.(node)
      if (volume && volume.levelId === levelId) obstacles.push(getAxisAlignedBounds(volume))
    }
  }
  const endpoints = new Set<string>()
  if (obstacles.length) {
    for (const wall of walls.values()) {
      endpoints.add(String(wall.start))
      endpoints.add(String(wall.end))
    }
  }
  let before: ReturnType<typeof buildJoinedWallPlans> | undefined

  /* 用 plan 重算接角，仅复核新增和占地变化的墙，其他历史重叠不影响本次绘制 */
  function hasConflict(plan: WallPlan) {
    if (!obstacles.length || !placement || !levelId) return false
    /* 只有拆墙或共享端点才会改变原墙接角，独立绘制时只计算草稿自身的轮廓 */
    const connected =
      plan.splits.length ||
      plan.segments.some(
        /* start、end 与接角计算一样按同层精确坐标匹配 */
        ({ start, end }) => endpoints.has(String(start)) || endpoints.has(String(end)),
      )
    if (connected) before ??= buildJoinedWallPlans([...walls.values()])
    const network = new Map(connected ? walls : undefined)
    let index = 0
    const { additions, replacements } = createWallPolygonChanges(
      levelId,
      placement.height,
      plan,
      /* input 沿用正式尺寸，局部编号不消耗正式 ID */
      (input) => {
        while (walls.has(`draft_${index}`)) index++
        return WallNodeSchema.parse({
          thickness: defaultWallThickness,
          ...input,
          id: `draft_${index++}`,
          type: wallDefinition.type,
        })
      },
    )
    for (const wall of replacements) network.set(wall.id, wall)
    const candidates = [...network.values(), ...additions]
    const after = buildJoinedWallPlans(candidates)
    for (const wall of candidates) {
      const footprint = after.get(wall.id)
      const previous = before?.get(wall.id)
      /* 原墙也可能因新接角向外延伸，仅跳过轮廓未变的原墙 */
      if (
        walls.get(wall.id) === wall &&
        previous?.outer.length === footprint?.outer.length &&
        (!previous ||
          previous.outer.every(
            /* 比较同一 index 的轮廓顶点 [x, z] */
            ([x, z], index) =>
              x === footprint!.outer[index]![0] && z === footprint!.outer[index]![1],
          ))
      )
        continue
      const volume = wallDefinition.getFloorPlacementVolume(wall, footprint)
      if (!volume) continue
      const bounds = getAxisAlignedBounds(volume)
      for (const other of obstacles) {
        if (overlapsFloorVolumes(bounds, other)) return true
      }
    }
    return false
  }

  /* points 是已接受的角点，point 是吸附落点，shape 决定候选墙段的生成方式 */
  return function validatePoint(
    points: readonly FloorPlanPoint[],
    point: FloorPlanPoint,
    shape: 'line' | 'rectangle' | 'polygon' = 'polygon',
  ) {
    const first = points[0]
    const last = points.at(-1)
    if (!first || !last) return { kind: 'append' as const }

    const result = shape === 'polygon' ? planWallPolygonClosure(points, point) : null
    if (result?.kind === 'invalid') return result
    const segments =
      shape === 'rectangle'
        ? buildRectangleWallSegments(first, point)
        : (result?.segments ?? buildPolygonWallSegments([...points, point]))
    if (!segments.length) return { kind: 'invalid' as const, reason: '墙段尺寸无效' }
    const splits = []
    let joins = false
    for (const wall of walls.values()) {
      /* 草稿与旧墙部分或全部重叠都会产生双层墙，独立的 T 接仍可通过 */
      if (
        segments.some(
          /* segment 是待创建的新墙，包括草稿首边拆出的两个部分 */
          (segment) => overlapsWall(wall, segment),
        )
      )
        return { kind: 'invalid' as const, reason: '墙段与已有墙重叠' }

      if (!result) continue
      const endStation = wallStation(wall, point)
      if (endStation !== null) joins = true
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
    if (hasConflict({ segments, splits })) {
      /* 开放草稿的端面会随下一条边收口，允许继续取点，正式闭合时再拦截 */
      if (result?.kind === 'append' && !joins)
        return { ...result, warning: '草稿与构件重叠，闭合时复核' }
      return { kind: 'invalid' as const, reason: '墙段与同层构件重叠' }
    }
    if (!result) return { kind: 'close' as const, segments, splits }
    if (result.kind !== 'append') return { ...result, splits }
    /* 与正式墙接上即可结束本条草稿，是否构成房间取决于新旧墙的实际连通关系 */
    if (joins) return { kind: 'borrowed-close' as const, segments, splits }
    return result
  }
}

/* 将 plan 中的草稿按 levelId 和 height 建墙，create 用于区分临时墙段与正式节点 */
export function createWallPolygonChanges(
  levelId: string,
  height: number,
  plan: WallPlan,
  create = createWallNode,
) {
  const additions = plan.segments.map(
    /* 每条草稿 segment 使用当前楼层的层高 */
    (segment) => create({ ...segment, parentId: levelId, height }),
  )
  const replacements: WallNode[] = []
  for (const { wall, segments } of plan.splits) {
    /* 首段只改终点，保留原 ID 和扩展字段；后续段只继承楼层和构造尺寸 */
    replacements.push({ ...wall, end: [...segments[0]!.end] })
    const { parentId, height: wallHeight, thickness } = wall
    for (const segment of segments.slice(1)) {
      additions.push(create({ parentId, height: wallHeight, thickness, ...segment }))
    }
  }
  return { additions, replacements }
}
