/** 在同层直墙的有限中心线上查找接点，仅为接角计算提供临时墙段 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { getWallGeometry } from './geometry.js'
import { type WallNode, WallNodeSchema } from './schema.js'

interface Axis {
  wall: WallNode
  length: number
  dx: number
  dz: number
  cuts: Map<number, { point: FloorPlanPoint }>
}

/* 与绘墙时判断墙身落点的米制容差一致，不使用屏幕吸附半径 */
const tolerance = 1e-8

/* 按沿墙距离 station 查找 axis 上已有切点，多面墙共用同一接点记录 */
function existingPoint(axis: Axis, station: number) {
  for (const [distance, cut] of axis.cuts) {
    if (Math.abs(distance - station) <= tolerance) return cut
  }
}

/* station 在 axis 端部时优先使用文档中的精确坐标 */
function endpoint(axis: Axis, station: number) {
  if (station <= tolerance) return axis.wall.start
  if (station >= axis.length - tolerance) return axis.wall.end
}

/* a、b 为包围范围相交的墙轴，按单位方向求交，仅在墙身内部追加切点 */
function intersectWalls(a: Axis, b: Axis) {
  const cross = a.dx * b.dz - a.dz * b.dx
  if (Math.abs(cross) <= 1e-10) return
  const x = b.wall.start[0] - a.wall.start[0]
  const z = b.wall.start[1] - a.wall.start[1]
  const s = (x * b.dz - z * b.dx) / cross
  const t = (x * a.dz - z * a.dx) / cross
  if (s < -tolerance || s > a.length + tolerance || t < -tolerance || t > b.length + tolerance)
    return
  const endA = endpoint(a, s)
  const endB = endpoint(b, t)
  if (endA && endB) return
  /* X 接的短臂尚未穿出对方墙带时，不切断相邻接点可用的墙长 */
  if (!endA && !endB) {
    const sine = Math.abs(cross)
    if (Math.min(s, a.length - s) * sine <= b.wall.thickness / 2) return
    if (Math.min(t, b.length - t) * sine <= a.wall.thickness / 2) return
  }
  const first = existingPoint(a, s)
  const second = existingPoint(b, t)
  const cut = first ?? second ?? { point: [a.wall.start[0] + s * a.dx, a.wall.start[1] + s * a.dz] }
  /* X 交点先于支墙被发现时，同步校正相交墙的临时坐标 */
  cut.point = endA ?? endB ?? cut.point
  if (!endA && !first) a.cuts.set(s, cut)
  if (!endB && !second) b.cuts.set(t, cut)
}

/* nodes 可跨层，沿墙中心分布较宽的方向扫描，避免逐对精算不相邻的墙 */
export function* wallJunctionSegments(nodes: readonly Readonly<BaseNode>[]) {
  const axes: Axis[] = []
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (const node of nodes) {
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = WallNodeSchema.parse(node)
    const geometry = getWallGeometry(wall)
    if (!geometry) continue
    const { length, normal } = geometry
    axes.push({ wall, length, dx: normal[1], dz: -normal[0], cuts: new Map() })
    const [x, z] = geometry.center
    minX = Math.min(x, minX)
    minZ = Math.min(z, minZ)
    maxX = Math.max(x, maxX)
    maxZ = Math.max(z, maxZ)
  }
  const scan = maxX - minX >= maxZ - minZ ? 0 : 1
  const other = scan === 0 ? 1 : 0
  const ranges = axes.map(
    /* axis 的有限范围用于快速排除延长线交点 */
    (axis) => {
      const { start, end } = axis.wall
      return {
        axis,
        min: Math.min(start[scan], end[scan]),
        max: Math.max(start[scan], end[scan]),
        low: Math.min(start[other], end[other]),
        high: Math.max(start[other], end[other]),
      }
    },
  )
  ranges.sort(/* 按 a、b 在扫描方向的起点排序 */ (a, b) => a.min - b.min)
  for (const [i, a] of ranges.entries()) {
    for (let j = i + 1; j < ranges.length; j++) {
      const b = ranges[j]!
      if (b.min > a.max + tolerance) break
      if (b.low > a.high + tolerance || a.low > b.high + tolerance) continue
      /* 异高交汇需要分高度拉伸，单一占地裁掉高墙会让矮墙上方出现缺口 */
      if (
        a.axis.wall.parentId !== b.axis.wall.parentId ||
        a.axis.wall.height !== b.axis.wall.height
      )
        continue
      intersectWalls(a.axis, b.axis)
    }
  }
  for (const { wall, cuts } of axes) {
    let start: FloorPlanPoint = wall.start
    for (const [, { point: end }] of [...cuts].sort(
      /* a、b 按距原墙起点的距离排序 */ ([a], [b]) => a - b,
    )) {
      yield { wall, start, end }
      start = end
    }
    yield { wall, start, end: wall.end }
  }
}
