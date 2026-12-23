/** 沿等高直墙的原邻墙方向求推移交点，复核接角、新增接点与整组占用 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  type FloorPlanPolygon,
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
import { buildJoinedWallPlans, type WallFootprint } from './joins.js'
import { containedInSource } from './polygon-wall-network.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import {
  getBranchRings,
  hasBranchJoin,
  hasBranchOutline,
  prepareWallBranchMove,
} from './wall-branch-move.js'
import { getWallCorner, getWallIndependence, wallJunctionTolerance } from './wall-junctions.js'

/* 单位方向的舍入容差与接角计算 joinRightAngle 一致 */
const directionTolerance = 1e-10

/** a、b 为两墙的单位法向，以点积判断两墙是否垂直 */
function isRightAngle(a: FloorPlanPoint, b: FloorPlanPoint) {
  return Math.abs(a[0] * b[0] + a[1] * b[1]) <= directionTolerance
}

/** length 是可用墙长，thickness 为对侧墙厚，舍入余量同时受墙厚比例和接点精度限制 */
function fitsCorner(length: number, thickness: number) {
  const rounding = Math.min(wallJunctionTolerance, thickness * 1e-10)
  return length > wallJunctionTolerance && length >= thickness - rounding
}

/** wall 的两条纵边必须仍在原半厚偏移线上，footprint 中被限长截短的斜角不能当成完整墙面 */
function hasFullFaces(wall: WallNode, footprint?: WallFootprint) {
  const axis = getWallGeometry(wall)
  if (!axis || footprint?.sideEdges?.length !== 2) return false
  const [nx, nz] = axis.normal
  /** point 在有向中心线左侧为正，右侧为负 */
  function offset(point: FloorPlanPoint) {
    return (point[0] - wall.start[0]) * nx + (point[1] - wall.start[1]) * nz
  }
  for (const [index, edge] of footprint.sideEdges.entries()) {
    const from = footprint.outer[edge]!
    const to = footprint.outer[edge + 1]!
    /* 接角轮廓先沿 B 面正向走，再沿 A 面反向返回 */
    const sign = index === 0 ? 1 : -1
    const length = sign * ((to[0] - from[0]) * nz - (to[1] - from[1]) * nx)
    if (
      length <= wallJunctionTolerance ||
      Math.abs(offset(from) + sign * axis.halfThickness) > wallJunctionTolerance ||
      Math.abs(offset(to) + sign * axis.halfThickness) > wallJunctionTolerance
    )
      return false
  }
  return true
}

/** wall 是主墙，corner 包含单端或双端邻墙，footprints 用于检查原接角 */
function prepareEndMove(
  wall: WallNode,
  corner: NonNullable<ReturnType<typeof getWallCorner>>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
) {
  const { links, opposite } = corner
  const main = getWallGeometry(wall)
  const back = opposite && getWallGeometry(opposite)
  if (!main || (opposite && !back)) return { status: 'invalid' as const, reason: '墙段尺寸无效' }

  const [nx, nz] = main.normal
  const length = main.length
  const neighbors = links.map(/** 每个连接端只对应一面邻墙 */ ({ neighbor }) => neighbor)
  const guides: Array<
    (typeof links)[number] & {
      right: boolean
      farRight: boolean
      normal: FloorPlanPoint
      dx: number
      dz: number
    }
  > = []
  let oblique = false
  let toward = 0
  for (const link of links) {
    const { neighbor, endpoint, fixed } = link
    const side = getWallGeometry(neighbor)
    if (!side) return { status: 'invalid' as const, reason: '邻墙尺寸无效' }
    const joint = wall[endpoint]
    const x = fixed[0] - joint[0]
    const z = fixed[1] - joint[1]
    const depth = x * nx + z * nz
    /* 法向每推 1 m，端点沿邻墙最多走 10 m，避免近乎平行时交点失控 */
    if (Math.abs(depth) / side.length < 0.1 - directionTolerance)
      return { status: 'invalid' as const, reason: '主墙与邻墙近乎平行，无法稳定推墙' }
    const sign = Math.sign(depth)
    if (toward && sign !== toward)
      return { status: 'invalid' as const, reason: '两侧邻墙须朝同一侧延伸' }
    toward = sign
    const right = isRightAngle(main.normal, side.normal)
    const farRight = !!back && isRightAngle(back.normal, side.normal)
    oblique ||= !right || (!!back && !farRight)
    /* 对边按主墙起点侧到终点侧定向，凹角和共线续接留给后续墙网规划 */
    if (back) {
      const farDepth = (x * back.normal[0] + z * back.normal[1]) * (corner.forward ? 1 : -1)
      if (farDepth * sign <= wallJunctionTolerance)
        return { status: 'invalid' as const, reason: '四边形暂仅支持凸角推墙' }
    }
    if (
      (right && !fitsCorner(length, neighbor.thickness)) ||
      (back && farRight && !fitsCorner(back.length, neighbor.thickness))
    )
      return { status: 'invalid' as const, reason: '横向墙过短，无法保持完整直角' }
    /* 原远端已被半段限长截短时，伸长会改变未参与写入的对边轮廓 */
    if (opposite && farRight && !fitsCorner(side.length, opposite.thickness))
      return { status: 'invalid' as const, reason: '邻墙过短，无法固定对边接角' }
    guides.push({
      ...link,
      right,
      farRight,
      normal: side.normal,
      dx: right ? nx : x / depth,
      dz: right ? nz : z / depth,
    })
  }

  const width = neighbors.reduce(
    /** sum 累加两侧向内占用的半墙厚 */ (sum, side) => sum + side.thickness / 2,
    0,
  )
  if (!oblique && links.length === 2 && length - width <= wallJunctionTolerance)
    return { status: 'invalid' as const, reason: '两侧邻墙之间没有净宽' }
  if (oblique) {
    const local = opposite ? [wall, ...neighbors, opposite] : [wall, ...neighbors]
    for (const original of local) {
      if (!hasFullFaces(original, footprints.get(original.id)))
        return { status: 'invalid' as const, reason: '原接角已截短，无法保持墙面净长' }
    }
  }

  /** distance 是从按下时起算的 A 面法向总位移，自由端平移，连接端与原邻墙轴线求交 */
  function plan(distance: number) {
    const dx = nx * distance
    const dz = nz * distance
    const moved: WallNode = {
      ...wall,
      start: [wall.start[0] + dx, wall.start[1] + dz],
      end: [wall.end[0] + dx, wall.end[1] + dz],
    }
    for (const { endpoint, dx, dz } of guides) {
      const joint = wall[endpoint]
      moved[endpoint] = [joint[0] + dx * distance, joint[1] + dz * distance]
    }
    if (
      moved.start[0] === wall.start[0] &&
      moved.start[1] === wall.start[1] &&
      moved.end[0] === wall.end[0] &&
      moved.end[1] === wall.end[1]
    )
      return { status: 'unchanged' as const }

    const a = getWallGeometry(moved)
    if (
      !a ||
      a.length <= wallJunctionTolerance ||
      a.normal[0] * nx + a.normal[1] * nz <= 0 ||
      (oblique && Math.abs(a.normal[0] * nz - a.normal[1] * nx) > directionTolerance) ||
      (!oblique && Math.abs(a.length - length) > wallJunctionTolerance)
    )
      return { status: 'invalid' as const, reason: '主墙过短或无法保持原方向' }

    const replacements = [moved]
    for (const { neighbor, endpoint, neighborEndpoint, fixed, right, farRight, normal } of guides) {
      const next = moved[endpoint]
      /* 从实际新接点量到固定端，不能用无向长度放行翻转后的邻墙 */
      const remaining = toward * ((fixed[0] - next[0]) * nx + (fixed[1] - next[1]) * nz)
      if (remaining <= 0) return { status: 'invalid' as const, reason: '不能推至或越过邻墙远端' }
      if (
        !oblique &&
        opposite &&
        remaining <= (wall.thickness + opposite.thickness) / 2 + wallJunctionTolerance
      )
        return { status: 'invalid' as const, reason: '推墙后矩形没有净深' }
      const linked = { ...neighbor, [neighborEndpoint]: next }
      const b = getWallGeometry(linked)
      if (
        !b ||
        b.length <= wallJunctionTolerance ||
        (!right && Math.abs(normal[0] * b.normal[1] - normal[1] * b.normal[0]) > directionTolerance)
      )
        return { status: 'invalid' as const, reason: '邻墙过短或无法保持原接角' }
      if (
        (right &&
          (!fitsCorner(a.length, neighbor.thickness) ||
            !fitsCorner(b.length, wall.thickness) ||
            !isRightAngle(a.normal, b.normal))) ||
        (back &&
          opposite &&
          farRight &&
          (!fitsCorner(b.length, opposite.thickness) || !isRightAngle(back.normal, b.normal)))
      )
        return { status: 'invalid' as const, reason: '当前位移无法保持完整直角' }
      replacements.push(linked)
    }
    /* getWallCorner 保证主墙至少有一面邻墙，首项始终为主墙 */
    return {
      status: 'candidate',
      replacements: replacements as [WallNode, WallNode, ...WallNode[]],
    } as const
  }

  return { status: 'ready' as const, neighbors, oblique, plan }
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
  const prepared = corner
    ? prepareEndMove(wall, corner, footprints)
    : prepareWallBranchMove(wall, nodesByLevel, footprints)
  if (prepared.status !== 'ready') return prepared
  const { neighbors, plan: generate } = prepared
  const roles = 'roles' in prepared ? prepared.roles : undefined
  const passive = 'passive' in prepared ? prepared.passive : undefined
  const oblique = 'oblique' in prepared && prepared.oblique
  const opposite = corner?.opposite

  /** distance 为当前帧总位移，两类墙组共用无效输入和回原位判定 */
  function plan(distance: number) {
    if (!Number.isFinite(distance)) return { status: 'invalid' as const, reason: '推墙距离无效' }
    if (Math.abs(distance) < 1e-6) return { status: 'unchanged' as const }
    return generate(distance)
  }

  /* 对边参与局部收口和占用复核，只有联动墙组退出原件比较 */
  const moving = new Set([wall.id, ...neighbors.map(/** side 保留原 ID */ (side) => side.id)])
  const otherWalls = (nodesByLevel.get(wall.parentId) ?? []).filter(
    /** node 排除已确认的连接关系 */ (node) =>
      node.type === wall.type && !moving.has(node.id) && node.id !== opposite?.id,
  )
  const external = new Map([[wall.parentId, otherWalls]])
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

  /** distance 是本次总位移，整组候选先一起收口，冲突时仍提供真实轮廓供预览 */
  function validate(distance: number) {
    const result = plan(distance)
    if (result.status !== 'candidate') return result
    const { replacements } = result
    const local = opposite ? [...replacements, opposite] : replacements
    const joined = buildJoinedWallPlans(local)
    /* 冲突预览也必须保留所有接角，包括邻墙固定端与对边的接缝 */
    for (const candidate of local) {
      const footprint = joined.get(candidate.id)
      if (roles && !hasBranchJoin(candidate, local, footprint))
        return { status: 'invalid' as const, reason: '推墙后无法保留原分支接角' }
      if (
        !footprint ||
        (roles ? !hasBranchOutline(footprint) : getSimpleRingWinding(footprint.outer) !== 1)
      )
        return { status: 'invalid' as const, reason: '无法生成有效的接角轮廓' }
      if (oblique && !hasFullFaces(candidate, footprint))
        return { status: 'invalid' as const, reason: '墙面净长不足，无法保持完整斜接' }
    }

    occupancy ??= collectObstacles()
    const { obstacles, planarArcs } = occupancy
    const preview = { replacements, footprints: joined }
    for (const candidate of replacements) {
      const footprint = joined.get(candidate.id)!
      const previous = footprints.get(candidate.id)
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
          candidate.id !== wall.id &&
          roles?.get(candidate.id) !== 'translate' &&
          previous &&
          snapshot.nodes[obstacle.nodeId]?.type !== wall.type &&
          !obstacle.bounds.footprint?.arcBand
        ) {
          const corners = getVolumeCorners(obstacle.bounds)
          if (passive) {
            /* 按实际发生碰撞的臂复核，历史重叠不能覆盖接缝移动后新增的穿透 */
            const unchanged = getBranchRings(footprint).every(
              /** outer 是候选被动墙的一臂 */ (outer) => {
                if (outer !== footprint.outer) {
                  const arm = getAxisAlignedBounds({
                    footprint: { outer },
                    minY: 0,
                    maxY: candidate.height,
                  })
                  if (!overlapsFloorVolumes(arm, obstacle.bounds)) return true
                }
                return passive.some(
                  /** original 为移动前同轴的一臂 */ (original) =>
                    containedInSource(original, outer, corners),
                )
              },
            )
            if (unchanged) continue
          } else if (containedInSource(previous.outer, footprint.outer, corners)) continue
        }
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

  return { status: 'ready' as const, neighbor: neighbors[0]!, neighbors, roles, plan, validate }
}
