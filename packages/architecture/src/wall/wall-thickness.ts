/** 固定直墙轴线或弧墙中心弧对称调厚，按正式墙段复核接角和占用 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  cornerTurn,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getFloorContext,
  getFloorPlacementObstacles,
  type NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { getRoomWallEdit } from '../room/room-wall-edit.js'
import type { RoomMeasurement } from '../room/validate-room-document.js'
import { hasUnjoinedCurveContact, wallDefinition } from './definition.js'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import { getWallBranch, hasBranchJoin, hasBranchOutline } from './wall-branch-move.js'
import { getWallCurveFootprint } from './wall-curve.js'
import { curveScope, prepareWallEdit, type WallEditResult } from './wall-edit.js'
import {
  getWallCorner,
  getWallIndependence,
  touchesCurveEnd,
  wallJunctionTolerance,
  wallOutlinesTouch,
} from './wall-junctions.js'
import { hasFullFaces } from './wall-move.js'
import { includeTriangleSides, inspectConnections } from './wall-network.js'

type ThicknessResult = WallEditResult & {
  footprints?: ReadonlyMap<string, WallFootprint>
  roomArea?: number
  roomMeasurements?: ReadonlyMap<string, RoomMeasurement>
}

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
  if (original.arcSectionEnd || wall.arcSectionEnd) {
    const corner = getWallCorner(wall, nodesByLevel, footprints, 'network', true)
    if (corner?.section) return {
      neighbors: corner.links.map(/** 两面同端邻墙只更新接缝 */ (link) => link.neighbor),
      fixed: corner.section.fixed, branch: false, section: corner.section,
    }
  }
  const corner = getWallCorner(
    wall,
    nodesByLevel,
    footprints,
    original.curveWallId ? 'network' : 'straight',
  )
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
  /* 外凸弧墙只改两臂近端，远端须带齐短臂 T 点的两面墙和长臂的续墙 */
  if (corner.step) {
    if (!wall.curveOffset) return
    return {
      neighbors: corner.links.map(/** 按原墙两端取直臂 */ (link) => link.neighbor),
      fixed: corner.step.fixed, ends: corner.step.fixed, branch: false,
    }
  }
  if (corner.branched) return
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
      (!plan?.arcBand && !hasFullFaces(node, plan))
    )
      return
  }
  return { neighbors, fixed, branch: false }
}

/** 从 wall 的正式接缝识别分支和相邻闭环，snapshot 按 ID 取原墙，context 提供接角与挂载关系 */
function sharedThicknessGroup(
  wall: WallNode,
  snapshot: SceneSnapshot,
  context: ReturnType<typeof getFloorContext>,
) {
  const { footprints, nodesByLevel } = context
  const original: WallFootprint | undefined = footprints.get(wall.id)
  const direct = original?.joinedWallIds
  if (!original || !direct?.size) return

  /* 主墙和直接邻墙复核接角，分段三角形还要刷新整圈的内缩分界 */
  const scope = new Set([wall.id, ...direct])
  includeTriangleSides(nodesByLevel.get(wall.parentId)!, scope)
  const component = new Set([wall.id])
  const joints = new Map<string, FloorPlanPoint[]>()
  const arcEnds = new Set<string>()
  const neighbors: WallNode[] = []
  const fixed: WallNode[] = []
  const ends: WallNode[] = []
  let branched = false
  for (const id of component) {
    const node = snapshot.nodes[id] as WallNode
    const plan: WallFootprint | undefined = footprints.get(id)
    const links = plan?.joinedWallIds
    /* 固定远边只提供接角与占用，不能因下方外墙带弧而禁用上方直墙调厚 */
    const affected = scope.has(id)
    if (
      !links ||
      plan.continuations ||
      node.height !== wall.height ||
      (affected && node.curveOffset && (node !== wall || (direct.size < 4 && original.curveBridgeId !== wall.id))) ||
      nodesByLevel.get(id)?.length ||
      (!plan.arcBand && !hasFullFaces(node, plan, plan.sideEdges?.length))
    )
      return
    /* 整条贯通墙每个区间各有两条纵边，正式端点表中没有墙身接点 */
    branched ||= (plan.sideEdges?.length ?? 0) > 2
    for (const other of links) component.add(other)
    if (affected) {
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
      if ([...links].some(/** 补齐预览范围外端的收口 */ (other) => scope.has(other)))
        ends.push(node)
    }
    const normal = getWallGeometry(node)!.normal
    for (const point of [node.start, node.end]) {
      const key = String(point)
      if (plan.arcBand) arcEnds.add(key)
      const axes = joints.get(key) ?? []
      axes.push(normal)
      joints.set(key, axes)
    }
  }
  /* 调厚不移动轴端，分支远端可以自由。三臂、四臂仍核对贯通关系 */
  for (const [key, axes] of joints) {
    if (axes.length <= 2) continue
    if (axes.length > 4) return
    /* 固定弧段拖角后弦向会改变，三墙接缝由真实弧端校验，不能再按两条直轴判定 */
    if (axes.length === 3 && arcEnds.has(key)) {
      branched = true
      continue
    }
    const [x, z] = axes[0]!
    const cross = axes.filter(/** 排除与首臂平行的墙 */ ([a, b]) => Math.abs(x * b - z * a) > 1e-10)
    if (cross.length > 2 || axes.length - cross.length > 2) return
    const [a, b] = cross[0]!
    if (cross.some(/** 其余墙须平行于第二轴 */ ([u, v]) => Math.abs(a * v - b * u) > 1e-10)) return
    branched = true
  }
  /* 若邻墙远端接在弧上，重建时必须带齐原闭环，否则会丢失 T 接分界 */
  if (branched)
    return {
      neighbors,
      fixed,
      ends: ends.some(/** side 需要完整的弧墙组 */ (side) => side.curveOffset) ? fixed : ends,
      branch: false,
    }
}

/** a、b 为两墙或障碍的占用范围。先排除远处构件，保留接点容差内的贴合检查 */
function separatedInPlan(
  a: ReturnType<typeof getAxisAlignedBounds>,
  b: ReturnType<typeof getAxisAlignedBounds>,
) {
  return (
    a.x[1] + wallJunctionTolerance < b.x[0] ||
    b.x[1] + wallJunctionTolerance < a.x[0] ||
    a.z[1] + wallJunctionTolerance < b.z[0] ||
    b.z[1] + wallJunctionTolerance < a.z[0]
  )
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
  const originalPlan: WallFootprint | undefined = context.footprints.get(wallId)
  /* 直墙分段异厚后不再具备等厚合并标识，仍可由双臂贯通点确认原接缝并恢复厚度 */
  const adjacent = [...(originalPlan?.joinedWallIds ?? [])]
  const part = !wall.curveOffset && adjacent.length <= 2
    ? inspectConnections(context.nodesByLevel.get(wall.parentId)!, wallId)?.parts[0] : undefined
  const straight = part && [part.start, part.end].some(/** 直通两侧都必须是正式端点 */ (joint) =>
    joint.arms.length === 2 && joint.through.length && joint.arms.every(/** arm 按原轴向判定 */ (arm) =>
      !arm.curved && arm.at !== 'body'))
  const chain = straight || adjacent.some(/** id 为同一接点的邻弧或另一端接弧的直臂 */ (id) =>
    (context.footprints.get(id) as WallFootprint | undefined)?.curveWallId,
  ) ? curveScope(wall, snapshot, context) : undefined
  const simple = chain ? undefined : thicknessGroup(wall, context)
  const shared = simple || chain ? undefined : sharedThicknessGroup(wall, snapshot, context)
  const prepared = chain ? { ...chain, branch: false } : simple ?? shared
  if (!prepared) {
    if (context.nodesByLevel.get(wallId)?.length) return
    return {
      status: 'invalid' as const,
      reason: '连接墙无法确定完整的调厚接缝，请检查分支、墙高和挂载',
    }
  }
  const { neighbors, fixed, branch } = prepared
  const curveWallId = originalPlan?.curveWallId
  const group = [wall, ...neighbors]
  const ids = new Set(group.map(/** 排除整组旧墙带，避免新旧接缝互撞 */ (node) => node.id))
  /* 固定链只取与两臂远端相接的墙参与收口，其余边沿用正式轮廓检查净空 */
  const fixedIds = new Set(fixed.map(/** side 保留正式占用 */ (side) => side.id))
  const ends = chain?.fixed ?? simple?.section?.fixed ?? simple?.ends ?? shared?.ends ?? (fixed.length > 2 ? [fixed[0]!, fixed.at(-1)!] : fixed)
  let obstacles: ReturnType<typeof getFloorPlacementObstacles> | undefined

  /** candidate 只替换主墙厚度，邻墙原节点参与收口，首次实际拖动时才收集同层障碍 */
  function check(candidate: WallNode): ThicknessResult {
    const arcSectionEnd = simple?.section?.endpoint ?? chain?.sectionEnd
    if (arcSectionEnd) candidate = { ...candidate, arcSectionEnd }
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
      /* 弧墙组任一角求解失败时仍可能留下平端弧带或局部直墙接缝，不能把它们当作完整候选 */
      if (!chain && curveWallId && plan?.curveWallId !== curveWallId)
        return { status: 'invalid', reason: '当前厚度无法保留弧墙接角或净空' }
      const original: WallFootprint | undefined = context.footprints.get(node.id)
      if (shared || chain) {
        const ids = original!.joinedWallIds!
        if (
          ids.size !== plan?.joinedWallIds?.size ||
          [...ids].some(/** 过厚时一端可能失去整组接角 */ (id) => !plan.joinedWallIds!.has(id))
        )
          return { status: 'invalid', reason: '墙厚过大，无法保留共墙接缝，请回拖' }
      }
      if (
        !plan ||
        (!branch &&
          !plan.arcBand &&
          (!hasFullFaces(node, plan, original?.sideEdges?.length) || !hasBranchOutline(plan)))
      )
        return { status: 'invalid', reason: '墙面净长不足，无法保持完整接角' }
      const volume = wallDefinition.getFloorPlacementVolume(node, plan)!
      const bounds = getAxisAlignedBounds(volume)
      /* 与弧墙文档校验一致，墙间穿插按平面检查，其他构件仍按实际高度检查 */
      const planar = curveWallId ? { ...bounds, y: [0, 1] as const } : bounds
      for (const other of occupied) {
        if (separatedInPlan(bounds, other.bounds)) continue
        if (
          (!plan.joinedWallIds?.has(other.id) && wallOutlinesTouch(plan.outer, other.plan.outer)) ||
          overlapsFloorVolumes(planar, other.planar)
        )
          return { status: 'invalid', reason: '调厚后墙体相交或净空不足' }
      }
      occupied.push({ id: node.id, plan, bounds, planar, volume })
    }
    const preview = { candidate, footprints: plans, volume: occupied[0]!.volume }
    obstacles ??= getFloorPlacementObstacles(snapshot, registry, wall.parentId, ids)
    for (const { id, plan, bounds } of occupied) {
      let nominal: ReturnType<typeof getWallCurveFootprint>
      for (const { nodeId, bounds: other, approximate } of obstacles) {
        if (separatedInPlan(bounds, other)) continue
        if (
          fixedIds.has(nodeId) &&
          !plan.joinedWallIds?.has(nodeId) &&
          wallOutlinesTouch(plan.outer, other.footprint!.outer)
        )
          return { status: 'invalid', reason: '调厚后非相邻墙面接触，无法保留凹口或通道净空' }
        const peer = snapshot.nodes[nodeId]
        const arc = (plan.arcBand || other.footprint?.arcBand) && peer?.type === wall.type
        let contact = false
        if (arc && id === wall.id && !plan.joinedWallIds?.has(nodeId)) {
          if (plan.arcBand) {
            nominal ??= getWallCurveFootprint(candidate)
            contact = hasUnjoinedCurveContact(candidate, nominal!, bounds, peer as WallNode, other)
          } else
            contact = touchesCurveEnd(candidate, getWallCurveFootprint(peer as WallNode)!.outer)
        }
        if (
          arc
            ? contact || overlapsFloorVolumes({ ...bounds, y: [0, 1] }, { ...other, y: [0, 1] })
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
    const result = 'checkJunction' in edit
      ? edit.checkJunction(edit.check(candidate), '调厚')
      : edit.check(candidate)
    if (result.status !== 'clear') return result
    const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
    const change = getRoomWallEdit(nodesByLevel.get(wall.parentId)!)?.update([candidate], footprints)
    if (change?.reason) return { status: 'invalid', reason: change.reason }
    return change ? { ...result, roomArea: change.roomArea, roomMeasurements: change.roomMeasurements } : result
  }

  return {
    status: 'ready' as const,
    validate,
    /** value 为输入框中的米制目标厚度，与手柄共用接角和占用检查 */
    validateValue: (value: number) => validateThickness(value),
    neighbors: 'neighbors' in edit ? edit.neighbors : undefined,
  }
}
