/** 公开建筑构件渲染器与绘制预览 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { roomDefinition } from './room/definition.js'
import { getRoomLabel } from './room/label.js'
import { createLightReceivers } from './room/light-receivers.js'
import { RoomFloorRenderer, useBlockSurface } from './room/render.js'
import { wallDefinition } from './wall/definition.js'
import { WallRenderer } from './wall/render.js'

export { RoomFloorMaterialProvider } from './room/render.js'
export type { RoomLabel } from './room/label.js'
export const roomDisplay = {
  type: roomDefinition.type,
  label: getRoomLabel,
  createLightReceivers,
  useBlockSurface,
  Renderer: RoomFloorRenderer,
  plan: {
    underlay: true,
    /** 净区淡底由平面视口按主题绘制 */
    getFill: () => 'var(--editor-room-floor-plan)',
  },
} as const
export { WallMaterialProvider } from './wall/render.js'
export { WallRenderer }
export { WallSplitPreview } from './wall/split-preview.js'
export const wallDisplay = { type: wallDefinition.type, Renderer: WallRenderer }
export { WallPreview } from './wall/preview.js'
export { getWallSelection, WallPlanSelection, WallSceneSelection } from './wall/selection.js'
export { buildWallCurveFootprint, type WallCurveFootprint } from './wall/wall-curve.js'
