/** 规划连续直墙或同圆子弧的显式合并，保留首选墙身份和朝向，返回变更与原墙的有向区间 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  getFloorContext,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { getRoomWallEdit } from '../room/room-wall-edit.js'
import { planRoomWallRanges } from '../room/room-wall-ranges.js'
import { checkCurveNeighbors } from './definition.js'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans, isWallCurveContinuation, type WallFootprint } from './joins.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { hasBranchOutline } from './wall-branch-move.js'
import { getWallCurveFootprint, projectToWallCurve } from './wall-curve.js'
import { getWallIndependence, wallJunctionTolerance } from './wall-junctions.js'
import { collectSeamNeighbors, inspectConnections } from './wall-network.js'
import { segmentRemovalIssue } from './wall-shared-move.js'

/** reason 直接供菜单与确认入口显示，拒绝时不返回部分变更 */
function invalid(reason: string) {
  return { status: 'invalid' as const, reason }
}

/** keepId 指定保留墙，removeId 指定一段或多段待并入墙，snapshot 与 registry 用于复核当前接缝、挂载和引用 */
export function planWallMerge(
  keepId: string,
  removeId: string | readonly string[],
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const first = snapshot.nodes[keepId]
  const deletionIds = typeof removeId === 'string' ? [removeId] : [...removeId]
  const selected = new Set([keepId, ...deletionIds])
  if (
    !deletionIds.length ||
    selected.size !== deletionIds.length + 1 ||
    first?.type !== WallNodeSchema.shape.type.value
  )
    return invalid('请选择至少两面不同的墙')
  const keep = first as WallNode
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  const floor = nodesByLevel.get(keep.parentId)!
  const original = getWallCurveFootprint(keep)?.curve
  let angle = original?.arc?.angle ?? 0
  const relations = new Map<string, ReturnType<typeof getWallIndependence>>()
  const related = new Set<string>()
  let sharedNeighbor = false
  for (const id of selected) {
    const node = snapshot.nodes[id]
    if (node?.type !== keep.type) return invalid('只能合并墙体')
    const wall = node as WallNode
    if (wall.parentId !== keep.parentId) return invalid('只能合并同层墙体')
    if (!!wall.curveOffset !== !!keep.curveOffset) return invalid('直墙和弧墙不能合并')
    if (wall.height !== keep.height || wall.thickness !== keep.thickness)
      return invalid('各段墙的高度和厚度须一致')
    if (wall.cutBridge) return invalid('不能合并推墙产生的连接段，请先回齐')
    const relation = getWallIndependence(wall, nodesByLevel, footprints)
    if (relation.hasAttachments) return invalid('有挂载构件的墙暂不支持合并')
    relations.set(id, relation)
    /* 异高穿墙不参与接角，经过两个相邻段公共点的第三面墙仍须阻止合并 */
    for (const other of relation.connectedWallIds) {
      if (selected.has(other)) continue
      sharedNeighbor ||= related.has(other)
      related.add(other)
    }
  }

  /* 从首选墙向两端沿正式直通接缝延伸，点击顺序与各段存储方向都不改变保留墙的方向 */
  const merged = { ...keep }
  const relation = {
    ...relations.get(keepId)!,
    connectedWallIds: [...related],
    connected: related.size > 0,
    independent: related.size === 0,
  }
  const pending = new Set(deletionIds)
  const joints: WallNode['start'][] = []
  for (const end of ['start', 'end'] as const) {
    let current = keep
    let at: 'start' | 'end' = end
    while (pending.size) {
      const plan: WallFootprint | undefined = footprints.get(current.id)
      const joint = merged[end]
      let id = plan?.continuations?.get(String(joint))
      if (original) {
        /* 仅越过双臂正式端点，第三臂即使同高同厚也不能被吞入弧身 */
        const arms = inspectConnections(floor, current.id)?.parts[0]?.[at].arms
        if (arms?.length !== 2) break
        id = arms.find(/** arm 为另一段的真实弧端 */ (arm) => arm.wallId !== current.id && arm.curved)?.wallId
        if (!id || !plan?.joinedWallIds?.has(id)) break
      }
      if (!id || !pending.delete(id)) break
      const next = snapshot.nodes[id] as WallNode
      const far =
        String(next.start) === String(joint)
          ? 'end'
          : String(next.end) === String(joint)
            ? 'start'
            : undefined
      if (!far) return invalid('只能在墙的正式端点合并')
      if (original) {
        const near = far === 'end' ? 'start' : 'end'
        if (!isWallCurveContinuation(current, at, next, near)) return invalid('只能合并同圆且切向连续的弧段')
        angle += getWallCurveFootprint(next)!.curve.arc!.angle
      }
      joints.push(joint)
      merged[end] = next[far]
      relation[`${end}Connected`] = relations.get(id)![`${far}Connected`]
      current = next
      at = far
    }
  }
  if (pending.size) return invalid(original ? '请选择连续且接点无分支的同圆弧段' : '请选择共线、连续且接点无分支的墙段')
  if (keep.arcSectionEnd && merged[keep.arcSectionEnd] !== keep[keep.arcSectionEnd])
    return invalid('合并会改变原分段接点')
  /* 选段断开时，两段之间未选的墙也会被双方命中，只有连续墙才按公共点穿墙提示 */
  if (sharedNeighbor) return invalid('公共点有其他墙体经过，不能合并')
  const axis = getWallGeometry(merged)
  if (!axis) return invalid('合并后的墙端不能重合')
  let footprint: WallFootprint | undefined
  /** point 为原墙端点，距离以保留墙合并后的起点为零，逆向段的起点距离大于终点距离 */
  let station = (point: FloorPlanPoint) => {
    if (point === merged.start) return 0
    if (point === merged.end) return axis.length
    return (point[0] - merged.start[0]) * axis.normal[1] - (point[1] - merged.start[1]) * axis.normal[0]
  }
  if (original?.arc) {
    if (angle > Math.PI + 1e-10) return invalid('合并后的弧墙不能超过半圆')
    /* 由总扫角和新弦反算弓高，按首选墙朝向保留符号，半圆舍入后仍在 Schema 范围内 */
    merged.curveOffset = original.arc.sign * (axis.length / 2) * Math.tan(Math.min(angle, Math.PI) / 4)
    const band = getWallCurveFootprint(merged)
    if (!band) return invalid('合并后的弧墙轮廓无效')
    footprint = band
    station = /** point 必须仍在新有限弧上，避免多段微小偏差累积 */ (point) => {
      const hit = projectToWallCurve(band.curve, point)
      return hit && hit.distance <= wallJunctionTolerance ? hit.station : Number.NaN
    }
  } else if (
    joints.some(
      /** 每个原切点都须仍在合并后的中心线上，避免多段微小偏差累积 */ ([x, z]) =>
        Math.abs((x - merged.start[0]) * axis.normal[0] + (z - merged.start[1]) * axis.normal[1]) >
        wallJunctionTolerance,
    )
  )
    return invalid('合并会改变原墙中心线')
  /* 每个原段的两端映射到新墙的真实长度区间，保留反向信息，不写入文档 */
  const ranges = []
  for (const sourceId of selected) {
    const source = snapshot.nodes[sourceId] as WallNode
    const from = station(source.start)
    const to = station(source.end)
    if (!Number.isFinite(from) || !Number.isFinite(to)) return invalid('合并会改变原弧墙中心线')
    ranges.push({ sourceId, wallId: keepId, from, to })
  }
  const rooms = getRoomWallEdit(floor)
  const mapped = rooms && ranges.some(/** 包括起点变化的保留段 */ (range) => rooms.owners.has(range.sourceId))
    ? planRoomWallRanges(rooms, { additions: [], replacements: [merged], ranges, deletionIds }, footprints)
    : undefined
  if (mapped && !mapped.rooms) return invalid(mapped.reason)
  for (const id of deletionIds) {
    const issue = segmentRemovalIssue(snapshot.nodes[id] as WallNode, keep, snapshot, '合并', mapped?.rooms)
    if (issue) return invalid(issue)
  }

  /* 短段变长可能改变远端收口。未成功接角的支墙也能形成临时切点，须保留同层墙网与原顺序 */
  if (related.size) {
    const local = collectSeamNeighbors(floor, footprints, selected, related)
    const walls = []
    for (const node of floor) {
      if (node.id === keepId) walls.push(merged)
      else if (local.has(node.id)) walls.push(node as WallNode)
    }
    const after = buildJoinedWallPlans(walls)
    footprint = after.get(keepId)
    if (footprint && !original && !hasBranchOutline(footprint)) return invalid('合并后的墙面轮廓无效')
    if ((original || footprint?.curveWallId) && checkCurveNeighbors(walls, nodesByLevel, after))
      return invalid('合并后无法保留原弧墙接缝或净空')
    for (const { id } of walls) {
      if (id === keepId) continue
      const a = footprints.get(id)?.outer
      const b = after.get(id)?.outer
      if (
        a?.length !== b?.length ||
        a?.some(
          /** 同序比较邻墙顶点，允许旋转和斜交产生的浮点误差 */ ([x, z], i) =>
            Math.hypot(x - b![i]![0], z - b![i]![1]) > wallJunctionTolerance,
        )
      )
        return invalid(`合并会改变邻墙 ${id} 的接角`)
    }
  }
  return {
    status: 'clear' as const,
    replacements: [merged],
    ...(mapped && { roomReplacements: [...mapped.rooms.values()] }),
    deletionIds,
    ranges,
    footprint,
    relation,
  }
}
