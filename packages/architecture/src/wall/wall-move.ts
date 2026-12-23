/** 从等高直墙的 L 接生成双墙推移候选，碰撞检查与正式提交由后续步骤处理 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  type FloorPlanPoint,
  getFloorContext,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { getWallGeometry } from './geometry.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCorner, wallJunctionTolerance } from './wall-junctions.js'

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

  return { status: 'ready' as const, plan }
}
