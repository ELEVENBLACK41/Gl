/** 注册 Block 的楼层摆放、平面几何与归属规则 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from '@gl/core'
import { LevelNodeSchema } from '../level/schema.js'
import { validateParentType } from '../shared/validate-parent-type.js'
import { buildBlockPlanGeometry, getBlockPlacementVolume } from './plan.js'
import { type BlockNode, BlockNodeSchema } from './schema.js'

/* Block 的纯数据定义；由宿主显式注册，渲染和编辑能力使用独立入口提供 */
export const blockDefinition = {
  type: BlockNodeSchema.shape.type.value,
  schema: BlockNodeSchema,
  /* node 来自正式快照或同一创建入口生成的摆放草稿 */
  floorplan(node) {
    return buildBlockPlanGeometry(node as BlockNode)
  },
  movable: 'floor',
  placementLevel: 'parent',
  snapProfile: 'structural',
  /* 与平面显示共用构件在楼层内的占用几何 */
  getFloorPlacementVolume: getBlockPlacementVolume,
  /* 检查 document 中 node 的楼层归属，通过 context 报告父节点类型错误 */
  validateRelations(node, document, context) {
    validateParentType(node, document, context, LevelNodeSchema.shape.type.value)
  },
} satisfies NodeDefinition<BlockNode>
