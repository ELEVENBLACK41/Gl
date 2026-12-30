/** 将绘制取点转换为有序墙段，派生双视口共用的预览尺寸 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import { getWallGeometry, type WallSegment } from './geometry.js'

/* first 和 opposite 为楼层局部对角，固定绕向使反向绘制时墙面朝向一致 */
export function buildRectangleWallSegments(
  first: FloorPlanPoint,
  opposite: FloorPlanPoint,
): WallSegment[] {
  const [x, z] = first
  const [u, v] = opposite
  if (x === u || z === v) return []

  const alongX: FloorPlanPoint = [u, z]
  const alongZ: FloorPlanPoint = [x, v]
  const xFirst = (u - x) * (v - z) > 0
  const second = xFirst ? alongX : alongZ
  const fourth = xFirst ? alongZ : alongX
  return [
    { start: first, end: second },
    { start: second, end: opposite },
    { start: opposite, end: fourth },
    { start: fourth, end: first },
  ]
}

interface WallPreviewPart {
  center: FloorPlanPoint
  rotation: number
  length: number
  depth: number
  opening?: readonly [length: number, depth: number]
}

/** 检查 segments 是否构成正交闭环，角度判断容纳旋转后的浮点误差 */
export function isRectangle(segments: readonly WallSegment[]) {
  let previous = segments.at(-1)
  if (segments.length !== 4 || !previous) return false
  for (const segment of segments) {
    const { start, end } = segment
    if (previous.end[0] !== start[0] || previous.end[1] !== start[1]) return false
    const dx = start[0] - previous.start[0]
    const dz = start[1] - previous.start[1]
    const ux = end[0] - start[0]
    const uz = end[1] - start[1]
    if (Math.abs(dx * ux + dz * uz) > 1e-10 * Math.hypot(dx, dz) * Math.hypot(ux, uz)) return false
    previous = segment
  }
  return true
}

/* segments 为有序中心线，thickness 为统一墙厚。正交闭环只保留外壳，避免透明墙显示内部端面 */
export function getWallPreviewParts(
  segments: readonly WallSegment[],
  thickness: number,
): WallPreviewPart[] {
  const parts: WallPreviewPart[] = []
  for (const segment of segments) {
    const geometry = getWallGeometry({ ...segment, thickness })
    if (!geometry) continue
    const { center, length, rotation } = geometry
    parts.push({ center, length, rotation, depth: thickness })
  }

  const [first, second, third, fourth] = parts
  if (!first || !second || !third || !fourth || !isRectangle(segments)) return parts

  const shell: WallPreviewPart = {
    center: [(first.center[0] + third.center[0]) / 2, (first.center[1] + third.center[1]) / 2],
    rotation: first.rotation,
    length: first.length + thickness,
    depth: second.length + thickness,
  }
  /* 窄于墙厚时两侧墙带已经相接 */
  if (first.length > thickness && second.length > thickness) {
    shell.opening = [first.length - thickness, second.length - thickness]
  }
  return [shell]
}
