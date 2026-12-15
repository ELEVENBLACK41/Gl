/** 注册 Box 的楼层摆放、平面几何与归属规则 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from '@gl/core'
import { LevelNodeSchema } from '../level/schema.js'
import { validateParentType } from '../shared/validate-parent-type.js'
import { buildBoxPlanGeometry, getBlockPlacementVolume } from './plan.js'
import { type BoxNode, BoxNodeSchema } from './schema.js'

/* Box 的纯数据定义；由宿主显式注册，渲染和编辑能力使用独立入口提供 */
export const boxDefinition = {
  type: BoxNodeSchema.shape.type.value,
  schema: BoxNodeSchema,
  floorplan: buildBoxPlanGeometry,
  movable: 'floor',
  placementLevel: 'parent',
  snapProfile: 'structural',
  /* 与平面显示共用构件在楼层内的占用几何 */
  getFloorPlacementVolume: getBlockPlacementVolume,
  /* 检查 document 中 node 的楼层归属，通过 context 报告父节点类型错误 */
  validateRelations(node, document, context) {
    validateParentType(node, document, context, LevelNodeSchema.shape.type.value)
  },
} satisfies NodeDefinition<BoxNode>
