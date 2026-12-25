/** 识别单个 T/X 接点并规划两轴联动，区分已拆墙段和仅在墙身形成的临时分段 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, type FloorPlanPolygon, getSimpleRingWinding } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { getWallGeometry } from './geometry.js'
import type { WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import {
  getWallIndependence,
  hasShortPart,
  wallJunctionSegments,
  wallJunctionTolerance,
} from './wall-junctions.js'

/** a 和 b 必须是同一正式端点或同一临时切点，不合并近邻 */
function samePoint(a: FloorPlanPoint, b: FloorPlanPoint) {
  return a[0] === b[0] && a[1] === b[1]
}

type Axis = NonNullable<ReturnType<typeof getWallGeometry>>

/** a、b 已共用接点，以短臂远端到长轴的米制侧距吸收大坐标舍入 */
function parallel(a: Axis, b: Axis) {
  const sine = Math.abs(a.normal[0] * b.normal[1] - a.normal[1] * b.normal[0])
  return sine <= 1e-10 || sine * Math.min(a.length, b.length) <= wallJunctionTolerance
}

/** footprint 必须覆盖 group 中除 source 外的每个相邻 ID，不能只生成局部接角 */
export function hasBranchJoin(
  source: WallNode,
  group: readonly WallNode[],
  footprint?: WallFootprint,
) {
  const joined = footprint?.joinedWallIds
  return (
    joined &&
    group.every(/** other 是同一接点的原墙 */ (other) => other === source || joined.has(other.id))
  )
}

/** 贯通墙的 sideEdges 先沿 B 面、再反向沿 A 面排列，按原起终点还原两臂各自的占地 */
export function getBranchRings({ outer, sideEdges }: WallFootprint) {
  if (sideEdges?.length !== 4) return [outer]
  /* 连续侧共用纵边端点，有缺口的一侧在两条纵边之间多出一个接缝点 */
  const b = (sideEdges[0]! + 1 + sideEdges[1]!) / 2
  const a = (sideEdges[2]! + 1 + sideEdges[3]!) / 2
  const shared = samePoint(outer[b]!, outer[a]!)
  return [
    [...outer.slice(0, b + 1), ...outer.slice(shared ? a + 1 : a)],
    outer.slice(b, shared ? a : a + 1),
  ]
}

/** rings 是被动轴的原占地，T 接去掉两臂的内部共边，额外复核横跨旧分界的历史重叠 */
function includeContinuousSide(rings: (readonly FloorPlanPoint[])[]) {
  const [a, b] = rings
  if (!a || !b) return rings
  for (const [index, point] of a.entries()) {
    const next = a[(index + 1) % a.length]!
    const reverse = b.findIndex(
      /** other 和后一点必须与第一臂的共边反向，X 接只有共点 */ (other, i) =>
        samePoint(other, next) && samePoint(b[(i + 1) % b.length]!, point),
    )
    if (reverse < 0) continue
    const first = [...a.slice(index + 1), ...a.slice(0, index + 1)]
    const second = [...b.slice(reverse + 1), ...b.slice(0, reverse + 1)]
    return [...rings, [...first, ...second.slice(1, -1)]]
  }
  return rings
}

/** footprint 中贯通 X 墙的两块占地只在交点相接，两臂必须分别成环 */
export function hasBranchOutline(footprint: WallFootprint) {
  return getBranchRings(footprint).every(
    /** ring 是从原端点到接点的一臂 */ (ring) => getSimpleRingWinding(ring) === 1,
  )
}

/** 从同一快照的 nodesByLevel 和 footprints 识别 wall 的单个两轴接点，推墙和调厚共用原墙顺序 */
export function getWallBranch(
  wall: WallNode,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
) {
  const unsupported = {
    status: 'invalid',
    reason: '仅支持无挂载的等高直墙端接或单个两轴 T/X 接点',
  } as const
  const main = getWallGeometry(wall)
  const relation = getWallIndependence(wall, nodesByLevel, footprints)
  const ids = relation.connectedWallIds
  if (!main || wall.curveOffset || relation.hasAttachments || !ids.length || ids.length > 3)
    return unsupported
  const neighbors = (nodesByLevel.get(wall.parentId) ?? [])
    .filter(/** node 只取直接相接的原墙 */ (node): node is WallNode => ids.includes(node.id))
    .sort(/** a、b 以稳定 ID 排序，不依赖文档枚举顺序 */ (a, b) => a.id.localeCompare(b.id))
  const group = [wall, ...neighbors]
  for (const side of neighbors) {
    if (side.curveOffset || side.height !== wall.height) return unsupported
    const adjacent = getWallIndependence(side, nodesByLevel, footprints)
    if (
      adjacent.hasAttachments ||
      adjacent.connectedWallIds.some(
        /** id 不能指向组外的其他接点 */ (id) => id !== wall.id && !ids.includes(id),
      )
    )
      return unsupported
  }

  /* 用正式接角的临时分段识别公共点，贯通墙仍只有一个 ID */
  const arms = [...wallJunctionSegments(group)].filter(
    /** 与正式接角一致，只跳过切点舍入后 start 和 end 完全相同的临时段 */
    ({ start, end }) => !samePoint(start, end),
  )
  if (arms.length < 3 || arms.length > 4 || hasShortPart(arms)) return unsupported
  const first = arms[0]!
  const shared = [first.start, first.end].find(
    /** point 必须同时落在每一臂的端点 */ (point) =>
      arms.every(
        /** arm 为接点到远端的有向区间 */ (arm) =>
          samePoint(arm.start, point) || samePoint(arm.end, point),
      ),
  )
  if (!shared) return unsupported
  const joint = shared

  const roles = new Map<string, 'translate' | 'stretch' | 'fixed'>()
  let along = main
  let cross: Axis | undefined
  for (const source of group) {
    const axis = getWallGeometry(source)
    if (!axis || !hasBranchJoin(source, group, footprints.get(source.id))) return unsupported
    if (parallel(main, axis)) {
      if (axis.length > along.length) along = axis
      roles.set(source.id, 'translate')
    } else {
      if (cross && !parallel(cross, axis)) return unsupported
      if (!cross || axis.length > cross.length) cross = axis
      const end = samePoint(source.start, joint) || samePoint(source.end, joint)
      roles.set(source.id, end ? 'stretch' : 'fixed')
    }
  }
  if (!cross) return unsupported
  /* 两轴各有正负两个方向，每个方向最多一臂，排除近似共线但同向重叠的分支 */
  const directions = new Set<string>()
  for (const arm of arms) {
    const far = samePoint(arm.start, joint) ? arm.end : arm.start
    const moving = roles.get(arm.wall.id) === 'translate'
    const [x, z] = moving ? along.normal : cross.normal
    const station = (far[0] - joint[0]) * z - (far[1] - joint[1]) * x
    directions.add(`${moving}:${Math.sign(station)}`)
  }
  if (directions.size !== arms.length) return unsupported
  return { status: 'ready' as const, joint, neighbors, group, roles, main, along, cross }
}

/** wall 为选中墙，nodesByLevel 和 footprints 来自按下时的同一快照 */
export function prepareWallBranchMove(
  wall: WallNode,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
) {
  const branch = getWallBranch(wall, nodesByLevel, footprints)
  if (branch.status !== 'ready') return branch
  const { joint, neighbors, group, roles, main, along, cross } = branch

  /* 两轴优先用长臂定向，主墙存储方向仍决定推移正负 */
  const [ax, az] = along.normal
  const sign = Math.sign(ax * main.normal[0] + az * main.normal[1])
  const nx = ax * sign
  const nz = az * sign
  const depth = cross.normal[1] * nx - cross.normal[0] * nz
  if (Math.abs(depth) < 0.1 - 1e-10)
    return { status: 'invalid' as const, reason: '两轴近乎平行，无法稳定推墙' }
  const dx = cross.normal[1] / depth
  const dz = -cross.normal[0] / depth

  /** distance 是主墙法向总位移，公共点沿另一条轴滑动，两轴分别保留原来的分段顺序 */
  function plan(distance: number) {
    const next: [number, number] = [joint[0] + dx * distance, joint[1] + dz * distance]
    if (samePoint(next, joint)) return { status: 'unchanged' as const }
    const replacements: WallNode[] = []
    for (const source of group) {
      const translate = roles.get(source.id) === 'translate'
      /** point 为原端点，只有推墙轴的外端随主墙平移 */
      function move(point: [number, number]): [number, number] {
        if (samePoint(point, joint)) return next
        return translate ? [point[0] + nx * distance, point[1] + nz * distance] : point
      }
      /* 贯通墙的端点虽未变，接缝已变，两个视口都要使用候选轮廓 */
      const candidate = { ...source, start: move(source.start), end: move(source.end) }
      for (const key of ['start', 'end'] as const) {
        const original = source[key]
        if (samePoint(original, joint)) continue
        const end = candidate[key]
        const x = end[0] - next[0]
        const z = end[1] - next[1]
        const ux = original[0] - joint[0]
        const uz = original[1] - joint[1]
        if (x * ux + z * uz <= 0 || hasShortPart([{ start: next, end }], true))
          return { status: 'invalid' as const, reason: '接点不能越过远端或留下不足 1 厘米的墙段' }
        const longer = Math.max(Math.hypot(x, z), Math.hypot(ux, uz))
        if (Math.abs(x * uz - z * ux) > wallJunctionTolerance * longer)
          return { status: 'invalid' as const, reason: '当前位移无法保持原墙轴线' }
      }
      replacements.push(candidate)
    }
    return {
      status: 'candidate',
      replacements: replacements as [WallNode, WallNode, ...WallNode[]],
    } as const
  }

  const passive = includeContinuousSide(
    neighbors.flatMap(
      /** side 只收集另一条轴上的原墙带，接点滑动后占用可能来自相邻分段 */ (side) =>
        roles.get(side.id) === 'translate' ? [] : getBranchRings(footprints.get(side.id)!),
    ),
  )
  return { status: 'ready' as const, neighbors, roles, passive, plan }
}
