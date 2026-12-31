/** 验证太阳高度和降级时刻两条路径的夜灯交接 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { getFallbackNightWeight, getNightWeight } from '../src/systems/environment_sys/night-weight'

/** 正向、反向拖动同一高度应得到相同权重，白天和深夜保持稳定 */
test('地平线至负六度附近平滑接入夜灯', () => {
  expect([1, 0, -0.0525, -0.105, -1, -0.0525, 0].map(getNightWeight)).toEqual([
    0, 0, 0.5, 1, 1, 0.5, 0,
  ])
})

/** 改用与示例日不同的日出、日落，核对两端过渡方向及跨零点连续性 */
test('基础照明跟随宿主的日出和日落，半小时内平滑交接', () => {
  /** time 为当地时分 */
  const weight = (time: string) => getFallbackNightWeight({ time, sunrise: 360, sunset: 1140 })
  expect(['05:30', '05:45', '06:00', '18:00', '19:00', '19:15', '19:30', '23:59', '00:00'].map(weight))
    .toEqual([1, 0.5, 0, 0, 0, 0.5, 1, 1, 1])
})
