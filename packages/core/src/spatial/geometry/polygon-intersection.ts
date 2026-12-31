/** 计算两个楼层多边形的平面交叠面积，保留所有分片并扣除各自内孔 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { intersection } from 'polyclip-ts'
import type { FloorPlanPolygon } from '../collision/polygon.js'

/** a、b 是同一坐标系下已验证的简单多边形，返回平方坐标单位的面积，求交失败时不猜测结果 */
export function getPolygonIntersectionArea(a: FloorPlanPolygon, b: FloorPlanPolygon) {
  const [x, z] = a.outer[0]!
  /** polygon 使用共同局部原点，避免远坐标下的面积抵消 */
  function local(polygon: FloorPlanPolygon) {
    return [polygon.outer, ...(polygon.holes ?? [])].map(
      /** ring 是外环或孔，裁剪库接受不重复首点的输入 */
      (ring) => ring.map(/** u、v 为楼层坐标 */ ([u, v]): [number, number] => [u - x, v - z]),
    )
  }
  let parts
  try {
    parts = intersection(local(a), local(b))
  } catch {
    return
  }
  let twice = 0
  for (const part of parts) {
    for (const [i, ring] of part.entries()) {
      let sum = 0
      let previous = ring.at(-1)!
      for (const point of ring) {
        sum += previous[0] * point[1] - previous[1] * point[0]
        previous = point
      }
      twice += i === 0 ? Math.abs(sum) : -Math.abs(sum)
    }
  }
  if (Number.isFinite(twice) && twice >= 0) return twice / 2
}
