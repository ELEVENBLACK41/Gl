/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */
/** 在工作面网格或有限线段上按米制步长确定落点 */

/* 将楼层局部点 [x, z] 对齐到最近格点，step 是调用方配置的正数米制间距 */
export function snapPointToGrid(
  [x, z]: readonly [number, number],
  step: number,
): readonly [number, number] {
  const stepsPerMeter = 1 / step
  return [
    Math.round(x * stepsPerMeter) / stepsPerMeter,
    Math.round(z * stepsPerMeter) / stepsPerMeter,
  ]
}

/* projected 是中心线上的垂足；从 start 沿墙按 step 米取最近档位，末端 end 也可精确连接 */
export function snapAlongSegment(
  projected: readonly [number, number],
  start: readonly [number, number],
  end: readonly [number, number],
  step: number,
): readonly [number, number] {
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)
  const along = Math.hypot(projected[0] - start[0], projected[1] - start[1])
  const station = Math.round(along / step) * step
  /* 世界坐标相减的舍入误差可能使末档略短于实际墙长，此时直接复用端点 */
  const tolerance = 4 * Number.EPSILON * Math.max(length, Math.abs(start[0]), Math.abs(start[1]), Math.abs(end[0]), Math.abs(end[1]))
  if (length - station <= tolerance || length - along <= Math.abs(station - along) + tolerance) return end
  if (station === 0) return start
  const t = station / length
  return [start[0] + dx * t, start[1] + dz * t]
}
