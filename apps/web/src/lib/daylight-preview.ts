/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { getPosition } from 'suncalc'

/* 北京市中心示例，场地真北为 -Z，正东为 +X */
const date = '2026-11-26'
export const daylightPreview = {
  label: `北京 · ${date} · 北京时间`,
  times: ['09:00', '12:00', '15:00'] as const,
}

/* time 为示例当天的北京时间，返回从场地指向太阳的世界单位向量 */
export function getPreviewSunDirection(time: string): [number, number, number] {
  const instant = new Date(`${date}T${time}:00+08:00`)
  const position = getPosition(instant, 39.9042, 116.4074)
  const radians = Math.PI / 180
  const azimuth = position.azimuth * radians
  const altitude = position.altitude * radians
  const horizontal = Math.cos(altitude)
  return [horizontal * Math.sin(azimuth), Math.sin(altitude), -horizontal * Math.cos(azimuth)]
}
