/** 规划连续直墙的显式合并，保留首选墙身份和朝向，只返回待提交的替换与删除 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import {
  getFloorContext,
  getSimpleRingWinding,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallIndependence, wallJunctionTolerance } from './wall-junctions.js'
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
  const relations = new Map<string, ReturnType<typeof getWallIndependence>>()
  const related = new Set<string>()
  let sharedNeighbor = false
  for (const id of selected) {
    const node = snapshot.nodes[id]
    if (node?.type !== keep.type) return invalid('只能合并墙体')
    const wall = node as WallNode
    if (wall.parentId !== keep.parentId || wall.curveOffset) return invalid('只能合并同层直墙')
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
    while (pending.size) {
      const plan: WallFootprint | undefined = footprints.get(current.id)
      const joint = merged[end]
      const id = plan?.continuations?.get(String(joint))
      if (!id || !pending.delete(id)) break
      const next = snapshot.nodes[id] as WallNode
      const far =
        String(next.start) === String(joint)
          ? 'end'
          : String(next.end) === String(joint)
            ? 'start'
            : undefined
      if (!far) return invalid('只能在墙的正式端点合并')
      joints.push(joint)
      merged[end] = next[far]
      relation[`${end}Connected`] = relations.get(id)![`${far}Connected`]
      current = next
    }
  }
  if (pending.size) return invalid('请选择共线、连续且接点无分支的墙段')
  /* 选段断开时，两段之间未选的墙也会被双方命中，只有连续墙才按公共点穿墙提示 */
  if (sharedNeighbor) return invalid('公共点有其他墙体经过，不能合并')
  const axis = getWallGeometry(merged)
  if (
    !axis ||
    joints.some(
      /** 每个原切点都须仍在合并后的中心线上，避免多段微小偏差累积 */ ([x, z]) =>
        Math.abs((x - merged.start[0]) * axis.normal[0] + (z - merged.start[1]) * axis.normal[1]) >
        wallJunctionTolerance,
    )
  )
    return invalid('合并会改变原墙中心线')
  for (const id of deletionIds) {
    const issue = segmentRemovalIssue(snapshot.nodes[id] as WallNode, keep, snapshot, '合并')
    if (issue) return invalid(issue)
  }

  /* 短段变长可能改变远端收口。未成功接角的支墙也能形成临时切点，须保留同层墙网与原顺序 */
  let footprint: WallFootprint | undefined
  if (related.size) {
    const walls = []
    for (const node of nodesByLevel.get(keep.parentId)!) {
      if (node.type === keep.type && (!selected.has(node.id) || node.id === keepId))
        walls.push(node.id === keepId ? merged : node)
    }
    const after = buildJoinedWallPlans(walls)
    footprint = after.get(keepId)
    const outline = footprint?.outer
    if (outline && getSimpleRingWinding(outline) !== 1) return invalid('合并后的墙面轮廓无效')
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
    deletionIds,
    footprint,
    relation,
  }
}
