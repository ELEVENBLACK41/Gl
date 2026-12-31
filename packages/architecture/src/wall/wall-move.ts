/** 规划等高直墙与弧墙的法向推移，复核接角、新增接点与整组占用 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  createSegmentRangeQuery,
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
import { getRoomWallEdit } from '../room/room-wall-edit.js'
import { hasUnjoinedCurveContact, wallDefinition } from './definition.js'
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
import { getWallCurveFootprint } from './wall-curve.js'
import {
  getWallCorner,
  getWallIndependence,
  hasShortPart,
  indexWallChain,
  wallJunctionTolerance,
  wallOutlinesTouch,
} from './wall-junctions.js'
import { endPart, prepareWallMoveRuns } from './wall-move-runs.js'
import { inspectConnections } from './wall-network.js'
import {
  hasSegmentJoins,
  prepareSharedWallMove,
  prepareWallSegmentMove,
} from './wall-shared-move.js'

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

/** 核对 wall 的两侧纵边，footprint 的纵边数须与原墙 edgeCount 一致，截短斜角不能当成完整墙面 */
export function hasFullFaces(wall: WallNode, footprint?: WallFootprint, edgeCount = 2) {
  const axis = getWallGeometry(wall)
  if (!axis || footprint?.sideEdges?.length !== edgeCount || edgeCount < 2 || edgeCount % 2) return false
  const [nx, nz] = axis.normal
  const half = axis.halfThickness
  /** point 为纵边角点，joint 是对应轴端，sign 指定墙面 */
  function fitsFace(point: FloorPlanPoint, joint: FloorPlanPoint, sign: number) {
    const x = point[0] - joint[0]
    const z = point[1] - joint[1]
    const offset = -sign * (x * nx + z * nz)
    return Math.abs(offset - half) <= wallJunctionTolerance
  }
  for (const [index, edge] of footprint.sideEdges.entries()) {
    const from = footprint.outer[edge]!
    const to = footprint.outer[edge + 1]!
    /* 接角轮廓先沿 B 面正向走，再沿 A 面反向返回 */
    const sign = index < edgeCount / 2 ? 1 : -1
    const length = sign * ((to[0] - from[0]) * nz - (to[1] - from[1]) * nx)
    if (
      length <= wallJunctionTolerance ||
      !fitsFace(from, sign === 1 ? wall.start : wall.end, sign) ||
      !fitsFace(to, sign === 1 ? wall.end : wall.start, sign)
    )
      return false
  }
  return true
}

/** 从原快照的接点准备闭环外边。wall 两端各沿一根邻墙轴滑动，固定墙只参与复核 */
function closedWallGuides(
  wall: WallNode,
  snapshot: SceneSnapshot,
  { nodesByLevel, footprints }: ReturnType<typeof getFloorContext>,
) {
  const floor = nodesByLevel.get(wall.parentId)!
  const selected = inspectConnections(floor, wall.id)
  const part = selected?.parts[0]
  /* 不替代整轴共墙、补墙收段或开口分支的专用规划 */
  if (!part || part.closedSides !== 1 || selected.parts.length !== 1) return
  /* 两端各有两条外臂时需按共墙核验两侧完整闭环，不能退化成单侧围合 */
  if (part.start.arms.length === 3 && part.end.arms.length === 3) return
  const links: EndLink[] = []
  const roles = new Map<string, 'stretch' | 'fixed'>()
  const affected = new Set([wall.id])
  for (const endpoint of ['start', 'end'] as const) {
    const { arms, through } = part[endpoint]
    const sides = arms.filter(/** 只取主墙另一侧的入射臂 */ (arm) => arm.wallId !== wall.id)
    /* 两面邻墙必须是同一条贯通轴，不能任选一面或移动锁定的外墙转角 */
    if (
      sides.length !== 1 &&
      !(
        sides.length === 2 &&
        through.length === 1 &&
        through[0]!.every(/** 贯通轴不能包含主墙 */ (arm) => arm.wallId !== wall.id)
      )
    )
      return
    for (const arm of sides) {
      const neighbor = snapshot.nodes[arm.wallId] as WallNode
      if (neighbor.curveOffset || neighbor.cutBridge) return
      const body = arm.at === 'body'
      if (body && (sides.length !== 2 || sides[0]!.wallId !== sides[1]!.wallId)) return
      if (affected.has(neighbor.id) && !body) return
      affected.add(neighbor.id)
      roles.set(neighbor.id, body ? 'fixed' : 'stretch')
      links.push({ neighbor, endpoint, neighborEndpoint: arm.at, fixed: arm.toward })
    }
  }

  const context = wallMoveSupport(wall, snapshot, { nodesByLevel, footprints }, affected, roles)
  return context && { links, roles, ...context }
}

/** 从 snapshot 中按 affected 和 roles 复核 wall 的联动组，按楼层接角再取两圈固定墙作为远端收口依据 */
function wallMoveSupport(
  wall: WallNode,
  snapshot: SceneSnapshot,
  { nodesByLevel, footprints }: Pick<ReturnType<typeof getFloorContext>, 'nodesByLevel' | 'footprints'>,
  affected: ReadonlySet<string>,
  roles: ReadonlyMap<string, 'stretch' | 'fixed' | 'translate'>,
) {
  const fixed: WallNode[] = []
  const support: WallNode[] = []
  const seen = new Set(affected)
  let frontier = [...affected]
  let branched = false
  for (let depth = 0; depth <= 2; depth++) {
    const next: string[] = []
    for (const id of frontier) {
      const source = snapshot.nodes[id] as WallNode
      const plan: WallFootprint | undefined = footprints.get(id)
      if (!plan?.joinedWallIds) return
      if (depth === 0) branched ||= plan.joinedWallIds.size > 2 || roles.get(id) === 'fixed'
      if (depth <= 1) {
        if (source.height !== wall.height || nodesByLevel.get(id)?.length) return
        if (roles.get(id) === 'fixed') {
          if (plan.sideEdges?.length !== 4) return
        } else if (!plan.arcBand && !hasFullFaces(source, plan)) return
      }
      for (const adjacent of plan.joinedWallIds) {
        if (seen.has(adjacent)) continue
        seen.add(adjacent)
        next.push(adjacent)
        const other = snapshot.nodes[adjacent] as WallNode
        if (depth === 0) fixed.push(other)
        else support.push(other)
      }
    }
    if (!branched) return
    frontier = next
  }
  return { fixed, support }
}

type EndLink = {
  neighbor: WallNode
  endpoint: 'start' | 'end'
  neighborEndpoint: 'start' | 'end' | 'body'
  fixed: FloorPlanPoint
}

/** wall 是主墙，corner 提供邻墙与固定点，footprints 用于检查原接角，network 表示允许沿贯通轴滑动 */
function prepareEndMove(
  wall: WallNode,
  corner: {
    links: EndLink[]
    opposite?: WallNode
    chain?: WallNode[]
    concave?: boolean
    branched?: boolean
    forward?: boolean
  },
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
  network = false,
) {
  const { links, opposite } = corner
  const main = getWallGeometry(wall)
  const back = opposite && getWallGeometry(opposite)
  if (!main || (opposite && !back)) return { status: 'invalid' as const, reason: '墙段尺寸无效' }

  const [nx, nz] = main.normal
  const length = main.length
  const neighbors = [
    ...new Set(links.map(/** 墙身两臂只订阅同一面原墙 */ ({ neighbor }) => neighbor)),
  ]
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
  let oblique = network || !!corner.chain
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
    if (!network && !corner.concave && guides.length && sign !== guides[0]!.sign)
      return { status: 'invalid' as const, reason: '两侧邻墙须朝同一侧延伸' }
    const right = isRightAngle(main.normal, side.normal)
    const farRight = !!back && isRightAngle(back.normal, side.normal)
    if (wall.curveOffset && !right)
      return { status: 'invalid' as const, reason: '推弧墙需要相邻墙的轴线或弦线垂直于主弦' }
    if (corner.branched && (!right || !farRight))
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
  if (oblique && !network) {
    const local = [wall, ...neighbors, ...(corner.chain ?? (opposite ? [opposite] : []))]
    for (const original of local) {
      if (!original.curveOffset && !hasFullFaces(original, footprints.get(original.id)))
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
    /* 同一贯通轴的两臂共享一次求交结果，避免各自计算引入微缝 */
    let previous: EndLink['endpoint'] | undefined
    for (const { endpoint, dx, dz } of guides) {
      if (previous === endpoint) continue
      previous = endpoint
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
      ((!oblique || wall.curveOffset) && Math.abs(a.length - length) > wallJunctionTolerance)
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
      if (network && hasShortPart([{ start: next, end: fixed }], true))
        return { status: 'invalid' as const, reason: '推移后邻墙余段不足 1 厘米' }
      /* 未切开的贯通墙只移动临时接点，不修改原墙的两个端点 */
      if (neighborEndpoint === 'body') continue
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
    /* 首项始终为主墙，自由端切割段没有需要伸缩的邻墙 */
    return {
      status: 'candidate',
      replacements: replacements as [WallNode, ...WallNode[]],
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
  const context = getFloorContext(snapshot, registry)
  const { nodesByLevel, footprints } = context
  const originalPlan: WallFootprint | undefined = footprints.get(wall.id)
  const curved = !!wall.curveOffset
  const bridge = originalPlan?.curveBridgeId
  /* 直墙参与弧墙收口时不能套用纯直墙推移，短连接段仍由下方规则检查 */
  if (!curved && originalPlan?.curveWallId && !bridge)
    return { status: 'invalid' as const, reason: '当前直弧接角暂不支持单独推移直墙' }
  if (bridge && bridge !== wall.id)
    return {
      status: 'invalid' as const,
      blockedId: bridge,
      reason: `连接墙 ${bridge} 仍为弧墙，请先拉直再推移`,
    }
  /* 弧墙只移动正式弦端，不参与共线合段、补墙和回齐删段 */
  if (curved && !originalPlan?.curveWallId)
    return { status: 'invalid' as const, reason: '未找到完整的弧墙接角' }
  const rooms = getRoomWallEdit(nodesByLevel.get(wall.parentId)!)
  /* 分两笔接通的共墙仍是一条推移轴，普通自由墙继续保留单段推移语义 */
  const roomAxis = rooms && (rooms.owners.get(wallId)?.size ?? 0) >= 2
    ? prepareSharedWallMove(wall, snapshot, nodesByLevel, footprints, rooms.owners)
    : undefined
  const runs = curved || roomAxis?.status === 'ready' ? undefined : prepareWallMoveRuns(wall, snapshot, context)
  if (runs && 'reason' in runs)
    return { status: 'invalid' as const, reason: runs.reason, blockedId: wall.id }
  const edges = runs && 'runs' in runs ? runs : undefined
  const cut = runs && 'cut' in runs ? runs.cut : undefined
  const network = edges?.snapshot ?? snapshot
  const groups = edges?.nodesByLevel ?? nodesByLevel
  const plans = edges?.footprints ?? footprints
  const corner = cut?.corner ?? getWallCorner(wall, groups, plans, curved ? 'network' : 'straight')
  /* 正式双 T 或 T/X 共墙沿用整轴推移，原弓高随选中段保留 */
  const sharedCurve = curved && (originalPlan?.joinedWallIds?.size ?? 0) >= 4
  if (curved && !sharedCurve && (!corner || corner.step || corner.branched || corner.chain))
    return { status: 'invalid' as const, reason: '推弧墙仅支持无挂载、无分支的双墙角或凸四边形' }
  const primary = roomAxis?.status === 'ready' ? roomAxis
    : corner && !corner.step
      ? prepareEndMove(wall, corner, plans)
      : (prepareSharedWallMove(wall, network, groups, plans) ??
        prepareWallSegmentMove(wall, network, groups, plans, corner?.step) ??
        prepareWallBranchMove(wall, groups, plans))
  /* 既有分段和补墙保护优先。远端有分支的闭环不要求完整借用矩形整边 */
  const branch = 'branchId' in primary && primary.branchId
    ? inspectConnections(nodesByLevel.get(wall.parentId)!, primary.branchId)
    : undefined
  /* 只有两侧均围合的正式共墙才可替代收段方案，带分支的短连接墙仍保留原拒绝原因 */
  const canKeep = primary.status !== 'ready' &&
    (!('blockedId' in primary) || (branch?.parts.length === 1 && branch.parts[0]!.closedSides === 2))
  const closed =
    !cut &&
    !curved &&
    (originalPlan?.joinedWallIds?.size ?? 0) >= 2 &&
    (corner?.branched || (canKeep && (!corner || corner.step)))
      ? closedWallGuides(wall, snapshot, context)
      : undefined
  const prepared = closed ? prepareEndMove(wall, closed, footprints, true) : primary
  if (prepared.status !== 'ready') return cut ? { ...prepared, blockedId: wall.id } : prepared
  const { plan: generate } = prepared
  const neighbors = [...prepared.neighbors]
  /* 仅更新显示的贯通墙排在真实伸缩臂之后，与 affected 顺序保持一致 */
  const previewWalls = closed
    ? neighbors.filter(/** side 是轴端固定的原墙 */ (side) => closed.roles.get(side.id) === 'fixed')
    : []
  if (previewWalls.length) {
    for (const side of previewWalls) neighbors.splice(neighbors.indexOf(side), 1)
    neighbors.push(...previewWalls)
  }
  if (cut) neighbors.push(...cut.aligned, ...cut.shorts)
  const roles = closed?.roles ?? ('roles' in prepared ? prepared.roles : undefined)
  const passive = 'passive' in prepared ? prepared.passive : undefined
  const oblique = 'oblique' in prepared && prepared.oblique
  /* 固定邻段和等长平移的端段必须能容纳新直角，斜角活动端按实际求交后的长度判断 */
  if (
    cut &&
    (cut.aligned.some(
      /** 固定邻段也要容纳新墙角 */ (side) =>
        !fitsCorner(getWallGeometry(side)!.length, wall.thickness),
    ) ||
      (!oblique && !fitsCorner(getWallGeometry(wall)!.length, wall.thickness)))
  )
    return {
      status: 'invalid' as const,
      reason: '切点两侧墙段过短，无法形成完整直角',
      blockedId: wall.id,
    }
  const shared = 'fixed' in prepared
  const sharedContext = prepared === roomAxis
    ? wallMoveSupport(wall, snapshot, context, new Set(roomAxis.roles.keys()), roomAxis.roles)
    : undefined
  if (prepared === roomAxis && !sharedContext)
    return { status: 'invalid' as const, reason: '共墙远端接角或挂载无法保持' }
  const support = sharedContext?.support ?? closed?.support
  const segment = !!cut || 'segment' in prepared
  let fixed =
    sharedContext?.fixed ??
    closed?.fixed ??
    cut?.fixed ??
    (shared ? prepared.fixed : (corner?.chain ?? (corner?.opposite ? [corner.opposite] : [])))
  /* 弧形邻臂伸缩后远端切向改变，对边只刷新接缝，不写入替换列表 */
  const previewBack =
    curved && neighbors.some(/** side 保持原弓高 */ (side) => side.curveOffset)
      ? corner?.opposite
      : undefined
  if (previewBack) {
    neighbors.push(previewBack)
    fixed = []
  }
  const sharedWall = !closed && corner?.branched ? corner.opposite : undefined
  if (sharedWall) {
    /* 只在按下时核对两侧闭环，预览保留共墙和所有固定墙参与收口 */
    const group = prepareSharedWallMove(sharedWall, network, groups, plans)
    if (group?.status !== 'ready' || group.fixed.length !== 2)
      return { status: 'invalid' as const, reason: '外围墙需要两个完整的无分支四边形共用一面墙' }
    if (!group.whole || !group.fixed.includes(wall))
      return { status: 'invalid' as const, reason: '外围墙需要完整的整边共墙' }
    fixed = [sharedWall, ...group.neighbors, ...group.fixed].filter(
      /** source 排除已由主墙规划伸缩的两臂和主墙自身 */ (source) =>
        source !== wall && !neighbors.includes(source),
    )
  }
  /* 连续边只用于识别闭环。伸缩端、固定段、碰撞候选和草稿订阅全部还原到原 ID */
  const linked = new Map<
    string,
    NonNullable<ReturnType<typeof endPart>> & { endpoint: 'start' | 'end' }
  >()
  if (!closed && edges?.runs) {
    if (passive) return { status: 'invalid' as const, reason: '分段推移需要完整闭环' }
    const runs = edges.runs
    fixed = fixed.flatMap(/** 整条固定边保留所有原段 */ (edge) => runs.get(edge.id) ?? [edge])
    for (const [i, edge] of prepared.neighbors.entries()) {
      const parts = runs.get(edge.id)
      if (!parts) continue
      const points = [wall.start, wall.end]
      if ('segment' in prepared && prepared.alignment) {
        const short = prepared.neighbors.at(-1)!
        if (short === edge) return { status: 'invalid' as const, reason: '不能吸收已切割的连接墙' }
        points.push(short.start, short.end)
      }
      const end = endPart(parts, points)
      if (!end || roles?.get(edge.id) === 'translate')
        return { status: 'invalid' as const, reason: '无法唯一确定分段墙的伸缩端' }
      const endpoint = String(edge.start) === String(end.part[end.key]) ? 'start' : 'end'
      linked.set(edge.id, { ...end, endpoint })
      neighbors[i] = end.part
      fixed.push(...parts.filter(/** 其余段保持正式坐标 */ (part) => part !== end.part))
      const role = roles?.get(edge.id)
      if (role && roles && edge.id !== end.part.id) {
        roles.delete(edge.id)
        roles.set(end.part.id, role)
      }
    }
  }
  const sharedJoins = shared || !!sharedWall || !!cut
  if (
    sharedJoins &&
    [wall, ...neighbors, ...fixed].some(
      /** source 的原墙面若已截短，推移会改变未参与写入的对边 */ (source) =>
        !(sharedCurve && source === wall) && !hasFullFaces(source, footprints.get(source.id)),
    )
  )
    return cut
      ? { status: 'invalid' as const, reason: '原墙角已截短，无法推移选中段', blockedId: wall.id }
      : { status: 'invalid' as const, reason: '原共墙接角不完整，无法保持两侧墙面' }

  /** distance 为当前帧总位移，所有墙组共用无效输入和回原位判定 */
  function plan(distance: number):
    | { status: 'unchanged' }
    | { status: 'invalid'; reason: string; transition?: boolean }
    | {
        status: 'candidate'
        replacements: [WallNode, ...WallNode[]]
        addition?: WallNode
        additions?: WallNode[]
        deletionId?: string
        deletionIds?: string[]
        previewOnly?: WallNode[]
      } {
    if (!Number.isFinite(distance)) return { status: 'invalid' as const, reason: '推墙距离无效' }
    if (Math.abs(distance) < 1e-6) return { status: 'unchanged' as const }
    const result: ReturnType<typeof plan> = generate(distance)
    if (result.status !== 'candidate') return result
    if (closed) {
      if (hasShortPart(result.replacements, true))
        return { status: 'invalid', reason: '推移后墙段不足 1 厘米' }
      if (previewWalls.length)
        result.previewOnly = previewWalls.map(
          /** 保留原 ID 和端点，预览使用独立对象 */ (side) => ({ ...side }),
        )
    }
    if (previewBack) result.previewOnly = [{ ...previewBack }]
    if (cut) {
      const moved = result.replacements[0]
      const resolved = cut.resolve(moved, distance)
      if (resolved.reason !== undefined) return { status: 'invalid', reason: resolved.reason }
      const { additions, deletionIds, stretched, flush, offset } = resolved
      /* 同侧伸缩保持原有起点臂、终点臂顺序，不能因某一臂可收段而交换身份 */
      if (stretched.length)
        result.replacements.splice(resolved.startsAtCut ? 1 : 2, 0, ...stretched)
      if (
        hasShortPart([...additions, ...result.replacements]) ||
        (!flush && !fitsCorner(Math.abs(offset), wall.thickness)) ||
        !fitsCorner(getWallGeometry(moved)!.length, wall.thickness)
      )
        return { status: 'invalid', reason: '连接墙过短，无法保持完整接角',
          transition: !flush && !fitsCorner(Math.abs(offset), wall.thickness) }
      return {
        ...result,
        additions,
        deletionIds,
        addition: additions.length === 1 ? additions[0] : undefined,
        previewOnly: cut.aligned.map(/** 中心线固定，仅替换接角显示 */ (side) => ({ ...side })),
      }
    }
    if (!linked.size) return result
    for (const [i, edge] of result.replacements.entries()) {
      const end = linked.get(edge.id)
      if (!end) continue
      const next = edge[end.endpoint]
      if (!end.fits(next, wall.thickness))
        return { status: 'invalid', reason: '不能越过切点或截短墙角' }
      result.replacements[i] = { ...end.part, [end.key]: next }
    }
    if (result.previewOnly) {
      result.previewOnly = result.previewOnly.map(
        /** 固定端只更新接角 */ (edge) => ({
          ...(linked.get(edge.id)?.part ?? edge),
        }),
      )
    }
    return result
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
      if ((curved || bounds.footprint?.arcBand) && snapshot.nodes[nodeId]?.type === wall.type)
        planarArcs.set(nodeId, { ...bounds, y: [0, 1] })
    }
    /* 大步拖动可能多次复核同一组障碍。按实际墙带范围筛占用，中心线接点独立复用固定链索引 */
    const query = obstacles.length > 32 ? createSegmentRangeQuery(obstacles.map(
      /** item 的范围包含弧带与真实接角，序号保留同层冲突提示顺序 */ (item, order) => ({
        start: [item.bounds.x[0], item.bounds.z[0]] as const,
        end: [item.bounds.x[1], item.bounds.z[1]] as const,
        item, order,
      }),
    )) : undefined
    const walls = otherWalls.length > 32 ? indexWallChain(otherWalls, footprints) : undefined
    return { obstacles, planarArcs, query, walls }
  }

  /** distance 是本次总位移，整组候选先一起收口，冲突时仍提供真实轮廓供预览 */
  function validate(distance: number) {
    const result = plan(distance)
    if (result.status !== 'candidate') return result
    const { replacements, addition, deletionId, previewOnly } = result
    const affected: typeof replacements = previewOnly
      ? [...replacements, ...previewOnly]
      : replacements
    /* 既有错台仍返回单段，统一为同一批候选后逐墙检查 */
    const additions = result.additions ?? (addition ? [addition] : [])
    const deletionIds = result.deletionIds ?? (deletionId ? [deletionId] : [])
    const candidates = additions.length ? [...affected, ...additions] : affected
    const local = fixed.length ? [...candidates, ...fixed] : candidates
    const joined = buildJoinedWallPlans(
      support?.length ? [...local, ...support] : local,
    )
    /* 支撑墙的外侧接缝可能不完整，不能覆盖其正式轮廓或排除其碰撞 */
    if (support)
      for (const side of support) {
        const original = footprints.get(side.id)
        if (original) joined.set(side.id, original)
        else joined.delete(side.id)
      }
    /* 冲突预览也必须保留所有接角，包括邻墙固定端与对边的接缝 */
    for (const candidate of local) {
      const footprint = joined.get(candidate.id)
      if (passive && !hasBranchJoin(candidate, local, footprint))
        return { status: 'invalid' as const, reason: '推墙后无法保留原分支接角' }
      if (
        !footprint ||
        (passive
          ? !hasBranchOutline(footprint)
          : !footprint.arcBand && getSimpleRingWinding(footprint.outer) !== 1)
      )
        return { status: 'invalid' as const, reason: '无法生成有效的接角轮廓' }
      if (
        oblique &&
        !footprint.arcBand &&
        (closed?.roles.get(candidate.id) === 'fixed'
          ? footprint.sideEdges?.length !== 4 || !hasBranchOutline(footprint)
          : !hasFullFaces(candidate, footprint))
      )
        return { status: 'invalid' as const, reason: '墙面净长不足，无法保持完整斜接' }
      if (closed || curved || sharedJoins || corner?.chain) {
        /* 补墙改变了原 T 接，按候选的精确端点复核实际接缝，未动的远端继续核对原轮廓 */
        if (segment && (moving.has(candidate.id) || additions.includes(candidate))) {
          if (
            !hasFullFaces(candidate, footprint) ||
            !hasSegmentJoins(candidate, local, footprint.joinedWallIds)
          )
            return { status: 'invalid' as const, reason: '连接墙过短或接角不完整' }
          continue
        }
        const original: WallFootprint | undefined = footprints.get(candidate.id)
        const ids = original?.joinedWallIds
        if (
          !ids ||
          ids.size !== footprint.joinedWallIds?.size ||
          [...ids].some(/** id 必须仍在同一接缝 */ (id) => !footprint.joinedWallIds?.has(id)) ||
          (sharedJoins && !footprint.arcBand && !hasFullFaces(candidate, footprint))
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
    const { obstacles, planarArcs, query, walls } = occupancy
    const preview = {
      replacements,
      affected,
      addition,
      additions,
      deletionId,
      deletionIds,
      footprints: joined,
    }
    const groupBounds = []
    for (const candidate of candidates) {
      const footprint = joined.get(candidate.id)!
      /* 凹闭环或共墙任一侧非邻边贴合都会切断通道或合死凹口 */
      if (closed || cut || corner?.concave || sharedWall || (shared && prepared.whole)) {
        for (const other of local) {
          if (other.id === candidate.id || footprint.joinedWallIds?.has(other.id)) continue
          if (wallOutlinesTouch(footprint.outer, joined.get(other.id)!.outer))
            return { status: 'invalid' as const, reason: '非相邻墙面接触，无法保留凹口或通道净空' }
        }
      }
      const previous = footprints.get(candidate.id)
      const contacts = walls ? new Map([[wall.parentId, walls.candidates(candidate)]]) : external
      const relation = getWallIndependence(candidate, contacts, footprints)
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
      const planar = curved || planarArcs.size ? { ...bounds, y: [0, 1] as const } : bounds
      if (curved) {
        /* 旧墙组已排除，必须用本帧真实弧带复查接缝以外的相交 */
        for (const other of groupBounds)
          if (overlapsFloorVolumes(planar, other))
            return { status: 'invalid' as const, reason: '推移后墙带相交，请回拖' }
        groupBounds.push(planar)
      }
      let nominal: ReturnType<typeof getWallCurveFootprint>
      const nearby = query ? query({
        start: [bounds.x[0], bounds.z[0]], end: [bounds.x[1], bounds.z[1]],
      }, wallJunctionTolerance).sort(/** 多个冲突仍按正式顺序报告 */ (a, b) => a.order - b.order)
        .map(/** 取出原始三维范围 */ ({ item }) => item) : obstacles
      for (const obstacle of nearby) {
        const arc = planarArcs.get(obstacle.nodeId)
        let contact = false
        if (arc && footprint.arcBand && !footprint.joinedWallIds?.has(obstacle.nodeId)) {
          nominal ??= getWallCurveFootprint(candidate)
          contact = hasUnjoinedCurveContact(
            candidate,
            nominal!,
            bounds,
            snapshot.nodes[obstacle.nodeId] as WallNode,
            arc,
          )
        }
        if (!contact && !overlapsFloorVolumes(arc ? planar : bounds, arc ?? obstacle.bounds))
          continue
        /* 仅被动伸缩的邻墙沿用绘墙规则，旧占地内未扩大的历史穿透不阻塞其他编辑 */
        if (
          candidate.id !== wall.id &&
          !footprint.arcBand &&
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
    const change = rooms?.update(replacements, footprints, additions, deletionIds)
    if (change?.reason) return { status: 'invalid' as const, reason: change.reason }
    return {
      ...preview, status: 'clear' as const,
      roomArea: change?.roomArea,
      roomMeasurements: change?.roomMeasurements,
      roomReplacement: change?.roomReplacements?.length === 1 ? change.roomReplacements[0] : undefined,
      roomReplacements: change?.roomReplacements ?? [],
    }
  }

  const alignment = cut ? cut.alignment : 'segment' in prepared ? prepared.alignment : undefined
  return {
    status: 'ready' as const,
    neighbor: neighbors[0]!,
    neighbors,
    roles,
    segment,
    cutEnd: !!cut,
    middle: cut?.aligned.length === 2,
    alignment,
    plan,
    validate,
  }
}
