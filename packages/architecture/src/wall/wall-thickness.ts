/** 固定墙轴对称调厚，开口、闭环和分支直墙整组复核接角和占用 */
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
import { getWallBranch, hasBranchJoin, hasBranchOutline } from './wall-branch-move.js'
import { prepareWallEdit, type WallEditResult } from './wall-edit.js'
import {
  getWallCorner,
  getWallIndependence,
  touchesCurveEnd,
  wallOutlinesTouch,
} from './wall-junctions.js'
import { hasFullFaces } from './wall-move.js'

type ThicknessResult = WallEditResult & { footprints?: ReadonlyMap<string, WallFootprint> }

/** wall 是对角线，ids 取自正式接缝，context 提供同层关系。两端必须分别连到同一对异侧顶点 */
function diagonalNeighbors(
  wall: WallNode,
  ids: ReadonlySet<string>,
  context: ReturnType<typeof getFloorContext>,
) {
  const { nodesByLevel, footprints } = context
  const neighbors = (nodesByLevel.get(wall.parentId) ?? []).filter(
    /** id 只来自对角线的接角轮廓 */ (node): node is WallNode => ids.has(node.id),
  )
  const vertices = new Map<number, string>()
  const arms = new Set<string>()
  const start = String(wall.start)
  const end = String(wall.end)
  for (const node of [wall, ...neighbors]) {
    const relation = getWallIndependence(node, nodesByLevel, footprints)
    if (
      node.height !== wall.height ||
      node.curveOffset ||
      relation.hasAttachments ||
      relation.connectedWallIds.length !== (node === wall ? 4 : 3)
    )
      return
    if (node === wall) continue
    const from = String(node.start)
    const to = String(node.end)
    const joint = from === start || from === end ? from : to
    if (joint !== start && joint !== end) return
    const far = joint === from ? node.end : node.start
    const side = cornerTurn(wall.start, wall.end, far)
    if (!side || (vertices.has(side) && vertices.get(side) !== String(far))) return
    vertices.set(side, String(far))
    arms.add(`${joint}:${side}`)
  }
  if (arms.size === 4) return neighbors
}

/** wall 和 context 来自同一快照，只识别接角范围，不套用推墙的位移限制 */
function thicknessGroup(wall: WallNode, context: ReturnType<typeof getFloorContext>) {
  const { nodesByLevel, footprints } = context
  const original: WallFootprint | undefined = footprints.get(wall.id)
  if (!original?.joinedWallIds) return
  const corner = getWallCorner(wall, nodesByLevel, footprints)
  if (!corner) {
    if (original.joinedWallIds.size === 4) {
      const neighbors = diagonalNeighbors(wall, original.joinedWallIds, context)
      if (neighbors) return { neighbors, fixed: [], branch: false }
      return
    }
    const branch = getWallBranch(wall, nodesByLevel, footprints)
    if (branch.status === 'ready') return { neighbors: branch.neighbors, fixed: [], branch: true }
    return
  }
  if (corner.step || corner.branched) return
  /* getWallCorner 已核对整圈，三角形的两臂直接互接，凹角允许两臂分居主墙两侧 */
  const closed = corner.links[0]!.farIds.length === 1
  const neighbors: WallNode[] = []
  let turn = 0
  for (const { neighbor, fixed } of corner.links) {
    const side = cornerTurn(wall.start, wall.end, fixed)
    if (!original.joinedWallIds.has(neighbor.id) || !side || (!closed && turn && side !== turn))
      return
    turn = side
    neighbors.push(neighbor)
  }
  const fixed = corner.chain ?? (corner.opposite ? [corner.opposite] : [])
  /* 只在准备时复核整圈，不能把截短的墙面或接角器判定的共线续段当成普通墙角 */
  for (const node of [wall, ...neighbors, ...fixed]) {
    const plan: WallFootprint | undefined = footprints.get(node.id)
    if (
      plan?.continuations ||
      (closed && plan?.joinedWallIds?.size !== 2) ||
      !hasFullFaces(node, plan)
    )
      return
  }
  return { neighbors, fixed, branch: false }
}

/** wallId 指向主墙，snapshot 与 registry 提供该次手势共用的楼层占用 */
function prepareConnectedThickness(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== wallDefinition.type) return
  const wall = source as WallNode
  const context = getFloorContext(snapshot, registry)
  const prepared = thicknessGroup(wall, context)
  if (!prepared) {
    if (context.nodesByLevel.get(wallId)?.length) return
    return {
      status: 'invalid' as const,
      reason: '连接墙无法确定完整的调厚接缝，请检查分支、墙高和挂载',
    }
  }
  const { neighbors, fixed, branch } = prepared
  const group = [wall, ...neighbors]
  const ids = new Set(group.map(/** 排除整组旧墙带，避免新旧接缝互撞 */ (node) => node.id))
  /* 固定链只取与两臂远端相接的墙参与收口，其余边沿用正式轮廓检查净空 */
  const fixedIds = new Set(fixed.map(/** side 保留正式占用 */ (side) => side.id))
  const ends = fixed.length > 2 ? [fixed[0]!, fixed.at(-1)!] : fixed
  let obstacles: ReturnType<typeof getFloorPlacementObstacles> | undefined

  /** candidate 只替换主墙厚度，邻墙原节点参与收口，首次实际拖动时才收集同层障碍 */
  function check(candidate: WallNode): ThicknessResult {
    const local = [candidate, ...neighbors]
    const plans = buildJoinedWallPlans([...local, ...ends])
    /* 局部计算可能不含固定墙的另一端，不把它的临时轮廓交给视口 */
    for (const side of ends) plans.delete(side.id)
    const occupied = []
    for (const node of local) {
      const plan = plans.get(node.id)
      /* 临时贯通墙的两臂在 X 点只共用一个顶点，按臂验环并核对每个原 ID */
      if (branch && (!plan || !hasBranchJoin(node, local, plan) || !hasBranchOutline(plan)))
        return { status: 'invalid', reason: '调厚后分支墙段过短或接缝不完整，请回拖' }
      if (
        !plan ||
        (!branch && (!hasFullFaces(node, plan) || getSimpleRingWinding(plan.outer) !== 1))
      )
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
    for (const { id, plan, bounds } of occupied) {
      for (const { nodeId, bounds: other, approximate } of obstacles) {
        /* 同一闭环的非邻边即使仅贴合也会封死通道，普通构件仍按占用容差判定 */
        if (
          fixedIds.has(nodeId) &&
          !plan.joinedWallIds?.has(nodeId) &&
          wallOutlinesTouch(plan.outer, other.footprint!.outer)
        )
          return { status: 'invalid', reason: '调厚后非相邻墙面接触，无法保留凹口或通道净空' }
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
