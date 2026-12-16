/** 公开 Block 数据定义、创建和旧场景迁移入口 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

export { type CreateBlockNodeInput, createBlockNode } from './create.js'
export { blockDefinition } from './definition.js'
export { extrudeBlockSelection } from './extrude-face.js'
export { migrateBoxNodes } from './migrate-box-node.js'
export { rotateBlockComponents } from './rotate-components.js'
export { getBlockRotation } from './rotation.js'
export { scaleBlockComponents } from './scale-components.js'
export { type BlockNode, BlockNodeSchema } from './schema.js'
export { resolveBlockSelection } from './selection.js'
export { translateBlockComponents } from './translate-components.js'
