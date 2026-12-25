/** 推墙准备阶段把无分支的共线段视为一条边，确认前仍按正式墙段复核与写入 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, getFloorContext, SceneSnapshot } from '@gl/core'
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import { getWallCorner, getWallIndependence, wallJunctionTolerance } from './wall-junctions.js'

/** wall 仅一端有直通切点，links 记录该端的邻段，connected 用于整组收口，snapshot 与 context 来自按下时的楼层 */
function prepareCutEnd(
  wall: WallNode,
  links: ReadonlyMap<string, string>,
  connected: ReadonlySet<string>,
  snapshot: SceneSnapshot,
  context: ReturnType<typeof getFloorContext>,
) {
  const { nodesByLevel, footprints } = context
  const endpoint = links.has(String(wall.start)) ? 'start' : 'end'
  const anchor = wall[endpoint]
  const aligned = snapshot.nodes[links.get(String(anchor))!] as WallNode
  const relation = getWallIndependence(wall, nodesByLevel, footprints)
  const others = relation.connectedWallIds.filter(
    /** 切点另一侧固定，只查剩余连接 */ (id) => id !== aligned.id,
  )
  const side = others.length ? (snapshot.nodes[others[0]!] as WallNode) : undefined
  if (others.length > 1 || (side && !connected.has(side.id)))
    return { reason: '首尾段另一端只支持自由端或双墙公共角' }
  if (
    relation.hasAttachments ||
    nodesByLevel.get(aligned.id)?.length ||
    (side && nodesByLevel.get(side.id)?.length)
  )
    return { reason: '切点或墙角有挂载，不能推移首尾段' }
  if (side && side.thickness !== wall.thickness) return { reason: '首尾段暂不支持异厚墙角' }
  /* 只把活动角交给原单端求交，切点处的旧邻段保持固定，其他墙仍参与整组复核 */
  const corner: ReturnType<typeof getWallCorner> = side
    ? getWallCorner(wall, new Map([[wall.parentId, [wall, side]]]), footprints)
    : { links: [], opposite: undefined }
  if (!corner || corner.links.some(/** 角点不能占用切点 */ (link) => link.endpoint === endpoint))
    return { reason: '首尾段需要唯一的正式角点' }
  const fixed: WallNode[] = []
  for (const id of connected) {
    if (id !== wall.id && id !== aligned.id && id !== side?.id)
      fixed.push(snapshot.nodes[id] as WallNode)
  }
  let id = `preview:${wall.id}`
  while (Object.hasOwn(snapshot.nodes, id)) id += ':'
  /** moved 由原法向总位移生成，连接墙顺着选中段的存储方向接回原切点 */
  function bridge(moved: WallNode): WallNode {
    const next = moved[endpoint]
    return {
      id,
      type: wall.type,
      parentId: wall.parentId,
      height: wall.height,
      thickness: wall.thickness,
      start: endpoint === 'start' ? anchor : next,
      end: endpoint === 'start' ? next : anchor,
      ...('finish' in wall ? { finish: wall.finish } : {}),
    }
  }
  return { cut: { corner, aligned, fixed, bridge } }
}

/** wall 是选中墙，snapshot 和 context 提供同一批正式端点与接角，切点不进入文档变更 */
export function prepareWallMoveRuns(
  wall: WallNode,
  snapshot: SceneSnapshot,
  context: ReturnType<typeof getFloorContext>,
) {
  /** id 只查本次正式快照已经计算的墙带 */
  function footprint(id: string): WallFootprint | undefined {
    return context.footprints.get(id)
  }
  const links = footprint(wall.id)?.continuations
  if (links && links.size > 1) return { reason: '中段需要两端补墙，暂不支持独立推移' }
  const connected = new Set([wall.id])
  let divided = false
  for (const id of connected) {
    const plan = footprint(id)
    divided ||= !!plan?.continuations
    for (const other of plan?.joinedWallIds ?? []) connected.add(other)
  }
  if (!divided) return
  if (links) return prepareCutEnd(wall, links, connected, snapshot, context)

  const runs = new Map<string, WallNode[]>()
  const consumed = new Set<string>()
  const edges: WallNode[] = []
  for (const id of connected) {
    if (consumed.has(id)) continue
    const source = snapshot.nodes[id] as WallNode
    const parts = [source]
    consumed.add(id)
    const edge = { ...source }
    for (const key of ['start', 'end'] as const) {
      let nextId = footprint(id)?.continuations?.get(String(edge[key]))
      while (nextId && !consumed.has(nextId)) {
        const next = snapshot.nodes[nextId] as WallNode
        consumed.add(nextId)
        parts.push(next)
        edge[key] = String(next.start) === String(edge[key]) ? next.end : next.start
        nextId = footprint(nextId)?.continuations?.get(String(edge[key]))
      }
    }
    if (parts.length === 1) {
      edges.push(source)
      continue
    }
    if (
      parts.some(
        /** 每段独立检查挂载，不能被连续边隐藏 */ (part) =>
          context.nodesByLevel.get(part.id)?.length,
      )
    )
      return { reason: '分段墙有挂载，无法联动推移' }
    runs.set(id, parts)
    edges.push(edge)
  }

  /* 只给端点规划使用连续边，正式快照、楼层占用和各段拾取身份不变 */
  const nodes = { ...snapshot.nodes }
  for (const edge of edges) nodes[edge.id] = edge
  const groups = new Map(context.nodesByLevel)
  const floor = groups.get(wall.parentId)!
  groups.set(wall.parentId, [
    ...floor.filter(/** 同层其他构件仍参与关系检查 */ (node) => !connected.has(node.id)),
    ...edges,
  ])
  const plans = new Map(context.footprints)
  /* 合成边的平端可能不再生成接角，不能继续使用旧端段的邻接表 */
  for (const id of connected) plans.delete(id)
  for (const [id, plan] of buildJoinedWallPlans(edges)) plans.set(id, plan)
  return { runs, snapshot: { ...snapshot, nodes }, nodesByLevel: groups, footprints: plans }
}

/** parts 是原墙段，points 给出本次推移的接点，只伸缩与接点直接相连的端段 */
export function endPart(parts: WallNode[], points: readonly FloorPlanPoint[]) {
  for (const part of parts) {
    for (const key of ['start', 'end'] as const) {
      if (!points.some(/** point 必须精确重合 */ (point) => String(point) === String(part[key])))
        continue
      const fixed = key === 'start' ? part.end : part.start
      const x = part[key][0] - fixed[0]
      const z = part[key][1] - fixed[1]
      const length = Math.hypot(x, z)
      return {
        part,
        key,
        /** next 为最终端点，clearance 是主墙直角所需净长，按原方向防止翻转 */
        fits(next: FloorPlanPoint, clearance: number) {
          return (
            ((next[0] - fixed[0]) * x + (next[1] - fixed[1]) * z) / length >=
            clearance - wallJunctionTolerance
          )
        },
      }
    }
  }
}
