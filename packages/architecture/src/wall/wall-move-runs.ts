/** 推墙准备阶段把无分支的共线段视为一条边，确认前仍按正式墙段复核与写入 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, getFloorContext, SceneSnapshot } from '@gl/core'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import { getWallCorner, getWallIndependence, wallJunctionTolerance } from './wall-junctions.js'
import { segmentRemovalIssue } from './wall-shared-move.js'

type OffsetCut = {
  short: WallNode
  neighbor: WallNode
  anchor: WallNode['start']
  alignment: number
}

/** 从 wall 两端沿垂直连接墙寻找向外延续的平行邻段，snapshot 和 context 必须属于同一快照 */
function findOffsetCuts(wall: WallNode, snapshot: SceneSnapshot, context: ReturnType<typeof getFloorContext>) {
  /** source 只沿正式接缝查找，普通矩形转角后折回的对边不算邻段 */
  function adjacent(source: WallNode) {
    const plan: WallFootprint | undefined = context.footprints.get(source.id)
    return Array.from(plan?.joinedWallIds ?? [], /** 按原身份取墙 */ (id) => snapshot.nodes[id] as WallNode)
  }
  const direct = adjacent(wall).filter(
    /** 手画凹口和旧文件中的普通墙没有来源记录，不能仅凭轮廓推断可删除 */ (node) =>
      node.cutBridge?.sourceId === wall.id,
  )
  if (!direct.length) return
  const blocked = { reason: `连接墙 ${direct.map(/** 列出同组墙 */ (node) => node.id).join('、')} 的接点或分支已变化，不能自动收段` }
  if (direct.some(/** 同批连接墙必须完整 */ (node) => node.cutBridge?.count !== direct.length)) return blocked
  const axis = getWallGeometry(wall)
  if (!axis) return
  const [nx, nz] = axis.normal
  const cuts = new Map<string, OffsetCut>()
  for (const endpoint of ['start', 'end'] as const) {
    const point = wall[endpoint]
    const key = String(point)
    const sides = direct.filter(/** 两墙必须精确端接 */ (side) =>
      String(side.start) === key || String(side.end) === key,
    )
    if (sides.length !== 1) continue
    const short = sides[0]!
    const anchor = String(short.start) === key ? short.end : short.start
    const dx = anchor[0] - point[0]
    const dz = anchor[1] - point[1]
    if (Math.abs(dx * nz - dz * nx) > wallJunctionTolerance) continue
    const others = adjacent(short).filter(/** 排除选中墙 */ (node) => node !== wall)
    if (others.length !== 1) continue
    const neighbor = others[0]!
    const far = String(neighbor.start) === String(anchor) ? neighbor.end
      : String(neighbor.end) === String(anchor) ? neighbor.start : undefined
    if (!far) continue
    const x = far[0] - anchor[0]
    const z = far[1] - anchor[1]
    if (Math.abs(x * nx + z * nz) > wallJunctionTolerance ||
        (x * nz - z * nx) * (endpoint === 'start' ? -1 : 1) <= 0) continue
    const alignment = dx * nx + dz * nz
    for (const cut of cuts.values())
      if (Math.abs(cut.alignment - alignment) > wallJunctionTolerance) return blocked
    cuts.set(key, { short, neighbor, anchor, alignment })
  }
  return cuts.size === direct.length ? { cuts } : blocked
}

/** wall 为选中段，links 和 offsets 分别提供齐平或错开的切点，connected 用于收口，snapshot 与 context 来自按下时的楼层 */
function prepareCutEnd(
  wall: WallNode,
  links: ReadonlyMap<string, string> | undefined,
  connected: ReadonlySet<string>,
  snapshot: SceneSnapshot,
  context: ReturnType<typeof getFloorContext>,
  offsets?: ReadonlyMap<string, OffsetCut>,
) {
  const { nodesByLevel, footprints } = context
  /* 以原墙端序固定切点与预览 ID，拖动反向或穿回原位都不交换两端身份 */
  const cuts: { endpoint: 'start' | 'end'; anchor: WallNode['start']; id: string; neighbor: WallNode }[] = []
  for (const endpoint of ['start', 'end'] as const) {
    const key = String(wall[endpoint])
    const offset = offsets?.get(key)
    const anchor = offset?.anchor ?? wall[endpoint]
    const neighborId = offset?.neighbor.id ?? links?.get(key)
    if (!neighborId) continue
    let id = `preview:${wall.id}:${endpoint}`
    while (Object.hasOwn(snapshot.nodes, id)) id += ':'
    cuts.push({ endpoint, anchor, id, neighbor: snapshot.nodes[neighborId] as WallNode })
  }
  const aligned = cuts.map(/** 一处切点对应一个固定邻段 */ (cut) => cut.neighbor)
  const old = Array.from(offsets?.values() ?? [])
  const alignment = old[0]?.alignment ?? 0
  const shorts = old.map(/** 预览时保持旧墙订阅直到正式确认 */ (cut) => cut.short)
  for (const { short, neighbor } of old) {
    const relation = getWallIndependence(short, nodesByLevel, footprints)
    if (short.thickness !== wall.thickness || neighbor.thickness !== wall.thickness ||
        short.height !== wall.height || neighbor.height !== wall.height || short.curveOffset ||
        relation.hasAttachments || relation.connectedWallIds.length !== 2)
      return { reason: `连接墙 ${short.id} 尺寸不兼容、有挂载或额外分支，不能自动收段` }
  }
  const relation = getWallIndependence(wall, nodesByLevel, footprints)
  const others = relation.connectedWallIds.filter(
    /** 排除已确定的切点连接 */ (id) => !(old.length ? shorts : aligned).includes(snapshot.nodes[id] as WallNode),
  )
  if (cuts.length === 2 && others.length) return { reason: '中段存在额外连接，不能独立推移' }
  const side = others.length ? (snapshot.nodes[others[0]!] as WallNode) : undefined
  if (others.length > 1 || (side && !connected.has(side.id)))
    return { reason: '首尾段另一端只支持自由端或双墙公共角' }
  if (
    relation.hasAttachments ||
    aligned.some(/** 两端都不能隐藏挂载 */ (node) => nodesByLevel.get(node.id)?.length) ||
    (side && nodesByLevel.get(side.id)?.length)
  )
    return { reason: '切点或墙角有挂载，不能推移选中段' }
  if (side && side.thickness !== wall.thickness) return { reason: '首尾段暂不支持异厚墙角' }
  /* 只把活动角交给原单端求交，切点处的旧邻段保持固定，其他墙仍参与整组复核 */
  const corner: ReturnType<typeof getWallCorner> = side
    ? getWallCorner(wall, new Map([[wall.parentId, [wall, side]]]), footprints)
    : { links: [], opposite: undefined }
  if (!corner || corner.links.some(/** 角点不能占用切点 */ (link) => cuts.some(
    /** 按原端序比对 */ (cut) => cut.endpoint === link.endpoint,
  )))
    return { reason: '首尾段需要唯一的正式角点' }
  const fixed: WallNode[] = []
  for (const id of connected) {
    if (id !== wall.id && !aligned.includes(snapshot.nodes[id] as WallNode) && !shorts.includes(snapshot.nodes[id] as WallNode) && id !== side?.id)
      fixed.push(snapshot.nodes[id] as WallNode)
  }
  /** moved 由原法向总位移生成，连接墙顺着选中段的存储方向接回原切点 */
  function bridge(moved: WallNode): WallNode[] {
    return cuts.map(/** 两端分别连接原切点与移动端 */ ({ endpoint, anchor, id }) => ({
      id,
      type: wall.type,
      parentId: wall.parentId,
      height: wall.height,
      thickness: wall.thickness,
      cutBridge: { sourceId: wall.id, count: cuts.length === 2 ? 2 : 1 },
      start: endpoint === 'start' ? anchor : moved.end,
      end: endpoint === 'start' ? moved.start : anchor,
      ...('finish' in wall ? { finish: wall.finish } : {}),
    }))
  }
  let issue: string | null | undefined
  /** moved 是本帧主墙，distance 始终从按下位置计算，跨点不改变下一帧的基准 */
  function resolve(moved: WallNode, distance: number) {
    const offset = distance - alignment
    const flush = Math.abs(offset) <= wallJunctionTolerance
    const reuse = offset * alignment < 0 && !flush
    const deletionIds = reuse ? [] : shorts.map(/** 两端旧墙一起收段 */ (node) => node.id)
    if (deletionIds.length && issue === undefined) {
      issue = null
      for (const short of shorts) {
        issue = segmentRemovalIssue(short, wall, snapshot)
        if (issue) break
      }
    }
    if (deletionIds.length && issue) return { reason: issue }
    const stretched: WallNode[] = []
    for (const { endpoint, anchor } of cuts) {
      if (flush) moved[endpoint] = anchor
      const short = offsets?.get(String(wall[endpoint]))?.short
      if (reuse && short) {
        const end = String(short.start) === String(anchor) ? 'end' : 'start'
        stretched.push({ ...short, [end]: moved[endpoint] })
      }
    }
    return {
      additions: flush || reuse ? [] : bridge(moved),
      deletionIds, stretched, flush, offset,
      startsAtCut: cuts[0]!.endpoint === 'start',
    }
  }
  return { cut: { corner, aligned, fixed, shorts, alignment, resolve } }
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
  const connected = new Set([wall.id])
  let divided = false
  for (const id of connected) {
    const plan = footprint(id)
    divided ||= !!plan?.continuations
    for (const other of plan?.joinedWallIds ?? []) connected.add(other)
  }
  const offsets = findOffsetCuts(wall, snapshot, context)
  if (offsets && 'reason' in offsets) return offsets
  if (links && offsets) return { reason: '分段连接关系已改变，请先检查两端切点' }
  if (links || offsets) return prepareCutEnd(wall, links, connected, snapshot, context, offsets?.cuts)
  if (!divided) return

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
