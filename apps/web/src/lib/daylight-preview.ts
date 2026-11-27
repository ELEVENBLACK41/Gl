/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { getMoonIllumination, getMoonPosition, getPosition, getTimes } from 'suncalc'

/* 北京市中心示例，场地真北为 -Z，正东为 +X */
const date = '2026-11-26'
/** 经纬度 当前设置在北京的方位 */
const latitude = 39.9042
const longitude = 116.4074
const midnight = new Date(`${date}T00:00:00+08:00`)
const events = getTimes(midnight, latitude, longitude, 0, 480)
if (!events.sunrise || !events.sunset) throw new Error('北京示例缺少当天的日出日落时刻')
export const daylightPreview = {
  label: `北京 · ${date} · 北京时间`,
  times: ['09:00', '12:00', '15:00'] as const,
  arc: {
    sunrise: Math.round((events.sunrise.getTime() - midnight.getTime()) / 60000),
    sunset: Math.round((events.sunset.getTime() - midnight.getTime()) / 60000),
  },
}

/* 将天体的 position（北起顺时针方位角和地平高度角）转为场地单位向量 */
function worldDirection(position: { azimuth: number; altitude: number }): [number, number, number] {
  const radians = Math.PI / 180
  const azimuth = position.azimuth * radians
  const altitude = position.altitude * radians
  const horizontal = Math.cos(altitude)
  return [horizontal * Math.sin(azimuth), Math.sin(altitude), -horizontal * Math.cos(azimuth)]
}

/* 按同一个北京时间 time 独立计算日月方位与可见月面的受照比例 */
export function getPreviewDaylight(time: string) {
  const instant = new Date(`${date}T${time}:00+08:00`)
  return {
    sunDirection: worldDirection(getPosition(instant, latitude, longitude)),
    moonDirection: worldDirection(getMoonPosition(instant, latitude, longitude)),
    moonFraction: getMoonIllumination(instant).fraction,
  }
}
