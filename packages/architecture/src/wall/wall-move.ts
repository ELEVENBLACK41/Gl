/** 从等高直墙的 L 接生成推移候选，复核两墙接角、新增接点与整组占用 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getFloorContext,
  getFloorPlacementObstacles,
  getSimpleRingWinding,
  getVolumeCorners,
  type NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { wallDefinition } from './definition.js'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans } from './joins.js'
import { containedInSource } from './polygon-wall-network.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCorner, getWallIndependence, wallJunctionTolerance } from './wall-junctions.js'

/** a、b 为两墙的单位法向，判定精度与 joinRightAngle 的单位方向点积一致 */
function isRightAngle(a: FloorPlanPoint, b: FloorPlanPoint) {
  return Math.abs(a[0] * b[0] + a[1] * b[1]) <= 1e-10
}

/** length 是可用墙长，thickness 为对侧墙厚，舍入余量同时受墙厚比例和接点精度限制 */
function fitsCorner(length: number, thickness: number) {
  const rounding = Math.min(wallJunctionTolerance, thickness * 1e-10)
  return length > wallJunctionTolerance && length >= thickness - rounding
}

/** wallId 指定主墙，snapshot 与 registry 只在准备时解析一次楼层关系 */
export function prepareWallCornerMove(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== WallNodeSchema.shape.type.value)
    return { status: 'invalid' as const, reason: '未找到目标墙体' }

  const wall = source as WallNode
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  const corner = getWallCorner(wall, nodesByLevel, footprints)
  if (!corner) return { status: 'invalid' as const, reason: '仅支持无挂载、无分支的等高直墙端接' }

  const { neighbor, endpoint, neighborEndpoint } = corner
  const main = getWallGeometry(wall)
  const side = getWallGeometry(neighbor)
  if (!main || !side) return { status: 'invalid' as const, reason: '墙段尺寸无效' }

  const [nx, nz] = main.normal
  if (!isRightAngle(main.normal, side.normal))
    return { status: 'invalid' as const, reason: '仅支持直角推墙' }
  const fixed = neighborEndpoint === 'start' ? neighbor.end : neighbor.start
  if (!fitsCorner(main.length, neighbor.thickness))
    return { status: 'invalid' as const, reason: '主墙过短，无法保持完整直角' }

  const joint = wall[endpoint]
  const toward = Math.sign((fixed[0] - joint[0]) * nx + (fixed[1] - joint[1]) * nz)
  const length = main.length

  /** distance 是从按下时起算的 A 面法向总位移，两墙共用同一个新接点 */
  function plan(distance: number) {
    if (!Number.isFinite(distance)) return { status: 'invalid' as const, reason: '推墙距离无效' }
    if (Math.abs(distance) < 1e-6) return { status: 'unchanged' as const }
    const dx = nx * distance
    const dz = nz * distance
    const moved: WallNode = {
      ...wall,
      start: [wall.start[0] + dx, wall.start[1] + dz],
      end: [wall.end[0] + dx, wall.end[1] + dz],
    }
    const next = moved[endpoint]
    if (next[0] === joint[0] && next[1] === joint[1]) return { status: 'unchanged' as const }
    /* 从实际新接点量到固定端，不能用无向长度放行翻转后的邻墙 */
    const remaining = toward * ((fixed[0] - next[0]) * nx + (fixed[1] - next[1]) * nz)
    if (remaining <= 0) return { status: 'invalid' as const, reason: '不能推至或越过邻墙远端' }
    if (!fitsCorner(remaining, wall.thickness))
      return { status: 'invalid' as const, reason: '邻墙过短，无法保持完整直角' }

    const linked = { ...neighbor, [neighborEndpoint]: next }
    /* 大坐标舍入或短墙放大原始角度误差时，候选仍须能按直角收口 */
    const a = getWallGeometry(moved)
    const b = getWallGeometry(linked)
    if (
      !a ||
      !b ||
      Math.abs(a.length - length) > wallJunctionTolerance ||
      !fitsCorner(a.length, neighbor.thickness) ||
      !isRightAngle(a.normal, b.normal)
    )
      return { status: 'invalid' as const, reason: '当前位移无法保持墙长和直角' }
    return { status: 'candidate', replacements: [moved, linked] } as const
  }

  /* 准备时排除两面原墙。第三墙既可能形成零穿透接点，也可能只在墙带上发生穿插 */
  const moving = new Set([wall.id, neighbor.id])
  const otherWalls = (nodesByLevel.get(wall.parentId) ?? []).filter(
    /** node 仅参与同层墙轴和弧端查询 */ (node) => node.type === wall.type && !moving.has(node.id),
  )
  const external = new Map([[wall.parentId, otherWalls]])
  const previous = footprints.get(neighbor.id)
  let occupancy: ReturnType<typeof collectObstacles> | undefined

  /** 首次实际推墙时收集障碍，单纯选中时无需计算楼层内的所有占用体 */
  function collectObstacles() {
    const obstacles = getFloorPlacementObstacles(snapshot, registry, wall.parentId, moving)
    /* 弧墙按文档的平面独立性复核，其他构件即使提供弧带也使用实际高度 */
    const planarArcs = new Map<string, ReturnType<typeof getAxisAlignedBounds>>()
    for (const { nodeId, bounds } of obstacles) {
      if (bounds.footprint?.arcBand && snapshot.nodes[nodeId]?.type === wall.type)
        planarArcs.set(nodeId, { ...bounds, y: [0, 1] })
    }
    return { obstacles, planarArcs }
  }

  /** distance 是本次总位移，两面候选先一起收口，冲突时仍提供真实轮廓供预览 */
  function validate(distance: number) {
    const result = plan(distance)
    if (result.status !== 'candidate') return result
    const { replacements } = result
    const joined = buildJoinedWallPlans(replacements)
    /* 返回任何冲突预览前，两面墙都必须有可用的接角轮廓 */
    for (const candidate of replacements) {
      const footprint = joined.get(candidate.id)
      if (!footprint || getSimpleRingWinding(footprint.outer) !== 1)
        return { status: 'invalid' as const, reason: '无法生成有效的直角轮廓' }
    }

    occupancy ??= collectObstacles()
    const { obstacles, planarArcs } = occupancy
    const preview = { replacements, footprints: joined }
    for (const candidate of replacements) {
      const footprint = joined.get(candidate.id)!
      const relation = getWallIndependence(candidate, external, footprints)
      const contact = relation.connectedWallIds[0]
      if (contact !== undefined)
        return {
          ...preview,
          status: 'conflict' as const,
          wallId: candidate.id,
          nodeId: contact,
          approximate: false,
          reason: '推墙暂不支持形成新接点',
        }

      const volume = wallDefinition.getFloorPlacementVolume(candidate, footprint)
      if (!volume) return { status: 'invalid' as const, reason: '无法计算墙体占用范围' }
      const bounds = getAxisAlignedBounds(volume)
      const planar = planarArcs.size ? { ...bounds, y: [0, 1] as const } : bounds
      for (const obstacle of obstacles) {
        const arc = planarArcs.get(obstacle.nodeId)
        if (!overlapsFloorVolumes(arc ? planar : bounds, arc ?? obstacle.bounds)) continue
        /* 仅被动伸缩的邻墙沿用绘墙规则，旧占地内未扩大的历史穿透不阻塞其他编辑 */
        if (
          candidate.id === neighbor.id &&
          previous &&
          snapshot.nodes[obstacle.nodeId]?.type !== wall.type &&
          !obstacle.bounds.footprint?.arcBand &&
          containedInSource(previous.outer, footprint.outer, getVolumeCorners(obstacle.bounds))
        )
          continue
        return {
          ...preview,
          status: 'conflict' as const,
          wallId: candidate.id,
          nodeId: obstacle.nodeId,
          approximate: obstacle.approximate === true,
          reason: '推墙后与同层构件重叠',
        }
      }
    }
    return { ...preview, status: 'clear' as const }
  }

  return { status: 'ready' as const, neighbor, plan, validate }
}
