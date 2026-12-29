/** 判断二维轮廓是否为简单环，并返回沿点序的绕向 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import { orient2d } from 'robust-predicates'
import { createSegmentRangeQuery } from './segment-range.js'

type Point = readonly [number, number]

/* a、b、c 为同一轴上的坐标。极端量级按 2 的幂缩放，为乘积和精度补偿留出指数空间 */
function axisUnit(a: number, b: number, c: number) {
  const magnitude = Math.max(Math.abs(a), Math.abs(b), Math.abs(c))
  if (magnitude === 0 || (magnitude >= 2 ** -400 && magnitude <= 2 ** 400)) return 1
  return 2 ** Math.min(1023, Math.floor(Math.log2(magnitude)))
}

/* 判断 c 在有向线段 a 到 b 的哪一侧，转换库的屏幕坐标约定，使逆时针为正 */
export function cornerTurn(a: Point, b: Point, c: Point) {
  const x = axisUnit(a[0], b[0], c[0])
  const y = axisUnit(a[1], b[1], c[1])
  const determinant = -orient2d(a[0] / x, a[1] / y, b[0] / x, b[1] / y, c[0] / x, c[1] / y)
  return determinant === 0 ? 0 : Math.sign(determinant)
}

/* 判断已知共线的 point 是否落在端点 a 和 b 之间，包含端点 */
function containsCollinearPoint(a: Point, b: Point, point: Point) {
  return (
    point[0] >= Math.min(a[0], b[0]) &&
    point[0] <= Math.max(a[0], b[0]) &&
    point[1] >= Math.min(a[1], b[1]) &&
    point[1] <= Math.max(a[1], b[1])
  )
}

/* 判断线段 a 到 b 与 c 到 d 是否相交、接触或共线重叠 */
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point) {
  /* 任一坐标轴上的区间分离时，跳过四次精确方向计算 */
  if (
    Math.max(a[0], b[0]) < Math.min(c[0], d[0]) ||
    Math.max(c[0], d[0]) < Math.min(a[0], b[0]) ||
    Math.max(a[1], b[1]) < Math.min(c[1], d[1]) ||
    Math.max(c[1], d[1]) < Math.min(a[1], b[1])
  )
    return false
  const abc = cornerTurn(a, b, c)
  const abd = cornerTurn(a, b, d)
  const cda = cornerTurn(c, d, a)
  const cdb = cornerTurn(c, d, b)
  return (
    (abc * abd < 0 && cda * cdb < 0) ||
    (abc === 0 && containsCollinearPoint(a, b, c)) ||
    (abd === 0 && containsCollinearPoint(a, b, d)) ||
    (cda === 0 && containsCollinearPoint(c, d, a)) ||
    (cdb === 0 && containsCollinearPoint(c, d, b))
  )
}

/* ring 首点只记录一次，逆时针返回 1，顺时针返回 -1，退化、自交或回折返回 0 */
export function getSimpleRingWinding(ring: readonly Point[]) {
  const length = ring.length
  if (length < 3) return 0
  /* 小轮廓直接比较，长环只精查主轴投影重叠的非相邻边 */
  const query =
    length > 32
      ? createSegmentRangeQuery(
          ring.map(/** start 与下一点组成第 index 条边 */ (start, index) => ({
            start,
            end: ring[(index + 1) % length]!,
            index,
          })),
        )
      : undefined
  let extreme = ring[0]!
  let direction = 0
  for (const [index, start] of ring.entries()) {
    const end = ring[(index + 1) % length]!
    const next = ring[(index + 2) % length]!
    if (start[0] === end[0] && start[1] === end[1]) return 0
    const turn = cornerTurn(start, end, next)
    if (!Number.isFinite(turn)) return 0
    if (turn === 0 && !containsCollinearPoint(start, next, end)) return 0

    /* 最左且最低的角点必为凸角，直接取其转向可避免有向面积求和时的抵消 */
    if (end[0] < extreme[0] || (end[0] === extreme[0] && end[1] <= extreme[1])) {
      extreme = end
      direction = turn
    }

    /* 相邻边已检查回折，其余边接触或相交都会破坏简单环 */
    const limit = index === 0 ? length - 1 : length
    if (query) {
      for (const other of query({ start, end })) {
        if (other.index <= index + 1 || other.index >= limit) continue
        if (segmentsIntersect(start, end, other.start, other.end)) return 0
      }
    } else {
      for (let other = index + 2; other < limit; other++) {
        if (segmentsIntersect(start, end, ring[other]!, ring[(other + 1) % length]!)) return 0
      }
    }
  }
  return direction
}
