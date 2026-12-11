/** 校验多边形墙路径的追加和闭合，并从点列派生墙段 */
/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type { WallSegment } from './geometry.js'

/* a、b 是同一楼层坐标系的两个取点 */
function samePoint(a: FloorPlanPoint, b: FloorPlanPoint) {
  return a[0] === b[0] && a[1] === b[1]
}

/* 返回点 c 相对 a 到 b 的有向面积的两倍 */
function turn(a: FloorPlanPoint, b: FloorPlanPoint, c: FloorPlanPoint) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

/* a、b、c 来自米制网格，用相对容差吸收小数坐标的叉积误差 */
function turnSign(a: FloorPlanPoint, b: FloorPlanPoint, c: FloorPlanPoint) {
  const value = turn(a, b, c)
  const tolerance =
    1e-10 * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - a[0], c[1] - a[1])
  return Math.abs(value) <= tolerance ? 0 : Math.sign(value)
}

/* 已共线的 point 落在 a 到 b 的闭区间内时，两线段有公共点 */
function between(a: FloorPlanPoint, b: FloorPlanPoint, point: FloorPlanPoint) {
  return (point[0] - a[0]) * (point[0] - b[0]) <= 0 && (point[1] - a[1]) * (point[1] - b[1]) <= 0
}

/* 检查 a 到 b 与 c 到 d 是否穿越、相切或重叠 */
function intersects(a: FloorPlanPoint, b: FloorPlanPoint, c: FloorPlanPoint, d: FloorPlanPoint) {
  const abc = turnSign(a, b, c)
  const abd = turnSign(a, b, d)
  const cda = turnSign(c, d, a)
  const cdb = turnSign(c, d, b)
  return (
    (abc * abd < 0 && cda * cdb < 0) ||
    (abc === 0 && between(a, b, c)) ||
    (abd === 0 && between(a, b, d)) ||
    (cda === 0 && between(c, d, a)) ||
    (cdb === 0 && between(c, d, b))
  )
}

/* a 到 b 再到 c 共线时，检查相邻边是否折返重叠 */
function doublesBack(a: FloorPlanPoint, b: FloorPlanPoint, c: FloorPlanPoint) {
  return (
    turnSign(a, b, c) === 0 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0
  )
}

/* 判断从 a 到 b 的已有墙是否阻碍 draft，首尾共端点允许连接，折返重叠仍拒绝 */
export function crossesWallPolygonDraft(a: FloorPlanPoint, b: FloorPlanPoint, draft: readonly WallSegment[]) {
  for (const { start, end } of draft) {
    if (samePoint(a, start) || samePoint(a, end)) {
      if (doublesBack(samePoint(a, start) ? end : start, a, b)) return true
    } else if (samePoint(b, start) || samePoint(b, end)) {
      if (doublesBack(samePoint(b, start) ? end : start, b, a)) return true
    } else if (intersects(a, b, start, end)) return true
  }
  return false
}

export type PolygonPointResult =
  | { kind: 'append' | 'close' | 'borrowed-close' }
  | { kind: 'invalid'; reason: string }

/* points 是此前逐点校验过的开放点列，point 是本次吸附落点 */
export function validateWallPolygonPoint(
  points: readonly FloorPlanPoint[],
  point: FloorPlanPoint,
): PolygonPointResult {
  if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
    return { kind: 'invalid', reason: '落点坐标无效' }
  }
  const [first, second] = points
  const last = points.at(-1)
  if (!first || !last) return { kind: 'append' }
  if (samePoint(last, point)) return { kind: 'invalid', reason: '落点与上一顶点重合' }
  const closes = samePoint(first, point)
  if (closes && points.length < 3) return { kind: 'invalid', reason: '至少需要三个顶点才能闭合' }
  if (
    !closes &&
    points.some(
      /* candidate 是当前草稿中已经固定的顶点 */
      (candidate) => samePoint(candidate, point),
    )
  )
    return { kind: 'invalid', reason: '落点与已有顶点重合' }

  const previous = points.at(-2)
  if (
    (previous && doublesBack(previous, last, point)) ||
    (closes && second && doublesBack(last, first, second))
  ) {
    return { kind: 'invalid', reason: '墙段与相邻边重叠' }
  }

  let twiceArea = 0
  let areaScale = 0
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    if (closes) {
      twiceArea += turn(first, a, b)
      areaScale +=
        Math.hypot(a[0] - first[0], a[1] - first[1]) * Math.hypot(b[0] - first[0], b[1] - first[1])
    }
    if (i === points.length - 2 || (closes && i === 0)) continue
    if (intersects(a, b, last, point)) return { kind: 'invalid', reason: '墙段与已有边相交' }
  }
  if (
    closes &&
    (!Number.isFinite(twiceArea) || Math.abs(twiceArea) <= Number.EPSILON * 32 * areaScale)
  ) {
    return { kind: 'invalid', reason: '多边形面积无效' }
  }
  return { kind: closes ? 'close' : 'append' }
}

/* points 按取点顺序排列，closed 为真时补上末点回首点的墙段 */
export function buildPolygonWallSegments(
  points: readonly FloorPlanPoint[],
  closed = false,
): WallSegment[] {
  const segments: WallSegment[] = []
  const limit = closed && points.length >= 3 ? points.length : points.length - 1
  for (let i = 0; i < limit; i++) {
    const start = points[i]!
    const end = points[(i + 1) % points.length]!
    if (!samePoint(start, end)) segments.push({ start, end })
  }
  return segments
}

/* points 是逐点校验过的开放草稿，point 是最终落点；合法闭合时按绘制方向给出全部墙段 */
export function planWallPolygonClosure(points: readonly FloorPlanPoint[], point: FloorPlanPoint) {
  const [first, second] = points
  const last = points.at(-1)
  const splitsFirst = points.length >= 3 && first && second && last &&
    !samePoint(first, point) && !samePoint(second, point) &&
    turnSign(first, second, point) === 0 && between(first, second, point)

  /* 末段沿首边进入 P 时必与 AP 或 PB 重叠 */
  if (splitsFirst && turnSign(first, second, last) === 0) {
    return { kind: 'invalid' as const, reason: '墙段与首边重叠' }
  }
  const ring = splitsFirst ? [point, ...points.slice(1)] : points
  const result = validateWallPolygonPoint(ring, point)
  if (result.kind === 'invalid') return result
  if (result.kind !== 'close') return { kind: 'append' as const }

  const segments = buildPolygonWallSegments(ring, true)
  if (splitsFirst) {
    return { kind: 'split-close' as const, segments: [{ start: first, end: point }, ...segments] }
  }
  return { kind: 'close' as const, segments }
}
