/** 沿等高直墙的原邻墙方向求推移交点，复核接角、新增接点与整组占用 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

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
import {
  getWallCorner,
  getWallIndependence,
  hasShortPart,
  wallJunctionTolerance,
  wallOutlinesTouch,
} from './wall-junctions.js'
import { hasSegmentJoins, prepareSharedWallMove, prepareWallSegmentMove } from './wall-shared-move.js'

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

/** 核对 wall 的两条纵边，footprint 中被限长截短的斜角不能当成完整墙面，shared 允许异厚 T 接背面过渡 */
export function hasFullFaces(wall: WallNode, footprint?: WallFootprint, shared = false) {
  const axis = getWallGeometry(wall)
  if (!axis || footprint?.sideEdges?.length !== 2) return false
  const [nx, nz] = axis.normal
  const half = axis.halfThickness
  const { outer } = footprint
  /** point 为纵边角点，joint 是对应轴端，sign 指定墙面。异厚 T 接背面在轴端法线上共用平均半厚 */
  function fitsFace(point: FloorPlanPoint, joint: FloorPlanPoint, sign: number) {
    const x = point[0] - joint[0]
    const z = point[1] - joint[1]
    const offset = -sign * (x * nx + z * nz)
    return (
      Math.abs(offset - half) <= wallJunctionTolerance ||
      (shared &&
        offset > 0 &&
        Math.abs(x * nz - z * nx) <= wallJunctionTolerance &&
        outer.some(
          /** 分支接缝经过真实轴端，普通 L 接不含这个顶点 */ (vertex) =>
            vertex[0] === joint[0] && vertex[1] === joint[1],
        ))
    )
  }
  for (const [index, edge] of footprint.sideEdges.entries()) {
    const from = footprint.outer[edge]!
    const to = footprint.outer[edge + 1]!
    /* 接角轮廓先沿 B 面正向走，再沿 A 面反向返回 */
    const sign = index === 0 ? 1 : -1
    const length = sign * ((to[0] - from[0]) * nz - (to[1] - from[1]) * nx)
    if (
      length <= wallJunctionTolerance ||
      !fitsFace(from, index === 0 ? wall.start : wall.end, sign) ||
      !fitsFace(to, index === 0 ? wall.end : wall.start, sign)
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
      sign: number
      normal: FloorPlanPoint
      dx: number
      dz: number
    }
  > = []
  /* 主墙两端即使都是直角，固定链仍可能含斜接，须复核完整墙面 */
  let oblique = !!corner.chain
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
    if (!corner.concave && guides.length && sign !== guides[0]!.sign)
      return { status: 'invalid' as const, reason: '两侧邻墙须朝同一侧延伸' }
    const right = isRightAngle(main.normal, side.normal)
    const farRight = !!back && isRightAngle(back.normal, side.normal)
    if ((corner.branched && (!right || !farRight)) || (corner.step && !right))
      return { status: 'invalid' as const, reason: '远端共墙暂仅支持矩形外墙推移' }
    oblique ||= !right || (!!back && !farRight)
    /* 凸四边形的对边按主墙起点侧到终点侧定向 */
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
      sign,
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
    const local = [wall, ...neighbors, ...(corner.chain ?? (opposite ? [opposite] : []))]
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
    for (const {
      neighbor,
      endpoint,
      neighborEndpoint,
      fixed,
      right,
      farRight,
      normal,
      sign,
    } of guides) {
      const next = moved[endpoint]
      /* 从实际新接点量到固定端，不能用无向长度放行翻转后的邻墙 */
      const remaining = sign * ((fixed[0] - next[0]) * nx + (fixed[1] - next[1]) * nz)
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
    if (corner.step && hasShortPart(replacements))
      return { status: 'invalid' as const, reason: '错台推移后余段不足 1 厘米' }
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
    : (prepareSharedWallMove(wall, snapshot, nodesByLevel, footprints) ??
      prepareWallSegmentMove(wall, snapshot, nodesByLevel, footprints) ??
      prepareWallBranchMove(wall, nodesByLevel, footprints))
  if (prepared.status !== 'ready') return prepared
  const { neighbors, plan: generate } = prepared
  const roles = 'roles' in prepared ? prepared.roles : undefined
  const passive = 'passive' in prepared ? prepared.passive : undefined
  const oblique = 'oblique' in prepared && prepared.oblique
  const shared = 'fixed' in prepared
  const segment = 'segment' in prepared
  let fixed = shared ? prepared.fixed : (corner?.chain ?? (corner?.opposite ? [corner.opposite] : []))
  const sharedWall = corner?.branched ? corner.opposite : corner?.step?.shared
  if (sharedWall) {
    /* 只在按下时核对两侧闭环，预览保留共墙和所有固定墙参与收口 */
    const group = prepareSharedWallMove(sharedWall, snapshot, nodesByLevel, footprints)
    if (group?.status !== 'ready' || group.fixed.length !== 2)
      return { status: 'invalid' as const, reason: '外围墙需要两个完整的无分支四边形共用一面墙' }
    /* 错台只复用局部共墙的拓扑，短臂须是唯一同轴余段，实际推移仍按主墙两端伸缩 */
    if (corner?.step) {
      if (
        group.whole ||
        group.neighbors.length !== 5 ||
        group.roles.get(corner.step.short.id) !== 'translate' ||
        group.roles.get(wall.id) !== 'stretch'
      )
        return { status: 'invalid' as const, reason: '错台外墙需要一段已有的同轴短墙' }
    } else if (!group.whole || !group.fixed.includes(wall))
      return { status: 'invalid' as const, reason: '外围墙需要完整的整边共墙' }
    fixed = [sharedWall, ...group.neighbors, ...group.fixed].filter(
      /** source 排除已由主墙规划伸缩的两臂和主墙自身 */ (source) =>
        source !== wall && !neighbors.includes(source),
    )
  }
  const sharedJoins = shared || !!sharedWall
  if (
    sharedJoins &&
    [wall, ...neighbors, ...fixed].some(
      /** source 的原墙面若已截短，推移会改变未参与写入的对边 */ (source) =>
        !hasFullFaces(source, footprints.get(source.id), true),
    )
  )
    return { status: 'invalid' as const, reason: '原共墙接角不完整，无法保持两侧墙面' }

  /** distance 为当前帧总位移，所有墙组共用无效输入和回原位判定 */
  function plan(distance: number):
    | { status: 'unchanged' }
    | { status: 'invalid'; reason: string }
    | {
        status: 'candidate'
        replacements: [WallNode, WallNode, ...WallNode[]]
        addition?: WallNode
        previewOnly?: WallNode[]
      } {
    if (!Number.isFinite(distance)) return { status: 'invalid' as const, reason: '推墙距离无效' }
    if (Math.abs(distance) < 1e-6) return { status: 'unchanged' as const }
    return generate(distance)
  }

  /* 对边参与局部收口和占用复核，只有联动墙组退出原件比较 */
  const moving = new Set([wall.id, ...neighbors.map(/** side 保留原 ID */ (side) => side.id)])
  const localIds = new Set([...moving, ...fixed.map(/** back 只参与接角 */ (back) => back.id)])
  const otherWalls = (nodesByLevel.get(wall.parentId) ?? []).filter(
    /** node 排除已确认的连接关系 */ (node) => node.type === wall.type && !localIds.has(node.id),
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
    const { replacements, addition, previewOnly } = result
    const affected: typeof replacements = previewOnly ? [...replacements, ...previewOnly] : replacements
    const candidates = addition ? [...affected, addition] : affected
    const local = fixed.length ? [...candidates, ...fixed] : candidates
    const joined = buildJoinedWallPlans(local)
    /* 冲突预览也必须保留所有接角，包括邻墙固定端与对边的接缝 */
    for (const candidate of local) {
      const footprint = joined.get(candidate.id)
      if (passive && !hasBranchJoin(candidate, local, footprint))
        return { status: 'invalid' as const, reason: '推墙后无法保留原分支接角' }
      if (
        !footprint ||
        (passive ? !hasBranchOutline(footprint) : getSimpleRingWinding(footprint.outer) !== 1)
      )
        return { status: 'invalid' as const, reason: '无法生成有效的接角轮廓' }
      if (oblique && !hasFullFaces(candidate, footprint))
        return { status: 'invalid' as const, reason: '墙面净长不足，无法保持完整斜接' }
      if (sharedJoins || corner?.chain) {
        /* 补墙改变了原 T 接，按候选的精确端点复核实际接缝，未动的远端继续核对原轮廓 */
        if (addition && (moving.has(candidate.id) || candidate === addition)) {
          if (!hasFullFaces(candidate, footprint) || !hasSegmentJoins(candidate, local, footprint.joinedWallIds))
            return { status: 'invalid' as const, reason: '连接墙过短或接角不完整' }
          continue
        }
        const original: WallFootprint | undefined = footprints.get(candidate.id)
        const ids = original?.joinedWallIds
        if (
          !ids ||
          ids.size !== footprint.joinedWallIds?.size ||
          [...ids].some(/** id 必须仍在同一接缝 */ (id) => !footprint.joinedWallIds?.has(id)) ||
          (sharedJoins && !hasFullFaces(candidate, footprint, true))
        )
          return {
            status: 'invalid' as const,
            reason: shared ? '共墙两侧净空不足或接角发生变化' : '推墙后无法保持原闭环接角',
          }
        /* 对边不订阅草稿，正式重算也必须与拖动前的轮廓一致 */
        if (
          !moving.has(candidate.id) &&
          (original.outer.length !== footprint.outer.length ||
            original.outer.some(
              /** point 与候选同序顶点 index 比较，容纳旋转求交的舍入误差 */ (point, index) => {
                const next = footprint.outer[index]!
                return Math.hypot(next[0] - point[0], next[1] - point[1]) > wallJunctionTolerance
              },
            ))
        )
          return { status: 'invalid' as const, reason: '推墙后无法保持原对边收口' }
      }
    }

    occupancy ??= collectObstacles()
    const { obstacles, planarArcs } = occupancy
    const preview = { replacements, affected, addition, footprints: joined }
    for (const candidate of candidates) {
      const footprint = joined.get(candidate.id)!
      /* 凹闭环或共墙任一侧非邻边贴合都会切断通道或合死凹口 */
      if (corner?.concave || sharedWall || (shared && prepared.whole)) {
        for (const other of local) {
          if (other.id === candidate.id || footprint.joinedWallIds?.has(other.id)) continue
          if (wallOutlinesTouch(footprint.outer, joined.get(other.id)!.outer))
            return { status: 'invalid' as const, reason: '非相邻墙面接触，无法保留凹口或通道净空' }
        }
      }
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

  return { status: 'ready' as const, neighbor: neighbors[0]!, neighbors, roles, segment, plan, validate }
}
