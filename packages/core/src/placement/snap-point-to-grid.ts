/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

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
