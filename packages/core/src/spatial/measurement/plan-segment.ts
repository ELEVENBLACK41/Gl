/** 从工作面端点派生线段的米制长度、中点和单位法向 */
/* 最后修改时间：2026-12-10；Edit By 性感蟑螂-Sliye */

/* start 和 end 是同一工作面内的有向端点，退化线段没有可用的单位法向 */
export function measurePlanSegment(
  start: readonly [number, number],
  end: readonly [number, number],
) {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)
  if (!length || !Number.isFinite(length)) return null

  return {
    length,
    center: [start[0] + dx / 2, start[1] + dz / 2] as const,
    normal: [-dz / length, dx / length] as const,
  }
}
