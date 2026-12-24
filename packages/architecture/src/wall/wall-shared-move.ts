/** 识别整边共墙两侧的多边形及已分段的矩形闭环，按原墙身份规划整组推移 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  type FloorPlanPolygon,
  getSimpleRingWinding,
  type SceneSnapshot,
} from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { getWallGeometry } from './geometry.js'
import type { WallFootprint } from './joins.js'
import type { WallNode } from './schema.js'
import { getWallIndependence, hasShortPart, wallJunctionTolerance } from './wall-junctions.js'

/** a、b 必须是正式分段共享的精确端点，不把临时切点当成独立的共用段 */
function samePoint(a: FloorPlanPoint, b: FloorPlanPoint) {
  return a[0] === b[0] && a[1] === b[1]
}

/** wall 为选中的公共段，snapshot、nodesByLevel 和 footprints 来自同一份正式文档 */
export function prepareSharedWallMove(
  wall: WallNode,
  snapshot: SceneSnapshot,
  nodesByLevel: ReadonlyMap<string, readonly Readonly<BaseNode>[]>,
  footprints: ReadonlyMap<string, FloorPlanPolygon>,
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
  if (direct.length < 4) return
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
  if (
    new Set(arms.map(/** arm 的接点必须覆盖整条公共轴 */ (arm) => String(arm.joint))).size !==
    joints.size
  )
    return unsupported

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
    if (source.height !== wall.height || source.curveOffset) return unsupported
    const relation = getWallIndependence(source, nodesByLevel, footprints)
    if (
      relation.hasAttachments ||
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
