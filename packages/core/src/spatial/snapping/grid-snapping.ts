/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */
/** 网格吸附，负责将鼠标获取到得原始坐标转换成最近得网格坐标 */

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
