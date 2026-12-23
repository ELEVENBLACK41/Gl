/**
 * AABB碰撞粗检测 + SAT旋转矩形精确检测
 * AABB ： Axis-Aligned Bounding Box，轴对齐包围盒
 * SAT ： Separating Axis Theorem，分离轴定理
 * OBB ： Oriented Bounding Box，有向包围盒
 * 现阶段算法是 粗检测AABB + SAT精确检测，通过AABB快速排除距离较远的构件，再通过SAT判断两个具有实际朝向得矩形是否相交
 * SAT 的基本原理是将两个矩形分别投影到它们的长轴，宽轴上，只要找到一条投影互不重叠的轴，就可以确定两个矩形分离
 *
 *
 * 同层摆放先用轴对齐包围盒筛选，再检查旋转占地的分离轴 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  type BoxBounds,
  type ConvexBounds,
  type FloorBounds,
  getVolumeCorners,
  overlaps,
} from './aabb.js'
import { overlapsArcBand } from './arc-band.js'
import { overlapsPolygons } from './polygon.js'
import { overlapsCompound, overlapsPolyhedra } from './polyhedron.js'

/* 将 other 投影到 base 的局部长宽轴，两轴都重叠才通过该矩形的分离轴检查 */
function overlapsLocalAxes(base: BoxBounds, other: BoxBounds) {
  const [x, , z] = base.volume.position
  const [otherX, , otherZ] = other.volume.position
  const dx = otherX - x
  const dz = otherZ - z
  /* 绕 Y 轴旋转后，局部 X 和 Z 轴在楼层平面上的方向为 (cos, -sin) 和 (sin, cos) */
  const localX = dx * base.cos - dz * base.sin
  const localZ = dx * base.sin + dz * base.cos
  const cos = Math.abs(base.cos * other.cos + base.sin * other.sin)
  const sin = Math.abs(base.cos * other.sin - base.sin * other.cos)
  const [width, , depth] = base.volume.size
  const [otherWidth, , otherDepth] = other.volume.size
  const radiusX = (otherWidth / 2) * cos + (otherDepth / 2) * sin
  const radiusZ = (otherWidth / 2) * sin + (otherDepth / 2) * cos

  return (
    overlaps([-width / 2, width / 2], [localX - radiusX, localX + radiusX]) &&
    overlaps([-depth / 2, depth / 2], [localZ - radiusZ, localZ + radiusZ])
  )
}

/* first 和 second 共用 AABB 粗筛，仅含凸多面体的组合进入三维精判 */
export function overlapsFloorVolumes(
  first: FloorBounds | ConvexBounds,
  second: FloorBounds | ConvexBounds,
): boolean {
  if (
    !overlaps(first.y, second.y) ||
    !overlaps(first.x, second.x) ||
    !overlaps(first.z, second.z)
  ) {
    return false
  }
  /* 双弧时两侧都以完整弧带复核对侧的局部凸片，避免采样接缝随参数顺序改变结论 */
  if ('footprint' in first && first.footprint?.arcBand) {
    const hit = overlapsArcBand(
      first.footprint.outer,
      first.footprint.arcBand,
      first.y,
      second,
      overlapsFloorVolumes,
    )
    if (hit || !('footprint' in second && second.footprint?.arcBand)) return hit
  }
  if ('footprint' in second && second.footprint?.arcBand)
    return overlapsArcBand(
      second.footprint.outer,
      second.footprint.arcBand,
      second.y,
      first,
      overlapsFloorVolumes,
    )
  /* 先排除整体包围盒，再逐片复用三维判定，不能把俯视轮廓沿高度填实 */
  if (('parts' in first && first.parts) || ('parts' in second && second.parts))
    return overlapsCompound(first, second)
  if ('convex' in first) return overlapsPolyhedra(first, second)
  if ('convex' in second) return overlapsPolyhedra(second, first)
  if (first.footprint || second.footprint) {
    return overlapsPolygons(
      first.footprint ?? { outer: getVolumeCorners(first) },
      second.footprint ?? { outer: getVolumeCorners(second) },
    )
  }
  return (
    (first.volume.rotation === 0 || overlapsLocalAxes(first, second)) &&
    (second.volume.rotation === 0 || overlapsLocalAxes(second, first))
  )
}
