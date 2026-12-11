/** 从工作面线段派生长度、中点、法向和最近轴偏角 */
/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */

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

/* start、end 是有效线段的楼层局部端点，返回最近有向轴的弧度及转向线段的有符号短弧；等距时取 X 轴 */
export function measureNearestAxisAngle(
  start: readonly [number, number],
  end: readonly [number, number],
) {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  /* 小数格点相减会带入舍入误差，等长投影优先 X，真正沿 Z 的段始终取 Z */
  const x = Math.abs(dx)
  const z = Math.abs(dz)
  const tolerance = Math.max(x, z) * 1e-10
  const alongX = x >= z - tolerance
  const axis = alongX ? (dx < 0 ? Math.PI : 0) : (Math.sign(dz) * Math.PI) / 2
  const sweep = alongX
    ? Math.atan2(dz * Math.sign(dx), Math.abs(dx))
    : Math.atan2(-dx * Math.sign(dz), Math.abs(dz))
  return { axis, sweep }
}
