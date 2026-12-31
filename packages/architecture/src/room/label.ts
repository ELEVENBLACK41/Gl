/** 由正式房间和当前净区生成双视口共用的标签读数，保留未舍入的面积 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import type { RoomNode } from './schema.js'
import type { RoomMeasurement } from './validate-room-document.js'

/** node 是已匹配到净区的正式房间，measurement 可来自当前墙体手势 */
export function getRoomLabel(node: SceneSnapshot['nodes'][string], measurement: RoomMeasurement) {
  const { id, name, number, ceiling } = node as RoomNode
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0
  const title = name?.trim() || undefined
  const areaText = measurement.area.toFixed(1) + ' m²'
  return {
    id,
    number,
    title,
    areaText,
    description: [`Room ${number}`, title, areaText].filter(Boolean).join(' · '),
    color: `var(--editor-room-dot-${(hash >>> 0) % 6})`,
    /** 锚点抬到室内中上部，斜视时仍按该高度投影 */
    lift: ceiling.height * 0.65,
    area: measurement.area,
    anchor: measurement.anchor,
    footprint: measurement.footprint,
  }
}

export type RoomLabel = ReturnType<typeof getRoomLabel>
