/** 固定墙轴对称调厚，独立墙与开口直墙共用位移计算，连接墙整组复核接角和占用 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import {
  cornerTurn,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getFloorContext,
  getFloorPlacementObstacles,
  getSimpleRingWinding,
  type NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { wallDefinition } from './definition.js'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import { prepareWallEdit, type WallEditResult } from './wall-edit.js'
import { getWallCorner, touchesCurveEnd, wallOutlinesTouch } from './wall-junctions.js'
import { hasFullFaces } from './wall-move.js'

type ThicknessResult = WallEditResult & { footprints?: ReadonlyMap<string, WallFootprint> }

/** wallId 指向正式墙，snapshot 和 registry 用于识别单端 L 接或两臂同侧且远端自由的 U 形 */
function prepareConnectedThickness(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== wallDefinition.type) return
  const wall = source as WallNode
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  /* 沿用接角器的共线容差，按正式接缝排除续段和远端仍有接墙的闭环，避免遍历整圈 */
  const original: WallFootprint | undefined = footprints.get(wall.id)
  if (!original?.joinedWallIds || original.continuations) return
  for (const id of original.joinedWallIds) {
    const side: WallFootprint | undefined = footprints.get(id)
    if (side?.joinedWallIds?.size !== 1) return
  }
  const corner = getWallCorner(wall, nodesByLevel, footprints)
  if (!corner) return
  const neighbors: WallNode[] = []
  let turn = 0
  for (const { neighbor, fixed, farIds } of corner.links) {
    const side = cornerTurn(wall.start, wall.end, fixed)
    if (
      farIds.length ||
      !original.joinedWallIds.has(neighbor.id) ||
      !side ||
      (turn && side !== turn)
    )
      return
    turn = side
    neighbors.push(neighbor)
  }
  const group = [wall, ...neighbors]
  if (
    group.some(
      /** 原接角必须完整，不能把已截短的墙面当作抓取面 */ (node) =>
        !hasFullFaces(node, footprints.get(node.id)),
    )
  )
    return
  const ids = new Set(group.map(/** 排除整组旧墙带，避免新旧接缝互撞 */ (node) => node.id))
  let obstacles: ReturnType<typeof getFloorPlacementObstacles> | undefined

  /** candidate 只替换主墙厚度，邻墙原节点参与收口，首次实际拖动时才收集同层障碍 */
  function check(candidate: WallNode): ThicknessResult {
    const local = [candidate, ...neighbors]
    const plans = buildJoinedWallPlans(local)
    const occupied = []
    for (const node of local) {
      const plan = plans.get(node.id)
      if (!plan || !hasFullFaces(node, plan) || getSimpleRingWinding(plan.outer) !== 1)
        return { status: 'invalid', reason: '墙面净长不足，无法保持完整接角' }
      const volume = wallDefinition.getFloorPlacementVolume(node, plan)!
      const bounds = getAxisAlignedBounds(volume)
      for (const other of occupied) {
        if (
          (!plan.joinedWallIds?.has(other.id) && wallOutlinesTouch(plan.outer, other.plan.outer)) ||
          overlapsFloorVolumes(bounds, other.bounds)
        )
          return { status: 'invalid', reason: '调厚后墙体相交或净空不足' }
      }
      occupied.push({ id: node.id, plan, bounds, volume })
    }
    const preview = { candidate, footprints: plans, volume: occupied[0]!.volume }
    obstacles ??= getFloorPlacementObstacles(snapshot, registry, wall.parentId, ids)
    for (const { id, bounds } of occupied) {
      for (const { nodeId, bounds: other, approximate } of obstacles) {
        const arc = other.footprint?.arcBand && snapshot.nodes[nodeId]?.type === wall.type
        if (
          arc
            ? (id === wall.id && touchesCurveEnd(candidate, other.footprint!.outer)) ||
              overlapsFloorVolumes({ ...bounds, y: [0, 1] }, { ...other, y: [0, 1] })
            : overlapsFloorVolumes(bounds, other)
        )
          return { ...preview, status: 'conflict', nodeId, approximate: !!approximate }
      }
    }
    return { ...preview, status: 'clear' }
  }
  return { status: 'ready' as const, wall, normal: getWallGeometry(wall)!.normal, neighbors, check }
}

/**
 * wallId 指向 snapshot 内的正式原墙，registry 与该快照共用
 * 同一快照只准备一次墙轴与连接关系，换快照后需重新创建校验器
 */
export function createWallThicknessValidator(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const independent = prepareWallEdit(wallId, snapshot, registry)
  const prepared =
    independent.status === 'ready'
      ? independent
      : (prepareConnectedThickness(wallId, snapshot, registry) ?? independent)
  if (prepared.status !== 'ready') return prepared
  const edit = prepared
  const {
    wall,
    normal: [nx, nz],
  } = edit

  /** face 为抓取面，delta 为自按下起在楼层局部 XZ 的总位移，沿 A 面法向为正 */
  function validate(face: 'A' | 'B', delta: FloorPlanPoint): ThicknessResult {
    const x = delta[0] * nx
    const z = delta[1] * nz
    const change = (face === 'A' ? 2 : -2) * (x + z)
    const thickness = wall.thickness + change
    /* 轴向墙直接取坐标分量，斜墙才需吸收两项投影相消及内收至中心线的舍入误差 */
    const roundoff =
      nx === 0 || nz === 0 ? 0 : 4 * Number.EPSILON * Math.max(Math.abs(x), Math.abs(z))
    if (thickness === wall.thickness || (Number.isFinite(change) && Math.abs(change) <= roundoff))
      return { status: 'unchanged' as const }
    if (!Number.isFinite(thickness) || thickness <= roundoff)
      return { status: 'invalid' as const, reason: '墙厚必须是大于零的有限数值' }

    /* 墙轴不动时，加厚也可能让端盖与弧墙形成偏心续接 */
    const candidate = { ...wall, thickness }
    return 'checkJunction' in edit
      ? edit.checkJunction(edit.check(candidate), '调厚')
      : edit.check(candidate)
  }

  return {
    status: 'ready' as const,
    validate,
    neighbors: 'neighbors' in edit ? edit.neighbors : undefined,
  }
}
