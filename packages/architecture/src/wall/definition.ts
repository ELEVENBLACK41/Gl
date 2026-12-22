/** 直墙节点的注册定义与归属约束
 *  此文件说明了墙体具备哪些能力，假设有100面墙，100面墙都有各自得数据，但是共用一份Definition定义，墙体的几何计算和楼层局部占用体计算都由Definition提供得能力
 *  类似于组件 组件是共用得只不过参数是不同得
 *
 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from '@gl/core'
import { LevelNodeSchema, validateParentType } from '@gl/nodes'
import { getWallGeometry } from './geometry.js'
import { buildJoinedWallPlans } from './joins.js'
import { buildWallPlanGeometry } from './plan.js'
import { type WallNode, WallNodeSchema } from './schema.js'

/** 直墙定义，由宿主注册后参与正式文档加载和提交校验
 *  1. type: 节点类型标识符，必须唯一
 *  2. schema: 节点数据结构的 Zod 验证器，确保节点数据符合预期
 *  3. floorplan: 提供楼层局部平面几何构建器，用于俯视图和测量工具
 *  4. getFloorPlacementVolume: 根据节点数据计算楼层局部占用体，计算构件占用的三维空间
 *  5. validateRelations: 判断构件与其他节点的关系是否合法
 *  6. satisfies 检查整个定义是否符合公共接口
 */
export const wallDefinition = {
  type: WallNodeSchema.shape.type.value, // type: 'architecture:wall' .shape取得内部各个字段得定义，再取type 继续范文value得到字符串architecture:wall
  schema: WallNodeSchema,
  floorplan: buildWallPlanGeometry, /* 墙体在 2D 平面中的表达方式 */
  placementLevel: 'parent',
  /* 菜单移动使用与 Block 共用的结构类网格和对齐线 */
  snapProfile: 'structural',
  buildFloorPlans: buildJoinedWallPlans,
  /* node 提供高度和楼层，接角墙沿正式 footprint 拉伸，独立直墙保留长方体快速路径 */
  getFloorPlacementVolume(node, footprint) {
    if (footprint) return { levelId: node.parentId, footprint, minY: 0, maxY: node.height }
    const geometry = getWallGeometry(node)
    if (!geometry) return null

    const { center, length, rotation } = geometry
    return {
      levelId: node.parentId,
      position: [center[0], 0, center[1]],
      size: [length, node.height, node.thickness],
      rotation,
    }
  },
  /* 检查 document 中直墙 node 的楼层归属，通过 context 报告错误 */
  validateRelations(node, document, context) {
    validateParentType(node, document, context, LevelNodeSchema.shape.type.value)
  },
} satisfies NodeDefinition<WallNode>
