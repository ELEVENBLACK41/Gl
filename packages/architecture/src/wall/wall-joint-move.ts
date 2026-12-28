/** 规划两面等高墙的公共角拖动，保留原接点关系和弓高并重算远端收口 */
/* 最后修改时间：2026-12-28；Edit By 性感蟑螂-Sliye */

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
import { hasUnjoinedCurveContact, wallDefinition } from './definition.js'
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import { getWallCurveFootprint } from './wall-curve.js'
import { getWallIndependence, hasShortPart, wallOutlinesTouch } from './wall-junctions.js'
import { hasFullFaces } from './wall-move.js'

/** wallId 和 endpoint 指定活动端，snapshot、registry 提供按下时或确认时的正式墙网 */
export function prepareWallJointMove(
  wallId: string,
  endpoint: 'start' | 'end',
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== wallDefinition.type) return
  const wall = source as WallNode
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  const origin = wall[endpoint]
  /** source 的正式接角提供邻居索引，后续再以有限中心线排除临时分段 */
  function adjacent(source: WallNode) {
    const plan: WallFootprint | undefined = footprints.get(source.id)
    return Array.from(
      plan?.joinedWallIds ?? [],
      /** id 来自同一楼层快照 */ (id) => snapshot.nodes[id] as WallNode,
    )
  }
  /** point 必须精确共享原坐标，不焊接接近的端点 */
  function matches(point: FloorPlanPoint) {
    return point[0] === origin[0] && point[1] === origin[1]
  }
  const incident = adjacent(wall).filter(
    /** side 只取活动端上的邻墙 */ (side) => matches(side.start) || matches(side.end),
  )
  if (incident.length !== 1) return
  const side = incident[0]!
  /* 弧墙组只开放直弧和弧弧公共端，其他直墙角不借用弧墙资格 */
  const curved = !!(wall.curveOffset || side.curveOffset)
  const originalPlan: WallFootprint | undefined = footprints.get(wall.id)
  if (!curved && originalPlan?.curveWallId) return
  const peer = matches(side.start) ? 'start' : 'end'
  const a = endpoint === 'start' ? wall.end : wall.start
  const b = peer === 'start' ? side.end : side.start
  const turn = cornerTurn(a, origin, b)
  if (!turn) return
  const moving = new Set([wall.id, side.id])
  const affected = new Set([wall, side, ...adjacent(wall), ...adjacent(side)])
  for (const source of affected) {
    if (source.height !== wall.height || nodesByLevel.get(source.id)?.length) return
    const plan: WallFootprint | undefined = footprints.get(source.id)
    if (!plan?.arcBand && !hasFullFaces(source, plan, true)) return
    if (moving.has(source.id)) {
      const links = getWallIndependence(source, nodesByLevel, footprints).connectedWallIds
      if (links.some(/** id 不得来自墙身或未解析的接缝 */ (id) => !plan?.joinedWallIds?.has(id)))
        return
    }
  }
  /* 分支会触发三角形整圈内缩，远端共线段也可能换接缝，必须在订阅预览前识别 */
  const component = new Set(affected)
  let branched = false
  for (const source of component) {
    const links = adjacent(source)
    branched ||= links.length > 2
    for (const other of links) component.add(other)
  }
  const related = [...(branched ? component : affected)].slice(1)
  /** 首次拖动才收集接角所需的固定墙及障碍，选中时不构造整层碰撞体 */
  function context() {
    /* 普通墙链只再取两圈，分别提供外端接角和斜接限长 */
    const local = branched ? component : new Set(affected)
    for (let i = 0; !branched && i < 2; i++) {
      for (const source of [...local]) {
        for (const other of adjacent(source)) local.add(other)
      }
    }
    const fixed = [...local].filter(
      /** source 只保留中心线不动的墙 */ (source) => !moving.has(source.id),
    )
    return {
      fixed,
      obstacles: getFloorPlacementObstacles(snapshot, registry, wall.parentId, moving),
    }
  }
  let cached: ReturnType<typeof context> | undefined

  /** point 是吸附后的公共坐标，两面墙同时更新，其他墙只提供预览轮廓 */
  function validate(point: FloorPlanPoint) {
    if (matches(point)) return { status: 'unchanged' as const }
    if (!point.every(Number.isFinite) || cornerTurn(a, point, b) !== turn)
      return { status: 'invalid' as const, reason: '公共角不能拉直或翻转' }
    const joint: [number, number] = [point[0], point[1]]
    const replacements: [WallNode, WallNode] = [
      { ...wall, [endpoint]: joint },
      { ...side, [peer]: joint },
    ]
    if (hasShortPart(replacements)) return { status: 'invalid' as const, reason: '墙段不足 1 厘米' }
    cached ??= context()
    const local = [...replacements, ...cached.fixed]
    const plans = buildJoinedWallPlans(local)
    const changed = new Set(moving)
    const candidates = []
    for (const candidate of local) {
      if (!branched && !moving.has(candidate.id) && !affected.has(candidate)) continue
      const original: WallFootprint | undefined = footprints.get(candidate.id)
      const plan = plans.get(candidate.id)
      const ids = original?.joinedWallIds
      if (
        !ids ||
        !plan ||
        ids.size !== plan.joinedWallIds?.size ||
        [...ids].some(/** id 必须仍在原接角 */ (id) => !plan.joinedWallIds?.has(id))
      )
        return { status: 'invalid' as const, reason: '拖角不能断开原接点或穿过其他墙' }
      if (
        !moving.has(candidate.id) &&
        original.outer.length === plan.outer.length &&
        original.outer.every(
          /** point 按轮廓顺序核对实际改变的远端接缝 */ (point, i) =>
            point[0] === plan.outer[i]![0] && point[1] === plan.outer[i]![1],
        )
      )
        continue
      if (nodesByLevel.get(candidate.id)?.length)
        return { status: 'invalid' as const, reason: '不能改变挂载墙的接缝' }
      /* 弧墙由同一轮偏移弧采样检查内半径、收口和回折，直墙才检查两条纵边 */
      if (
        !plan.arcBand &&
        (getSimpleRingWinding(plan.outer) !== 1 || !hasFullFaces(candidate, plan, true))
      )
        return { status: 'invalid' as const, reason: '墙面净长不足，无法保留接角' }
      if (moving.has(candidate.id)) {
        const relation = getWallIndependence(candidate, nodesByLevel, footprints)
        if (
          relation.connectedWallIds.some(
            /** id 排除两面墙的旧位置 */ (id) => !moving.has(id) && !ids.has(id),
          )
        )
          return { status: 'invalid' as const, reason: '拖角不能形成新接点' }
      }
      const volume = wallDefinition.getFloorPlacementVolume(candidate, plan)!
      const bounds = getAxisAlignedBounds(volume)
      const planar = curved ? { ...bounds, y: [0, 1] as const } : bounds
      for (const other of candidates) {
        if (
          (!ids.has(other.id) && wallOutlinesTouch(plan.outer, other.plan.outer)) ||
          overlapsFloorVolumes(planar, other.planar)
        )
          return { status: 'invalid' as const, reason: '拖角后墙体相交或净空不足' }
      }
      candidates.push({ id: candidate.id, candidate, plan, bounds, planar, ids })
      changed.add(candidate.id)
    }
    const preview = { replacements, footprints: plans, changed }
    for (const { candidate, plan, bounds, ids } of candidates) {
      /* 只有外墙进入候选范围时才取未收口弧带，多个障碍共用同一端盖 */
      let nominal: ReturnType<typeof getWallCurveFootprint>
      for (const obstacle of cached.obstacles) {
        if (changed.has(obstacle.nodeId)) continue
        const { x, z } = obstacle.bounds
        if (x[0] > bounds.x[1] || x[1] < bounds.x[0] || z[0] > bounds.z[1] || z[1] < bounds.z[0])
          continue
        const other = snapshot.nodes[obstacle.nodeId]
        const band = obstacle.bounds.footprint
        /* 远处凹边即使未参与收口，也不能被贴合或轻微穿透封死 */
        if (
          band &&
          component.has(other as WallNode) &&
          !ids.has(obstacle.nodeId) &&
          wallOutlinesTouch(plan.outer, band.outer)
        )
          return { status: 'invalid' as const, reason: '拖角不能封死凹口或通道' }
        const arc = (plan.arcBand || band?.arcBand) && other?.type === wall.type
        let contact = false
        if (arc && plan.arcBand && !ids.has(other.id)) {
          nominal ??= getWallCurveFootprint(candidate)
          contact = hasUnjoinedCurveContact(
            candidate,
            nominal!,
            bounds,
            other as WallNode,
            obstacle.bounds,
          )
        }
        const hit = arc
          ? contact ||
            overlapsFloorVolumes({ ...bounds, y: [0, 1] }, { ...obstacle.bounds, y: [0, 1] })
          : overlapsFloorVolumes(bounds, obstacle.bounds)
        if (hit)
          return {
            ...preview,
            status: 'conflict' as const,
            nodeId: obstacle.nodeId,
            reason: '公共角或远端接缝与同层构件重叠',
          }
      }
    }
    return { ...preview, status: 'clear' as const }
  }
  return { moving, related, validate }
}
