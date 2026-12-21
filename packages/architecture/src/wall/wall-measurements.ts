/** 从正式墙带的纵向边量测 A、B 面，排除端盖、接角分界和削角 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, measurePlanSegment } from '@gl/core'
import type { WallSegment } from './geometry.js'
import type { WallFootprint } from './joins.js'

export interface WallFaceSpan extends WallSegment {
  readonly length: number
}

/** normal 指向三维材质 A 面，outer 按墙带绕序排列，sideEdges 只含纵向边的起点索引 */
export function measureWallFaces(normal: FloorPlanPoint, { outer, sideEdges }: WallFootprint) {
  const sideA: WallFaceSpan[] = []
  const sideB: WallFaceSpan[] = []
  for (const index of sideEdges ?? [0, 2]) {
    const from = outer[index]!
    const to = outer[index + 1]!
    const edge = measurePlanSegment(from, to)
    if (!edge) continue
    /* 墙带沿 B 面正向、A 面反向绕行，输出统一从原墙起点向终点读数 */
    const isA = edge.normal[0] * normal[0] + edge.normal[1] * normal[1] < 0
    const spans = isA ? sideA : sideB
    const previous = spans.at(-1)
    let start = isA ? to : from
    let end = isA ? from : to
    /* T 接背面常被临时切开，只合并共用顶点且共线的面，不能跨越支墙 */
    if (previous && (isA ? previous.start : previous.end) === from) {
      const far = isA ? previous.end : previous.start
      const distance = (far[0] - from[0]) * edge.normal[0] + (far[1] - from[1]) * edge.normal[1]
      if (Math.abs(distance) <= 1e-8) {
        spans.pop()
        if (isA) end = far
        else start = far
      }
    }
    spans.push({ start, end, length: Math.hypot(end[0] - start[0], end[1] - start[1]) })
  }
  return { sideA: sideA.reverse(), sideB }
}
