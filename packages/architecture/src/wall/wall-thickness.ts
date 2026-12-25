/** 固定墙轴对称调厚，开口、闭环、分支与共墙按正式墙段复核接角和占用 */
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
  wallJunctionTolerance,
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

/** 从 wall 的正式接缝识别相邻闭环，snapshot 按 ID 取原墙，context 提供接角与挂载关系 */
function sharedThicknessGroup(
  wall: WallNode,
  snapshot: SceneSnapshot,
  context: ReturnType<typeof getFloorContext>,
) {
  const { footprints, nodesByLevel } = context
  const original: WallFootprint | undefined = footprints.get(wall.id)
  const direct = original?.joinedWallIds
  if (!direct || direct.size < 2) return

  /* 只在准备时沿接缝走访，调厚只影响主墙与直接相接的墙，不能套用推墙的整轴联动 */
  const component = new Set([wall.id])
  const joints = new Map<string, FloorPlanPoint[]>()
  const neighbors: WallNode[] = []
  const fixed: WallNode[] = []
  const ends: WallNode[] = []
  for (const id of component) {
    const node = snapshot.nodes[id] as WallNode
    const plan: WallFootprint | undefined = footprints.get(id)
    const links = plan?.joinedWallIds
    if (
      !links ||
      plan.continuations ||
      node.height !== wall.height ||
      node.curveOffset ||
      nodesByLevel.get(id)?.length ||
      !hasFullFaces(node, plan, true)
    )
      return
    for (const other of links) component.add(other)
    if (id === wall.id || direct.has(id)) {
      /* 墙身临时交点、异高接墙不能被当成独立的共墙区间 */
      const relation = getWallIndependence(node, nodesByLevel, footprints)
      if (
        relation.connectedWallIds.some(/** other 必须已在正式接缝内 */ (other) => !links.has(other))
      )
        return
      /* 两端各一面邻墙时，侧栏按主墙起终点标注，不能依赖绘制顺序 */
      if (id !== wall.id) {
        if (String(node.start) === String(wall.start) || String(node.end) === String(wall.start))
          neighbors.unshift(node)
        else neighbors.push(node)
      }
    } else {
      fixed.push(node)
      if ([...links].some(/** 仅补齐直接邻墙远端的收口 */ (other) => direct.has(other)))
        ends.push(node)
    }
    const normal = getWallGeometry(node)!.normal
    for (const point of [node.start, node.end]) {
      const key = String(point)
      const axes = joints.get(key) ?? []
      axes.push(normal)
      joints.set(key, axes)
    }
  }
  /* 闭环没有自由端，三臂、四臂只能属于两条轴。共线容差与接角器一致 */
  let branched = false
  for (const axes of joints.values()) {
    if (axes.length === 2) continue
    if (axes.length < 3 || axes.length > 4) return
    const [x, z] = axes[0]!
    const cross = axes.filter(/** 排除与首臂平行的墙 */ ([a, b]) => Math.abs(x * b - z * a) > 1e-10)
    if (cross.length > 2 || axes.length - cross.length > 2) return
    const [a, b] = cross[0]!
    if (cross.some(/** 其余墙须平行于第二轴 */ ([u, v]) => Math.abs(a * v - b * u) > 1e-10)) return
    branched = true
  }
  if (branched) return { neighbors, fixed, ends, branch: false }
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
  const simple = thicknessGroup(wall, context)
  const shared = simple ? undefined : sharedThicknessGroup(wall, snapshot, context)
  const prepared = simple ?? shared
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
  const ends = shared?.ends ?? (fixed.length > 2 ? [fixed[0]!, fixed.at(-1)!] : fixed)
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
      if (shared) {
        const original: WallFootprint | undefined = context.footprints.get(node.id)
        const ids = original!.joinedWallIds!
        if (
          ids.size !== plan?.joinedWallIds?.size ||
          [...ids].some(/** 过厚时一端可能失去整组接角 */ (id) => !plan.joinedWallIds!.has(id))
        )
          return { status: 'invalid', reason: '墙厚过大，无法保留共墙接缝，请回拖' }
      }
      if (
        !plan ||
        (!branch && (!hasFullFaces(node, plan, !!shared) || getSimpleRingWinding(plan.outer) !== 1))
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
        if (fixedIds.has(nodeId)) {
          /* 先排除远处固定墙，包围盒边界须保留接点容差，避免放过刚好贴合的凹口 */
          if (
            bounds.x[1] + wallJunctionTolerance < other.x[0] ||
            other.x[1] + wallJunctionTolerance < bounds.x[0] ||
            bounds.z[1] + wallJunctionTolerance < other.z[0] ||
            other.z[1] + wallJunctionTolerance < bounds.z[0]
          )
            continue
          if (
            !plan.joinedWallIds?.has(nodeId) &&
            wallOutlinesTouch(plan.outer, other.footprint!.outer)
          )
            return { status: 'invalid', reason: '调厚后非相邻墙面接触，无法保留凹口或通道净空' }
        }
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
    if (Number.isFinite(change) && Math.abs(change) <= roundoff)
      return { status: 'unchanged' as const }
    return validateThickness(thickness, roundoff)
  }

  /** thickness 是目标墙厚（米），roundoff 仅用于手柄投影，数值输入不经过位移反算或吸附 */
  function validateThickness(thickness: number, roundoff = 0): ThicknessResult {
    if (thickness === wall.thickness) return { status: 'unchanged' }
    if (!Number.isFinite(thickness) || thickness <= roundoff)
      return { status: 'invalid' as const, reason: '墙厚必须是大于零的有限数值' }
    /* 三维墙面按单精度半厚生成顶点，只校验可表示范围，正式尺寸保留输入精度 */
    const half = Math.fround(thickness / 2)
    if (!Number.isFinite(half) || half === 0)
      return { status: 'invalid', reason: '墙厚超出三维可显示范围' }

    /* 墙轴不动时，加厚也可能让端盖与弧墙形成偏心续接 */
    const candidate = { ...wall, thickness }
    return 'checkJunction' in edit
      ? edit.checkJunction(edit.check(candidate), '调厚')
      : edit.check(candidate)
  }

  return {
    status: 'ready' as const,
    validate,
    /** value 为直墙输入框中的原始数值，弧墙保留已有手柄 */
    validateValue: wall.curveOffset ? undefined : (value: number) => validateThickness(value),
    neighbors: 'neighbors' in edit ? edit.neighbors : undefined,
  }
}
