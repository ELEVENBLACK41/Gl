/** 识别整边共墙两侧的多边形及已分段的矩形闭环，按原墙身份规划整组推移 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  type FloorPlanPolygon,
  getSimpleRingWinding,
  type SceneSnapshot,
} from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { type RoomNode, RoomNodeSchema } from '../room/schema.js'
import { getWallGeometry } from './geometry.js'
import type { WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import { getWallIndependence, hasShortPart, wallJunctionTolerance } from './wall-junctions.js'

/** a、b 必须是正式分段共享的精确端点，不把临时切点当成独立的共用段 */
function samePoint(a: FloorPlanPoint, b: FloorPlanPoint) {
  return a[0] === b[0] && a[1] === b[1]
}

/** 补墙后按 group 的真实端点核对 wall 的新接缝 joined，不允许漏接或新增墙身交点 */
export function hasSegmentJoins(wall: WallNode, group: readonly WallNode[], joined?: ReadonlySet<string>) {
  if (!joined) return false
  for (const other of group) {
    if (other === wall) continue
    const touches =
      samePoint(wall.start, other.start) || samePoint(wall.start, other.end) ||
      samePoint(wall.end, other.start) || samePoint(wall.end, other.end)
    if (touches !== joined.has(other.id)) return false
  }
  return true
}

/** wall 为公共段，snapshot、nodesByLevel 和 footprints 来自同一文档。roomAxis 允许已认领共墙保留内部直通切点 */
export function prepareSharedWallMove(
  wall: WallNode,
  snapshot: SceneSnapshot,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
  roomAxis?: ReadonlyMap<string, ReadonlySet<RoomNode>>,
) {
  /** source 只沿原接角查找局部候选，最后再用有限中心线核对整组连接 */
  function adjacent(source: WallNode) {
    const plan: WallFootprint | undefined = footprints.get(source.id)
    return Array.from(
      plan?.joinedWallIds ?? [],
      /** id 由正式墙带提供 */ (id) => snapshot.nodes[id] as WallNode,
    )
  }

  const direct = adjacent(wall)
  /* 共用段两端至少各有两面邻墙，单接点留给 T/X 规划 */
  if (direct.length < 4 && !roomAxis) return
  const unsupported = {
    status: 'invalid' as const,
    reason: '共墙两侧须为无挂载、无额外分支的等高直墙闭环，局部共墙仅支持矩形',
  }
  const main = getWallGeometry(wall)
  if (!main || direct.length > 6 || direct.includes(wall)) return unsupported
  const [nx, nz] = main.normal
  /** point 相对共墙起点的有向法向距离 */
  function depth(point: FloorPlanPoint) {
    return (point[0] - wall.start[0]) * nx + (point[1] - wall.start[1]) * nz
  }
  /** point 沿共墙原方向的米制位置 */
  function station(point: FloorPlanPoint) {
    return (point[0] - wall.start[0]) * nz - (point[1] - wall.start[1]) * nx
  }

  /* 局部借墙时同轴余段随公共段一起平移，避免在两端生成断口或短桥 */
  const axis = new Set([wall])
  const transverse = new Set<WallNode>()
  /* 两侧横墙可能错位，沿同轴接点继续走到两端，不依赖当前选中的是哪一段 */
  for (const part of axis) {
    for (const side of adjacent(part)) {
      if (
        Math.abs(depth(side.start)) <= wallJunctionTolerance &&
        Math.abs(depth(side.end)) <= wallJunctionTolerance
      )
        axis.add(side)
      else transverse.add(side)
    }
  }
  const joints = new Map<string, [number, number]>()
  for (const part of axis) {
    for (const point of [part.start, part.end]) joints.set(String(point), point)
  }
  if (joints.size !== axis.size + 1) return unsupported
  const whole = axis.size === 1 && transverse.size === 4
  const slopes = new Map<string, number>()

  const arms: {
    side: WallNode
    joint: FloorPlanPoint
    far: FloorPlanPoint
    position: number
    offset: number
  }[] = []
  for (const side of transverse) {
    const atStart = joints.has(String(side.start))
    if (atStart === joints.has(String(side.end))) return unsupported
    const joint = atStart ? side.start : side.end
    const far = atStart ? side.end : side.start
    if (!whole && Math.abs(station(far) - station(joint)) > wallJunctionTolerance)
      return unsupported
    arms.push({ side, joint, far, position: station(joint), offset: depth(far) })
  }
  const supported = new Set(arms.map(/** arm 的接点覆盖公共轴上的分支 */ (arm) => String(arm.joint)))
  if (roomAxis) {
    for (const part of axis) {
      if ((roomAxis.get(part.id)?.size ?? 0) < 2) return unsupported
      const plan: WallFootprint | undefined = footprints.get(part.id)
      for (const [key, id] of plan?.continuations ?? []) {
        if (axis.has(snapshot.nodes[id] as WallNode)) supported.add(key)
      }
    }
  }
  if (supported.size !== joints.size) return unsupported

  /* 同端两臂必须反向共线，否则旧转角就是两条轴的唯一交点，矩形对角线也属于此类 */
  if (whole) {
    for (const [key, point] of joints) {
      const [a, b] = arms.filter(/** arm 只取该端的两面外墙 */ (arm) => samePoint(arm.joint, point))
      if (!a || !b) return unsupported
      const along = station(a.far) - a.position
      const other = station(b.far) - b.position
      if (
        a.offset * b.offset >= 0 ||
        Math.abs(along * b.offset - other * a.offset) >
          1e-10 * Math.hypot(along, a.offset) * Math.hypot(other, b.offset)
      )
        return { status: 'invalid' as const, reason: '共墙端点被外墙转角锁定，平推会改变外墙方向' }
      /* 用两臂固定远端确定贯通方向，按 A5 的夹角正弦判断，避免短臂舍入改变反推资格 */
      const span = a.offset - b.offset
      const run = along - other
      if (Math.abs(span) / Math.hypot(run, span) < 0.1 - 1e-10)
        return { status: 'invalid' as const, reason: '共墙与外墙近乎平行，无法稳定推墙' }
      if (wall.curveOffset && Math.abs(run / span) > 1e-10)
        return { status: 'invalid' as const, reason: '弧形共墙平推需要两端邻墙垂直于弦' }
      const slope = run / span
      slopes.set(key, Math.abs(slope) <= 1e-10 ? 0 : slope)
    }
  }

  /* 整边共墙沿两侧唯一的固定墙链闭合，局部共墙仍按原矩形区间找对边 */
  const fixed: WallNode[] = []
  const seen = new Set([...axis, ...transverse])
  for (const sign of [-1, 1]) {
    const row = arms.filter(/** arm 按主墙法向区分两侧 */ (arm) => sign * arm.offset > 0)
    row.sort(/** a、b 沿共墙方向排序 */ (a, b) => a.position - b.position)
    if (
      row.length < 2 ||
      row[0]!.position > 0 ||
      row.at(-1)!.position < main.length - wallJunctionTolerance
    )
      return unsupported
    /* 已认领的共墙按房间环序复核两侧，远端 T 接无需猜测沿哪条外墙绕回 */
    if (roomAxis) continue
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1]!
      const b = row[i]!
      if (a.position === b.position) return unsupported
      if (whole) {
        let current = a.side
        let point = a.far
        const ring = [a.joint, point]
        while (!samePoint(point, b.far)) {
          const next = adjacent(current).filter(
            /** side 只接受精确端接，墙身临时切点不能充当转角 */ (side) =>
              samePoint(side.start, point) || samePoint(side.end, point),
          )
          const source = next[0]
          if (next.length !== 1 || !source || seen.has(source)) return unsupported
          seen.add(source)
          point = samePoint(source.start, point) ? source.end : source.start
          ring.push(point)
          fixed.push(source)
          current = source
        }
        /* 远处凹边允许跨过共墙延长线，沿起点侧外墙绕回终点时，两侧简单环应反向 */
        ring.push(b.joint)
        if (getSimpleRingWinding(ring) !== -sign) return unsupported
        continue
      }
      if (Math.abs(a.offset - b.offset) > wallJunctionTolerance) return unsupported
      const backs = adjacent(a.side).filter(
        /** other 按两个远端匹配，允许反向存储 */ (other) =>
          (samePoint(other.start, a.far) && samePoint(other.end, b.far)) ||
          (samePoint(other.end, a.far) && samePoint(other.start, b.far)),
      )
      if (backs.length !== 1) return unsupported
      fixed.push(backs[0]!)
    }
  }

  const moving = [...axis, ...arms.map(/** arm 是一面伸缩墙 */ (arm) => arm.side)]
  const local = [...moving, ...fixed]
  if (hasShortPart(local)) return unsupported
  for (const source of local) {
    if (source.height !== wall.height || (source.curveOffset && source !== wall)) return unsupported
    const relation = getWallIndependence(source, nodesByLevel, footprints)
    if (relation.hasAttachments) return unsupported
    if (roomAxis) continue
    if (
      (whole &&
        relation.connectedWallIds.length !==
          (source === wall ? 4 : transverse.has(source) ? 3 : 2)) ||
      relation.connectedWallIds.some(
        /** id 必须在本次闭环内，不能漏掉墙身分支或外部接角 */ (id) =>
          !local.includes(snapshot.nodes[id] as WallNode),
      )
    )
      return unsupported
  }

  const roles = new Map<string, 'translate' | 'stretch'>()
  for (const source of moving) roles.set(source.id, axis.has(source) ? 'translate' : 'stretch')
  /** distance 为按下时起算的主墙法向总位移，每个原接点只计算一次 */
  function plan(distance: number) {
    for (const arm of arms) {
      if ((arm.offset - distance) * Math.sign(arm.offset) <= wallJunctionTolerance)
        return { status: 'invalid' as const, reason: '共墙不能越过任一侧对边' }
    }
    const shifted = new Map<string, [number, number]>()
    for (const [key, [x, z]] of joints) {
      const along = slopes.get(key) ?? 0
      shifted.set(key, [x + (nx + along * nz) * distance, z + (nz - along * nx) * distance])
    }
    if (
      whole &&
      station(shifted.get(String(wall.end))!) <= station(shifted.get(String(wall.start))!)
    )
      return { status: 'invalid' as const, reason: '共墙不能缩短至消失或翻转' }
    const replacements = moving.map(
      /** source 保留方向、ID、远端和原有扩展字段 */ (source) => ({
        ...source,
        start: shifted.get(String(source.start)) ?? source.start,
        end: shifted.get(String(source.end)) ?? source.end,
      }),
    )
    if (hasShortPart(replacements))
      return { status: 'invalid' as const, reason: '共墙推移后余段不足 1 厘米' }
    return {
      status: 'candidate' as const,
      replacements: replacements as [WallNode, WallNode, ...WallNode[]],
    }
  }

  return { status: 'ready' as const, neighbors: moving.slice(1), fixed, roles, plan, whole }
}

/** value 是文档中的 JSON 扩展数据，按值和字典键保护待退役的墙或房间 id */
export function referencesSegment(value: unknown, id: string): boolean {
  if (value === id) return true
  if (!value || typeof value !== 'object') return false
  /* 扩展字典可能直接按墙 ID 索引，数组下标不代表引用 */
  if (!Array.isArray(value) && Object.hasOwn(value, id)) return true
  return Object.values(value).some(/** item 可能是嵌套列表或关联字段 */ (item) => referencesSegment(item, id))
}

/** 删除 short 前对比保留墙 source，按 rooms 覆盖 snapshot 中已迁移的房间，action 区分合并与自动收段 */
export function segmentRemovalIssue(
  short: WallNode,
  source: WallNode,
  snapshot: SceneSnapshot,
  action: '自动收段' | '合并' = '自动收段',
  rooms?: ReadonlyMap<string, RoomNode>,
) {
  if (
    Object.keys(short).some(/** 未识别的扩展字段不能静默丢弃 */ (key) =>
      !(key === 'cutBridge' && short.cutBridge?.sourceId === source.id) &&
      !['id', 'type', 'parentId', 'start', 'end', 'height', 'thickness', 'curveOffset', 'finish'].includes(key),
    ) ||
    JSON.stringify('finish' in short ? short.finish : undefined) !==
      JSON.stringify('finish' in source ? source.finish : undefined)
  ) return `连接墙 ${short.id} 有独立属性或饰面，不能${action}`
  if (Object.values(snapshot.nodes).some(
    /** 原房间只检查迁移后的真实边界，名称和编号不是墙引用，未知扩展仍按值和字典键检查 */
    (original) => {
      if (original.id === short.id) return false
      const node = rooms?.get(original.id) ?? original
      if (node.type === RoomNodeSchema.shape.type.value) {
        const room = node as RoomNode
        for (const edge of room.edges) {
          for (const span of edge.spans) if (span.wallId === short.id) return true
        }
        for (const [key, value] of Object.entries(room)) {
          if (!Object.hasOwn(RoomNodeSchema.shape, key) && referencesSegment(value, short.id)) return true
        }
        return false
      }
      return Object.values(node).some(
        /** value 可能为直接引用或按 ID 索引的扩展字典 */ (value) => referencesSegment(value, short.id),
      )
    },
  )) return `连接墙 ${short.id} 仍被引用，不能${action}`
  return null
}

/** wall 是正式外墙段，snapshot、nodesByLevel 和 footprints 共用原墙网，step 提供外凸时隔着短墙的共墙 */
export function prepareWallSegmentMove(
  wall: WallNode,
  snapshot: SceneSnapshot,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
  step?: { shared: WallNode; short: WallNode },
) {
  /** source 按正式接角取邻墙 ID，不把临时切点当作可推墙段 */
  function joined(source: WallNode) {
    const plan: WallFootprint | undefined = footprints.get(source.id)
    return plan?.joinedWallIds
  }
  const ids = joined(wall)
  if (!ids || (ids.size !== 2 && ids.size !== 3)) return
  const adjacent = Array.from(ids, /** id 来自同层正式接角 */ (id) => snapshot.nodes[id] as WallNode)
  const shared = step?.shared ?? (ids.size === 3
    ? adjacent.find(/** 共墙两端各有两臂 */ (side) => joined(side)?.size === 4)
    : undefined)
  const group = shared && prepareSharedWallMove(shared, snapshot, nodesByLevel, footprints)
  if (!shared || group?.status !== 'ready' || group.fixed.length !== 2) {
    /* 短墙被编辑后可能已无法识别原闭环，保留直接相邻墙的禁用原因 */
    const branches: string[] = []
    for (const side of adjacent) {
      if (nodesByLevel.get(side.id)?.length)
        return { status: 'invalid' as const, blockedId: side.id, reason: `墙段 ${side.id} 有挂载，不能自动收段` }
      if ((joined(side)?.size ?? 0) > 3) branches.push(side.id)
    }
    /* 连接段与共墙都可能有四个邻居，闭环未确认时不能靠枚举顺序排除任一侧 */
    if (branches.length) {
      const blockedId = branches.sort().join('、')
      /* 只交给推墙入口复核唯一分支的共墙身份，不自动删除该段 */
      return {
        status: 'invalid' as const,
        blockedId,
        branchId: branches.length === 1 ? branches[0] : undefined,
        reason: `墙段 ${blockedId} 的分支关系不明确，不能自动收段`,
      }
    }
    return
  }
  /* 一条公共轴只接受一个正式余段，不能把对侧或墙身的临时分段当作可收掉的短墙 */
  const short = group.neighbors.find(/** 共轴余段由共墙规划确认 */ (side) => group.roles.get(side.id) === 'translate')
  if (!group.whole && (!short || group.neighbors.length !== 5 || !ids.has(short.id))) return
  if (step && step.short !== short) return
  const base = group.fixed.find(/** 本侧对边连接主墙远端 */ (side) => ids.has(side.id))
  const adjacentIds = short ? joined(short) : ids
  const aligned = group.neighbors.find(/** 另一侧固定臂 */ (side) => side !== wall && adjacentIds?.has(side.id))
  const axis = getWallGeometry(wall)
  if (!base || !aligned || !axis || group.roles.get(wall.id) !== 'stretch') return
  /* 补出的短墙继承共墙尺寸，收段时只与共墙比对。反向调厚只容许浮点舍入尾差 */
  if (short) {
    const rounding = 4 * Number.EPSILON * Math.max(short.thickness, shared.thickness)
    if (Math.abs(short.thickness - shared.thickness) > rounding)
      return { status: 'invalid' as const, blockedId: short.id, reason: `墙段 ${short.id} 与共墙厚度不同，不能自动收段` }
  }
  const [nx, nz] = axis.normal
  for (const side of [shared, ...group.neighbors, ...group.fixed]) {
    const geometry = getWallGeometry(side)
    if (!geometry) return
    if (side === short) continue
    const [x, z] = geometry.normal
    const transverse = group.fixed.includes(side) || side === shared
    if (Math.abs(transverse ? nx * x + nz * z : nx * z - nz * x) > 1e-10) return
  }
  const boundary = short ?? shared
  const atStart = samePoint(wall.start, boundary.start) || samePoint(wall.start, boundary.end)
  const joint = atStart ? wall.start : wall.end
  const far = atStart ? wall.end : wall.start
  const shortStart = samePoint(boundary.start, joint)
  const anchor = short ? (shortStart ? short.end : short.start) : joint
  const alignment = (anchor[0] - joint[0]) * nx + (anchor[1] - joint[1]) * nz
  const sharedEnd = samePoint(shared.start, joint) || samePoint(shared.start, anchor) ? 'start' : 'end'
  const baseEnd = samePoint(base.start, far) ? 'start' : 'end'
  const opposite = sharedEnd === 'start' ? shared.end : shared.start
  const width = (opposite[0] - joint[0]) * nx + (opposite[1] - joint[1]) * nz
  const neighbors = [base, shared, aligned]
  if (short) neighbors.push(short)
  /* 只在本次首次尝试收段时查找其他节点的引用，不在后续指针帧重复扫描 */
  let removalIssue: string | null | undefined
  const fixed = [...group.neighbors, ...group.fixed].filter(
    /** side 为未参与本次接角变化的三面墙 */ (side) => side !== wall && !neighbors.includes(side),
  )
  let id = `preview:${wall.id}`
  while (Object.hasOwn(snapshot.nodes, id)) id += ':'

  /** distance 为相对按下位置的总位移，按最终位置判定同侧、齐平或跨点 */
  const plan = (distance: number) => {
    const offset = distance - alignment
    const flush = Math.abs(offset) <= wallJunctionTolerance
    const reuse = short && !flush && offset * alignment < 0
    const deletionId = short && !reuse ? short.id : undefined
    if (short && deletionId) {
      if (removalIssue === undefined) removalIssue = segmentRemovalIssue(short, shared, snapshot)
      if (removalIssue) return { status: 'invalid' as const, reason: removalIssue }
    }
    const inward = !flush && offset * width > 0
    /* 这里防止轴线越过对边，异厚墙的实际净宽由整组接角和占用复核 */
    if (Math.abs(width) - distance * Math.sign(width) <= wallJunctionTolerance)
      return { status: 'invalid' as const, reason: '推墙后没有净宽或越过对边' }
    /** point 是主墙的原始端点，两条伸缩墙复用移动后的同一坐标 */
    function shift(point: FloorPlanPoint): [number, number] {
      return [point[0] + nx * distance, point[1] + nz * distance]
    }
    const moved = { ...wall, start: shift(wall.start), end: shift(wall.end) }
    /* 回齐必须复用固定端精确坐标，避免旋转墙网反算后留下微小断口 */
    const next = flush ? anchor : atStart ? moved.start : moved.end
    moved[atStart ? 'start' : 'end'] = next
    const bottom = { ...base, [baseEnd]: atStart ? moved.end : moved.start }
    const forward = (sharedEnd === 'start') === inward
    /* 只继承续接边界的尺寸和饰面，不复制挂载或节点身份 */
    const addition: WallNode | undefined = flush || reuse ? undefined : {
      id, type: shared.type, parentId: shared.parentId,
      height: shared.height, thickness: shared.thickness,
      start: forward ? anchor : next, end: forward ? next : anchor,
      ...('finish' in shared ? { finish: shared.finish } : {}),
    }
    const replacements: [WallNode, WallNode, ...WallNode[]] = [moved, bottom]
    /* 中心线固定的墙也要用新轮廓预览，但不进入正式替换列表 */
    const previewOnly = [{ ...aligned }]
    const sharedPoint = inward ? next : anchor
    if (!samePoint(shared[sharedEnd], sharedPoint)) replacements.push({ ...shared, [sharedEnd]: sharedPoint })
    else previewOnly.unshift({ ...shared })
    if (reuse && short) replacements.push({ ...short, [shortStart ? 'start' : 'end']: next })
    if (hasShortPart(addition ? [addition, ...replacements] : replacements))
      return { status: 'invalid' as const, reason: '错台推移后余段不足 1 厘米', transition: !flush && Math.abs(offset) < 0.01 }
    /* 外凸时短墙直角接主墙，内收时直角接另一侧固定臂 */
    if (!flush && Math.abs(offset) < (inward ? aligned : wall).thickness - wallJunctionTolerance)
      return { status: 'invalid' as const, reason: '连接墙过短，无法保持完整直角', transition: true }
    return { status: 'candidate' as const, replacements, addition, deletionId, previewOnly }
  }
  return { status: 'ready' as const, neighbors, fixed, plan, whole: true, segment: true, alignment }
}
