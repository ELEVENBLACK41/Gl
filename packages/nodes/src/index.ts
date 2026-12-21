/** 公开空间层级与通用构件的纯数据能力 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

export { getBlockDisplayBounds } from './block/display-bounds.js'
export {
  type BlockNode,
  BlockNodeSchema,
  blockDefinition,
  type CreateBlockNodeInput,
  createBlockNode,
  extrudeBlockSelection,
  getBlockRotation,
  migrateBoxNodes,
  resolveBlockSelection,
  rotateBlockComponents,
  scaleBlockComponents,
  translateBlockComponents,
} from './block/index.js'
export { buildingDefinition } from './building/definition.js'
export { type BuildingNode, BuildingNodeSchema } from './building/schema.js'
export { createDefaultScene } from './create-default-scene.js'
export { levelDefinition } from './level/definition.js'
export { getLevelHeight } from './level/height.js'
export { type LevelNode, LevelNodeSchema } from './level/schema.js'
export { validateParentType } from './shared/validate-parent-type.js'
export { siteDefinition } from './site/definition.js'
export { type SiteNode, SiteNodeSchema } from './site/schema.js'
export { validateBuildingDocument } from './validate-building-document.js'
