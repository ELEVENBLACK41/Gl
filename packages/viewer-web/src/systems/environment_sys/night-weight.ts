/** 统一场景照明和构件材质的夜间权重，按需绘制时直接写入共享 uniform */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { MathUtils } from 'three'

export interface NightLighting {
  weight: { value: number }
  time: string
  sunrise: number
  sunset: number
}

/** sunHeight 为当地太阳高度角的正弦，沿用月光从地平线到约负六度的交接区间 */
export function getNightWeight(sunHeight: number) {
  return 1 - MathUtils.smoothstep(sunHeight, -0.105, 0)
}

/** 大气不可用时按当地 time 和当日 sunrise、sunset 分钟数，在日落后和日出前各过渡半小时 */
export function getFallbackNightWeight({ time, sunrise, sunset }: Omit<NightLighting, 'weight'>) {
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  return MathUtils.smoothstep(Math.max(sunrise - minutes, minutes - sunset), 0, 30)
}
