/** 公开空间层级与通用构件的纯数据能力 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

export {
  type BoxNode,
  BoxNodeSchema,
  boxDefinition,
  type CreateBoxNodeInput,
  createBoxNode,
} from './box/index.js'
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
