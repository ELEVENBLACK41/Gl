/** 公开建筑构件渲染器与绘制预览 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import { wallDefinition } from './wall/definition.js'
import { WallRenderer } from './wall/render.js'

export { WallMaterialProvider } from './wall/render.js'
export { WallRenderer }
export const wallDisplay = { type: wallDefinition.type, Renderer: WallRenderer }
export { WallPreview } from './wall/preview.js'
export { getWallSelection, WallPlanSelection, WallSceneSelection } from './wall/selection.js'
export { buildWallCurveFootprint, type WallCurveFootprint } from './wall/wall-curve.js'
