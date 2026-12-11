/** 将工作面交点投到有限中心线的内部 */
/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */

/* point 为表面交点，start、end 确定有限线段，端点由优先级更高的端点规则处理 */
export function projectToSegmentInterior(
  point: readonly [number, number],
  start: readonly [number, number],
  end: readonly [number, number],
) {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const t = ((point[0] - start[0]) * dx + (point[1] - start[1]) * dz) / (dx * dx + dz * dz)
  /* 网格顶点以 Float32 保存，端面交点会沿中心线产生约一个单精度舍入单位的误差 */
  const endTolerance = 2 ** -23
  return t > endTolerance && t < 1 - endTolerance ? ([start[0] + t * dx, start[1] + t * dz] as const) : null
}
