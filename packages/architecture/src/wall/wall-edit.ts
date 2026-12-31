/** 复用独立墙的编辑与占用检查，生成连接墙固定端弯曲候选 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  CONTACT_TOLERANCE,
  checkFloorPlacement,
  createSegmentRangeQuery,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getFloorContext,
  getFloorPlacementObstacles,
  type NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { getLevelHeight, type LevelNode, LevelNodeSchema } from '@gl/nodes'
import { prepareRoomAdditions } from '../room/room-creation.js'
import { getRoomWallEdit } from '../room/room-wall-edit.js'
import type { RoomMeasurement } from '../room/validate-room-document.js'
import { type RoomNode, RoomNodeSchema } from '../room/schema.js'
import { createWallNode } from './create.js'
import { checkCurveNeighbors, hasUnjoinedCurveContact, wallDefinition } from './definition.js'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans, joinConnectedCurve, type WallFootprint } from './joins.js'
import { createWallPolygonChanges, createWallPolygonValidator } from './polygon-wall-network.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { buildWallCurveFootprint, getWallCurveFootprint, getWallCurveGeometry, getWallCurveOffset, projectToWallCurve } from './wall-curve.js'
import { getWallCurveCorner, getWallIndependence, touchesCurveEnd, wallJunctionTolerance, wallOutlinesTouch } from './wall-junctions.js'
import { createStraightSweep, createWallDragLimit } from './wall-limit.js'
import { hasFullFaces } from './wall-move.js'
import { includeTriangleSides, inspectConnections, isOpenContinuation } from './wall-network.js'

type WallPlacement = Exclude<FloorPlacementResult, { status: 'unsupported' }> & {
  candidate: WallNode
  footprints?: ReadonlyMap<string, WallFootprint>
  roomArea?: number
  roomReplacements?: RoomNode[]
  roomMeasurements?: ReadonlyMap<string, RoomMeasurement>
  createRoom?: () => RoomNode
  hosts?: ReadonlySet<string>
}

/** 墙体编辑还允许无变化或生成候选前的几何错误 */
export type WallEditResult =
  | WallPlacement
  | { status: 'unchanged' }
  | { status: 'invalid'; reason: string }

/** wallId 指定 snapshot 中的原墙，registry 提供楼层查询，curve 表示直墙也可能生成弧形候选 */
export function prepareWallEdit(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  curve = false,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== WallNodeSchema.shape.type.value)
    return { status: 'invalid' as const, reason: '未找到目标墙体' }

  /* 正式快照已经通过节点校验，直接沿用原墙端点和扩展字段 */
  const wall = source as WallNode
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  const geometry = getWallGeometry(wall)
  if (!geometry) return { status: 'invalid' as const, reason: '墙段尺寸无效' }
  const relation = getWallIndependence(wall, nodesByLevel, footprints)
  if (!relation.independent)
    return {
      status: 'invalid' as const,
      reason: relation.hasAttachments ? '挂载构件的墙暂不支持编辑' : '连接墙暂不支持独立编辑',
    }

  /* 只有极低墙会被三维高度容差排除，按快照提取需补做平面复核的同层弧带 */
  const planarArcs = new Map<string, ReturnType<typeof getAxisAlignedBounds>>()
  for (const node of nodesByLevel.get(wall.parentId) ?? []) {
    if (node.type !== wall.type || node.id === wallId) continue
    if (Math.min(wall.height, (node as WallNode).height) > CONTACT_TOLERANCE) continue
    const footprint = footprints.get(node.id)
    if (!curve && !wall.curveOffset && !footprint?.arcBand) continue
    const volume = registry.get(node.type)?.getFloorPlacementVolume?.(node, footprint)
    if (volume) planarArcs.set(node.id, { ...getAxisAlignedBounds(volume), y: [0, 1] })
  }

  /** candidate 继承原墙身份，alignmentMode 控制参考线和吸附，查询排除自身 */
  function check(candidate: WallNode, alignmentMode?: FloorAlignmentMode): WallPlacement {
    const placement = checkFloorPlacement(candidate, snapshot, registry, {
      movingNodeId: wallId,
      alignmentMode,
    })
    if (placement.status === 'unsupported')
      return { status: 'invalid', reason: '无法计算墙体占用范围', candidate }
    if (placement.status === 'clear' && planarArcs.size) {
      const bounds = { ...getAxisAlignedBounds(placement.volume), y: [0, 1] as const }
      for (const [nodeId, other] of planarArcs) {
        if (overlapsFloorVolumes(bounds, other))
          return { ...placement, status: 'conflict', nodeId, approximate: false, candidate }
      }
    }
    return { ...placement, candidate }
  }

  /** result 使用最终落点，action 用于提示共线相接等没有面积重叠的新接点 */
  function checkJunction(result: WallPlacement, action: string): WallPlacement {
    if (result.status !== 'clear' || result.candidate === wall) return result
    /* 弧墙沿最终占用轮廓检查端盖，不能把弦当成直墙接入墙网 */
    if (result.candidate.curveOffset && 'footprint' in result.volume) {
      for (const other of nodesByLevel.get(wall.parentId) ?? []) {
        if (other.type !== wall.type || other.id === wall.id) continue
        if (touchesCurveEnd(other as WallNode, result.volume.footprint.outer))
          return { ...result, status: 'invalid', reason: `${action}暂不支持形成新接点` }
      }
    } else if (!getWallIndependence(result.candidate, nodesByLevel, footprints).independent)
      return { ...result, status: 'invalid', reason: `${action}暂不支持形成新接点` }
    return result
  }

  return {
    status: 'ready' as const,
    wall,
    center: getWallCurveFootprint(wall)?.curve.midpoint ?? geometry.center,
    length: geometry.length,
    normal: geometry.normal,
    nodesByLevel,
    footprints,
    checkJunction,
    check,
  }
}

/** wall 固定端点改弯或调厚。context 和 snapshot 锁定接点与邻墙，避免取点时逐帧扫描整层重建墙网 */
export function curveScope(wall: WallNode, snapshot: SceneSnapshot, context: ReturnType<typeof getFloorContext>) {
  const { nodesByLevel, footprints } = context
  const floor = nodesByLevel.get(wall.parentId)!
  const original: WallFootprint | undefined = footprints.get(wall.id)
  const direct = original?.joinedWallIds
  const sectionEnd = original?.arcSectionEnd ?? wall.arcSectionEnd
  if (!direct?.size || (sectionEnd && direct.size <= 2)) return
  const parts = inspectConnections(floor, wall.id)?.parts
  /* 改弯会移动弦上的内部接点，必须先显式分段。接在其他墙身上的端点仍固定 */
  if (parts?.length !== 1) return
  for (const joint of [parts[0]!.start, parts[0]!.end]) {
    if (joint.arms.length > 4) return
    const peerArcs = joint.arms.filter(/** 共端的已有弧墙 */ (arm) => arm.wallId !== wall.id && arm.curved)
    if (peerArcs.length > 1 || (joint.arms.length === 4 && peerArcs.length)) return
    if (joint.arms.length === 3 && peerArcs.length && direct.size === 2) {
      const peer: WallFootprint | undefined = footprints.get(peerArcs[0]!.wallId)
      if (peer?.joinedWallIds?.size === 2) return
    }
  }
  const scope = new Set([wall.id, ...direct])
  includeTriangleSides(floor, scope)
  const component = new Set(scope)
  let complete = false
  let clipped = false
  for (const id of component) {
    const node = snapshot.nodes[id] as WallNode
    const plan: WallFootprint | undefined = footprints.get(id)
    if (!plan?.joinedWallIds) return
    if (scope.has(id)) {
      if (node.height !== wall.height || nodesByLevel.get(id)?.length ||
          (!plan.arcBand && !hasFullFaces(node, plan, plan.sideEdges?.length))) return
      const relation = getWallIndependence(node, nodesByLevel, footprints)
      if (relation.connectedWallIds.some(/** 两端原接缝均须等高、完整且无挂载 */ (other) =>
        !plan.joinedWallIds!.has(other) || snapshot.nodes[other]?.height !== wall.height || nodesByLevel.get(other)?.length)) return
    }
    complete ||= !!(node.curveOffset && node !== wall) || !!plan.continuations
    for (const other of plan.joinedWallIds) {
      if (component.has(other)) continue
      if (!scope.has(id) && isOpenContinuation(floor, id, plan, other)) clipped = true
      else component.add(other)
    }
  }
  /* 拉直后可能恢复分段三角形的整圈内缩，仍按原 ID 订阅 */
  if (wall.curveOffset) {
    const straight = Array.from(component, /** 临时还原弦，只派生需要重算的接角范围 */ (id) =>
      id === wall.id ? { ...wall, curveOffset: 0 } : snapshot.nodes[id] as WallNode)
    includeTriangleSides(straight, scope)
  }
  const local = complete ? component : new Set(scope)
  for (let i = 0; !complete && i < 2; i++) {
    for (const id of [...local]) {
      const plan: WallFootprint | undefined = footprints.get(id)
      for (const other of plan?.joinedWallIds ?? []) local.add(other)
    }
  }
  const neighbors: WallNode[] = []
  const fixed: WallNode[] = []
  for (const id of local) {
    if (id === wall.id) continue
    const node = snapshot.nodes[id] as WallNode
    if (scope.has(id)) neighbors.push(node)
    else fixed.push(node)
  }
  return { neighbors, fixed, direct, sectionEnd, complete: !clipped && local.size === component.size }
}

/**
 * 用 wallId 锁定主墙，按 snapshot 和 registry 一次识别接角和固定端
 * 邻墙沿用原节点，候选弧带尚未收口，不能用于正式提交
 */
export function prepareWallCornerCurve(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== WallNodeSchema.shape.type.value)
    return { status: 'invalid' as const, reason: '未找到目标墙体' }

  const wall = source as WallNode
  const context = getFloorContext(snapshot, registry)
  const { nodesByLevel, footprints } = context
  const original: WallFootprint | undefined = footprints.get(wall.id)
  const adjacentArc =
    !wall.curveOffset &&
    [...(original?.joinedWallIds ?? [])].some(
      /** id 必须对应真实弧带，不能沿空弦扩展编辑范围 */ (id) => footprints.get(id)?.arcBand,
    )
  const corner = getWallCurveCorner(
    wall,
    nodesByLevel,
    footprints,
    wall.curveOffset || adjacentArc ? 'network' : 'single',
  )
  const scope = corner.status === 'ready' ? undefined : curveScope(wall, snapshot, context)
  if (corner.status !== 'ready' && !scope) {
    if ((original?.sideEdges?.length ?? 0) > 2)
      return { status: 'invalid' as const, reason: '墙身有内部接点，请先在接点处分段再改弯' }
    return corner
  }
  const { links, opposite, step, tee, section, main } = corner.status === 'ready'
    ? corner : { links: [], main: getWallGeometry(wall)! }
  /* 普通直角接入时，邻墙内侧面必须在弦中点之前与偏移弧相交，沿用接角的半弧上限 */
  if (!wall.curveOffset && !step && !tee && !section && !adjacentArc &&
      links.some(/** 直邻墙半厚不能占满主墙半弦 */ ({ neighbor }) => neighbor.thickness >= main.length))
    return { status: 'invalid' as const, reason: '邻墙半厚已占满半弦，无法保留改弯接缝' }

  /** curveOffset 为有符号弓高，每次都从原弦计算，不吸附或截断精确输入 */
  function plan(curveOffset: number) {
    if (curveOffset === (wall.curveOffset ?? 0)) return { status: 'unchanged' as const }
    const footprint = buildWallCurveFootprint(wall, curveOffset)
    if (!footprint)
      return { status: 'invalid' as const, reason: '当前弓高和墙厚无法生成有效弧墙轮廓' }
    const arcSectionEnd = section?.endpoint ?? scope?.sectionEnd
    const candidate = { ...wall, curveOffset, ...(arcSectionEnd && { arcSectionEnd }) }
    return { status: 'candidate' as const, candidate, footprint }
  }

  const center = original?.arcBand?.midpoint ?? main.center
  return {
    status: 'ready' as const,
    wall,
    links,
    scope,
    opposite,
    step,
    tee,
    section,
    plan,
    center,
    length: main.length,
  }
}

/** edit 固定原墙与受影响邻墙，snapshot 和 registry 提供本轮障碍，接缝按同一批候选重算 */
function prepareConnectedCurve(
  edit: Extract<ReturnType<typeof prepareWallCornerCurve>, { status: 'ready' }>,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const { wall, links, opposite } = edit
  const { footprints: original, nodesByLevel } = getFloorContext(snapshot, registry)
  const neighbors = edit.scope?.neighbors ?? links.map(/** 只替换显示轮廓，端点和 ID 不变 */ ({ neighbor }) => neighbor)
  const ids = new Set([
    wall.id,
    ...neighbors.map(/** 邻墙与主墙同时排除旧轮廓 */ (node) => node.id),
  ])
  /* T 点的两臂互为邻墙，只补齐未参与编辑的远端节点 */
  const fixed =
    edit.scope?.fixed ?? edit.section?.fixed ?? edit.tee?.fixed ?? edit.step?.fixed ?? (opposite ? [opposite] : [])
  let obstacles: ReturnType<typeof getFloorPlacementObstacles> | undefined

  /** curveOffset 使用精确弓高，所有墙体按新接缝验证通过后才可交给宿主 */
  function check(curveOffset: number): WallEditResult {
    const draft = edit.plan(curveOffset)
    if (draft.status !== 'candidate') return draft
    const { candidate } = draft
    if (!WallNodeSchema.safeParse(candidate).success)
      return { status: 'invalid', reason: '弓高超出半弦、内弧退化或墙高不可显示' }
    const changed = [candidate, ...neighbors]
    /* 只复制受影响的几面墙，固定对墙和两臂远端沿用正式快照 */
    let footprints: Map<string, WallFootprint>
    if (curveOffset === 0) {
      /* 原弦在弯曲期间可能已经新增墙体，拉直不能静默接入第三面墙 */
      const relation = getWallIndependence(candidate, nodesByLevel, original)
      const direct = edit.scope?.direct ?? ids
      if (relation.connectedWallIds.some(/** id 必须为原邻墙 */ (id) => !direct.has(id)))
        return { status: 'invalid', reason: '拉直后会形成新接点' }
    }
    /* 外凸直墙首次改弯时重建局部接角，避免两臂沿用原直墙尖角的削角顶点 */
    if (edit.scope || curveOffset === 0 || edit.section || (edit.step && !wall.curveOffset)) {
      const group = [...changed, ...fixed] as WallNode[]
      footprints = buildJoinedWallPlans(group)
      if (edit.scope) {
        for (const node of changed) {
          const before: WallFootprint | undefined = original.get(node.id)
          const after = footprints.get(node.id)
          const expected = before!.joinedWallIds!
          if (!after || after.joinedWallIds?.size !== expected.size ||
              [...expected].some(/** 真实墙身接点和正式端点都不能消失 */ (id) => !after.joinedWallIds!.has(id)) ||
              (!after.arcBand && !hasFullFaces(node, after, before?.sideEdges?.length)))
            return { status: 'invalid', reason: '弓高无法保留原接缝或墙面净长' }
        }
        if (checkCurveNeighbors(changed, nodesByLevel, footprints))
          return { status: 'invalid', reason: '改弯后墙体相交或接角无解' }
      }
      if (edit.section && checkCurveNeighbors(group, nodesByLevel, footprints))
        return { status: 'invalid', reason: '子段接角无解或墙面穿插，请调整弓高' }
      /* 局部重建不一定包含固定墙的另一端，不向预览返回截断的远端轮廓 */
      if (!edit.scope?.complete)
        for (const side of fixed) footprints.set(side.id, original.get(side.id)!)
    } else {
      footprints = new Map([[wall.id, draft.footprint]])
      for (const side of fixed) footprints.set(side.id, original.get(side.id)!)
      for (const side of neighbors) footprints.set(side.id, original.get(side.id)!)
      joinConnectedCurve(candidate, edit, footprints)
    }
    const plan = footprints.get(wall.id)
    if (plan?.joinedWallIds?.size !== (edit.scope?.direct.size ?? neighbors.length))
      return { status: 'invalid', reason: '接角无解或净空不足，请减小弓高' }
    const volume = wallDefinition.getFloorPlacementVolume(candidate, plan)!
    const preview = { candidate, volume, footprints }
    const mainBounds = getAxisAlignedBounds(volume)
    obstacles ??= getFloorPlacementObstacles(snapshot, registry, wall.parentId, ids)
    for (const node of changed) {
      const outline = footprints.get(node.id)!
      const bounds =
        node === candidate
          ? mainBounds
          : getAxisAlignedBounds(wallDefinition.getFloorPlacementVolume(node, outline)!)
      /* 拖角形成斜接后，弧身可能再次穿过直邻墙，两面墙中任意一面带弧都要复查 */
      if (
        node !== candidate &&
        ((edit.scope && !plan.joinedWallIds.has(node.id) && wallOutlinesTouch(plan.outer, outline.outer)) ||
          overlapsFloorVolumes({ ...mainBounds, y: [0, 1] }, { ...bounds, y: [0, 1] }))
      )
        return { ...preview, status: 'conflict', nodeId: node.id, approximate: false }
      for (const { nodeId, bounds: other, approximate } of obstacles) {
        /* 远处墙不必创建平面占用副本，也无需计算端盖接触 */
        if (other.x[0] > bounds.x[1] || other.x[1] < bounds.x[0] ||
            other.z[0] > bounds.z[1] || other.z[1] < bounds.z[0]) continue
        const peer = snapshot.nodes[nodeId]
        const hit =
          peer?.type === wall.type
            ? (node === candidate &&
                !!curveOffset &&
                hasUnjoinedCurveContact(
                  candidate,
                  draft.footprint,
                  bounds,
                  peer as WallNode,
                  other,
                )) ||
              overlapsFloorVolumes({ ...bounds, y: [0, 1] }, { ...other, y: [0, 1] })
            : overlapsFloorVolumes(bounds, other)
        if (hit) return { ...preview, status: 'conflict', nodeId, approximate: !!approximate }
      }
    }
    return { ...preview, status: 'clear' }
  }
  return { neighbors, check }
}

/** wallId 固定原墙，snapshot 与 registry 负责排除自身并复核同层真实墙带 */
export function createWallCurveValidator(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const independent = prepareWallEdit(wallId, snapshot, registry, true)
  const edit =
    independent.status === 'ready'
      ? independent
      : prepareWallCornerCurve(wallId, snapshot, registry)
  if (edit.status !== 'ready') return edit
  const { wall, length } = edit
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  const floor = nodesByLevel.get(wall.parentId)!
  const rooms = getRoomWallEdit(floor)
  if (rooms && !rooms.owners.has(wallId) && rooms.intrusion(wall))
    return { status: 'invalid' as const, reason: '房间接入墙暂不支持改弯' }
  const connected = 'links' in edit ? prepareConnectedCurve(edit, snapshot, registry) : undefined
  const original = wall.curveOffset ?? 0
  const limit = length / 2
  const straightSnap = Math.min(0.03, Math.max(0.005, length * 0.005))

  /** offset 为有向弓高，只有指针执行近弦回直和半圆限制 */
  function snapOffset(offset: number) {
    if (Math.abs(offset) <= straightSnap) return 0
    return Math.max(-limit, Math.min(limit, offset))
  }

  /** distance 为相对原墙沿弦左法向的总位移，忽略纯切向投影尾差 */
  function offsetAtDistance(distance: number) {
    return Math.abs(distance) < 1e-6 ? original : snapOffset(original - distance)
  }

  /** point 是菜单取点的楼层坐标，沿有向弦法向投影后应用指针吸附范围 */
  function offsetAtPoint(point: FloorPlanPoint) {
    const offset = getWallCurveOffset(wall, point)
    if (offset === null) return NaN
    return Math.abs(original - offset) < 1e-6 ? original : snapOffset(offset)
  }

  /** curveOffset 是精确的有符号弓高，输入非法时不替用户选择另一个落点 */
  function validate(curveOffset: number): WallEditResult {
    if (curveOffset === original) return { status: 'unchanged' }
    if (independent.status !== 'ready') {
      const result = connected!.check(curveOffset)
      if (result.status !== 'clear' || !rooms) return result
      const change = rooms.update([result.candidate], footprints)
      if (change?.reason) return { status: 'invalid', reason: change.reason }
      return { ...result, ...change }
    }
    return independent.checkJunction(
      independent.check({ ...wall, curveOffset }),
      curveOffset ? '弯曲' : '拉直',
    )
  }
  const hasObstacles =
    (floor?.length ?? 0) > 1 + (connected?.neighbors.length ?? 0) ||
    connected?.neighbors.some(/** 弧形邻墙也可能在取点途中相穿 */ (side) => side.curveOffset)
  const limitOffset = createWallDragLimit(original, hasObstacles ? wall.thickness : Infinity, validate)

  /** offset 已按指针吸附，弧度取点可确认边界，精确输入仍直接使用 validate */
  function constrainOffset(offset: number): WallEditResult {
    if (!Number.isFinite(offset)) return { status: 'invalid', reason: '弓高无效' }
    const limited = limitOffset(offset)
    return limited.blocked?.status === 'invalid' && limited.result.status === 'unchanged'
      ? limited.blocked : limited.result
  }
  return {
    status: 'ready' as const,
    center: edit.center,
    neighbors: connected?.neighbors,
    offsetAtDistance,
    offsetAtPoint,
    constrainOffset,
    validate,
  }
}

/** wallId 绑定按下时的目标，snapshot 和 registry 决定同层墙网及碰撞范围 */
export function createWallMoveValidator(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const edit = prepareWallEdit(wallId, snapshot, registry)
  if (edit.status !== 'ready') return edit
  const { wall, center, normal, checkJunction, check, nodesByLevel, footprints } = edit
  const floor = nodesByLevel.get(wall.parentId)!
  const rooms = getRoomWallEdit(floor)
  const level = snapshot.nodes[wall.parentId] as LevelNode
  const canClose = !wall.curveOffset && registry.get(RoomNodeSchema.shape.type.value)
  let closure: ReturnType<typeof prepareClosure> | undefined

  /** 原件已由 prepareWallEdit 证明完全独立，取出后复用绘墙的接角与障碍校验 */
  function prepareClosure() {
    const others = floor.filter(/** 旧墙只参与最后的替换 */ (node) => node.id !== wall.id)
    const levels = (nodesByLevel.get(level.parentId) ?? []).filter(
      /** sibling 限定同栋的正式楼层 */ (sibling): sibling is LevelNode =>
        sibling.type === LevelNodeSchema.shape.type.value,
    )
    const height = getLevelHeight(level, levels)
    const ends = []
    for (const node of others) {
      if (node.type !== wall.type) continue
      const side = node as WallNode
      if (side.curveOffset || side.height !== height) continue
      for (const point of [side.start, side.end]) ends.push({ start: point, end: point })
    }
    const nearby = createSegmentRangeQuery(ends)
    /** point 为待接入的墙端，radius 是本次取点半径。只接到唯一真实端点 */
    function endpoint(point: FloorPlanPoint, radius: number) {
      let match
      for (const { start } of nearby({ start: point, end: point }, radius)) {
        if (Math.hypot(start[0] - point[0], start[1] - point[1]) > radius) continue
        if (match) return
        match = start
      }
      return match
    }
    let validateLine: ReturnType<typeof createWallPolygonValidator> | undefined
    let previous: ReturnType<typeof join> | undefined
    /** candidate 对应唯一一对墙端，复用绘墙判断，接角与净区取同一组墙 */
    function join(candidate: WallNode) {
      const relation = getWallIndependence(candidate, nodesByLevel, footprints)
      if (!relation.startConnected || !relation.endConnected || relation.connectedWallIds.length !== 2) return
      validateLine ??= createWallPolygonValidator(others, wall.parentId, {
        registry, height, thickness: wall.thickness, footprints,
      })
      const plan = validateLine([candidate.start], candidate.end, 'line')
      if (plan.kind !== 'close' || plan.splits.length || plan.insertions.length !== 1) return
      const joined = buildJoinedWallPlans([...others, candidate])
      const [room] = prepareRoomAdditions(wall.parentId, height, others, [candidate], joined)
      if (!room) return
      return {
        candidate,
        hosts: new Set(relation.connectedWallIds),
        footprints: joined,
        volume: wallDefinition.getFloorPlacementVolume(candidate, joined.get(wall.id))!,
        roomArea: room.area,
        createRoom: room.create,
      }
    }
    /** moved 是平移后的整墙。radius 只用于查找附近墙端，两端必须能以相同位移接入 */
    return function close(moved: WallNode, radius = wallJunctionTolerance) {
      if (moved.height !== height) return
      const start = endpoint(moved.start, radius)
      const end = endpoint(moved.end, radius)
      if (!start || !end) return
      if (previous?.candidate.start === start && previous.candidate.end === end) return previous
      const dx = end[0] - start[0] - (wall.end[0] - wall.start[0])
      const dz = end[1] - start[1] - (wall.end[1] - wall.start[1])
      if (Math.hypot(dx, dz) > wallJunctionTolerance) return
      previous = join({ ...moved, start, end })
      return previous
    }
  }

  /** dx、dz 从起始墙轴量取，两端始终使用同一偏移，回原位保留正式节点身份 */
  function movedWall(dx: number, dz: number): WallNode {
    if (dx === 0 && dz === 0) return wall
    return {
      ...wall,
      start: [wall.start[0] + dx, wall.start[1] + dz],
      end: [wall.end[0] + dx, wall.end[1] + dz],
    }
  }

  /** dx、dz 为初始位移，alignmentMode 控制普通对齐，radius 仅在菜单开启吸附时复核对齐后的墙端 */
  function translate(dx: number, dz: number, alignmentMode?: FloorAlignmentMode, radius?: number): WallPlacement {
    const result = check(movedWall(dx, dz), alignmentMode)
    if (result.status === 'invalid') return result
    /* core 已用吸附后的占用体校验碰撞，墙端和预览必须应用同一偏移 */
    const [x, z] = result.alignment?.offset ?? [0, 0]
    if (x || z) result.candidate = movedWall(dx + x, dz + z)
    const checked = checkJunction(result, '平移')
    if (checked.status === 'clear') {
      const reason = rooms?.intrusion(result.candidate)
      if (reason) return { status: 'invalid', candidate: result.candidate, reason }
      if (!radius) return checked
    }
    if (!canClose ||
        (checked.status === 'conflict' && snapshot.nodes[checked.nodeId]?.type !== wall.type))
      return checked
    closure ??= prepareClosure()
    const room = closure(result.candidate, radius) ?? (radius ? closure(result.candidate) : undefined)
    return room ? { status: 'clear', ...room } : checked
  }

  /** distance 是沿 A 面法向的有符号总位移，B 面外拉为负 */
  function validate(distance: number): WallEditResult {
    /* 与 Pascal 推墙一致，忽略切向投影残差和小于一微米的回原位误差 */
    if (Math.abs(distance) < 1e-6) return { status: 'unchanged' as const }
    return translate(normal[0] * distance, normal[1] * distance)
  }

  /** point 是网格或原始墙心，alignmentMode 决定普通对齐，snapPoint 是吸附开启时的原始指针 */
  function validateAt(
    point: FloorPlanPoint,
    alignmentMode?: FloorAlignmentMode,
    snapPoint: FloorPlanPoint | null = alignmentMode === 'snap' ? point : null,
  ): WallPlacement & { center: FloorPlanPoint } {
    /* 外轮廓贴住端盖时墙轴仍差半厚。给端盖外留 5 cm 捕获距离，上限沿用 Pascal 的 35 cm */
    const radius = canClose && snapPoint ? Math.min(0.35, wall.thickness / 2 + 0.05) : undefined
    if (radius && snapPoint) {
      closure ??= prepareClosure()
      const moved = movedWall(snapPoint[0] - center[0], snapPoint[1] - center[1])
      const room = closure(moved, radius)
      if (room) return { ...room, status: 'clear', center: getWallGeometry(room.candidate)!.center }
    }
    /* 菜单保留精确落点，不能把吸附后的小位移当成手柄的投影残差 */
    const result = translate(point[0] - center[0], point[1] - center[1], alignmentMode, radius)
    if (result.createRoom) return { ...result, center: getWallGeometry(result.candidate)!.center }
    const [dx, dz] = 'alignment' in result ? (result.alignment?.offset ?? [0, 0]) : [0, 0]
    return { ...result, center: [point[0] + dx, point[1] + dz] }
  }

  const sweepWall = createStraightSweep(wall, snapshot, registry)
  /** from 是上一个有效墙心，to 是目标。只有从缺口外侧接近时，才允许进入 hosts 的末端接角 */
  function sweep(from: FloorPlanPoint, to: FloorPlanPoint, hosts?: ReadonlySet<string>) {
    if (hosts) {
      const approach = (to[0] - from[0]) * normal[0] + (to[1] - from[1]) * normal[1]
      for (const id of hosts) {
        const { start, end } = snapshot.nodes[id] as WallNode
        const inside = (start[0] + end[0] - 2 * to[0]) * normal[0] +
          (start[1] + end[1] - 2 * to[1]) * normal[1]
        if (inside * approach <= 0) return sweepWall(from, to)
      }
    }
    return sweepWall(from, to, hosts)
  }
  const travel = createWallDragLimit(center, wall.thickness, validateAt, undefined, sweep)
  /** distance 为法向手柄的有向位移，沿用自由平移的整段扫掠 */
  function position(distance: number): FloorPlanPoint {
    return [center[0] + normal[0] * distance, center[1] + normal[1] * distance]
  }
  const push = createWallDragLimit(0, wall.thickness, validate, undefined,
    /** from、to 的首个分量为法向米数，hosts 只豁免已通过接角校验的两端邻墙 */
    (from, to, hosts) => sweep(position(from[0]), position(to[0]), hosts))
  /** distance 与菜单平移复用最终闭合判定，途中其余障碍仍参与扫掠 */
  function constrain(distance: number) {
    const requested = validate(distance)
    return push(distance, requested, requested.status === 'clear' ? requested.hosts : undefined)
  }
  /** point 和 alignmentMode 决定普通落点，snapPoint 只参与终点闭合，途中仍逐段检查障碍 */
  function constrainAt(point: FloorPlanPoint, alignmentMode?: FloorAlignmentMode, snapPoint?: FloorPlanPoint | null) {
    const requested = validateAt(point, alignmentMode, snapPoint)
    const { result, blocked } = travel(requested.center, requested, requested.hosts)
    if (!blocked) return result
    if (blocked.status === 'conflict' && result.status === 'clear')
      return { ...result, status: 'conflict' as const, nodeId: blocked.nodeId,
        approximate: !!blocked.approximate, alignment: undefined }
    return { ...result, status: 'invalid' as const, reason: blocked.reason ?? '平移路径受阻' }
  }

  return { status: 'ready' as const, center, validate, validateAt, constrainAt, constrain }
}

/** wallId 和 endpoint 绑定原墙与活动端，snapshot 和 registry 提供同层校验上下文 */
export function createWallEndpointValidator(
  wallId: string,
  endpoint: 'start' | 'end',
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const edit = prepareWallEdit(wallId, snapshot, registry)
  if (edit.status !== 'ready') return edit
  const { wall, check, checkJunction, nodesByLevel, footprints } = edit
  let validateNetwork: ReturnType<typeof createWallPolygonValidator> | undefined
  const original = wall[endpoint]

  /** point 为最终活动端，join 仅在命中正式墙时允许按绘墙规则规划接角和分段 */
  function validate(
    point: FloorPlanPoint,
    join = false,
  ): WallEditResult | ReturnType<typeof connect> {
    if (point[0] === original[0] && point[1] === original[1]) return { status: 'unchanged' }
    const candidate = { ...wall, [endpoint]: [point[0], point[1]] }
    if (
      !wall.curveOffset &&
      join &&
      getWallIndependence(candidate, nodesByLevel, footprints)[`${endpoint}Connected`]
    )
      return connect(candidate)
    return checkJunction(check(candidate), '拖动端点')
  }

  /** candidate 保留原墙方向与尺寸，墙网中排除原件，避免与自身重叠 */
  function connect(candidate: WallNode) {
    validateNetwork ??= createWallPolygonValidator(
      (nodesByLevel.get(wall.parentId) ?? []).filter(
        /** node 是同层正式构件 */ (node) => node.id !== wall.id,
      ),
      wall.parentId,
      { registry, height: wall.height, thickness: wall.thickness, footprints },
    )
    const plan = validateNetwork([candidate.start], candidate.end, 'line')
    if (plan.kind === 'invalid')
      return { status: 'invalid' as const, reason: plan.reason, candidate }
    if (
      plan.kind === 'append' ||
      plan.splits.some(
        /** host 的挂载关系不能随分段静默迁移 */ ({ wall: host }) =>
          nodesByLevel.get(host.id)?.length,
      )
    )
      return { status: 'invalid' as const, reason: '暂不支持拆分挂载构件的墙', candidate }
    return {
      status: 'clear' as const,
      candidate,
      splitCount: plan.splits.length + (plan.insertions.length > 1 ? 1 : 0),
      /** 仅在确认时分配新 ID，保留固定端所在段的身份及扩展字段 */
      changes() {
        const parts = [...plan.insertions]
        const fixed = endpoint === 'end' ? parts.shift()! : parts.pop()!
        const changes = createWallPolygonChanges(
          wall.parentId,
          wall.height,
          { ...plan, insertions: parts },
          /** input 为分段尺寸，原宿主后段保留宿主厚度 */ (input) =>
            createWallNode({ thickness: wall.thickness, ...input }),
        )
        changes.replacements.push({ ...wall, [endpoint]: [...fixed[endpoint]] })
        return changes
      },
    }
  }

  const fixed = endpoint === 'start' ? wall.end : wall.start
  const sweep = wall.curveOffset ? undefined : createStraightSweep(wall, snapshot, registry, fixed)
  const travel = createWallDragLimit(original, wall.thickness, validate, undefined, sweep)
  /** point 是吸附后的最终端点。显式接墙允许进入目标端盖，沿途仍须阻止越过其他构件 */
  function constrain(point: FloorPlanPoint, join: boolean) {
    const requested = join ? validate(point, true) : undefined
    if (requested?.status === 'clear' && 'changes' in requested) {
      const ids = getWallIndependence(requested.candidate, nodesByLevel, footprints).connectedWallIds
      const hosts = new Set(ids.filter(/** id 只有实际承接活动端的墙才参与豁免 */ (id) => {
        const host = snapshot.nodes[id] as WallNode
        const axis = getWallCurveGeometry(host, host.curveOffset)
        return axis && (projectToWallCurve(axis, point)?.distance ?? Infinity) <= CONTACT_TOLERANCE
      }))
      return travel(point, requested, hosts)
    }
    return travel(point, requested)
  }
  return { status: 'ready' as const, validate, constrain }
}
