/** 直墙节点的注册定义与归属约束 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from "@gl/core";
import { LevelNodeSchema, validateParentType } from "@gl/nodes";
import { buildWallPlanGeometry } from "./plan.js";
import { type WallNode, WallNodeSchema } from "./schema.js";

/* 直墙定义，由宿主注册后参与正式文档加载和提交校验 */
export const wallDefinition = {
  type: WallNodeSchema.shape.type.value,
  schema: WallNodeSchema,
  floorplan: buildWallPlanGeometry,
  /* 检查 document 中直墙 node 的楼层归属，通过 context 报告错误 */
  validateRelations(node, document, context) {
    validateParentType(node, document, context, LevelNodeSchema.shape.type.value);
  },
} satisfies NodeDefinition<WallNode>;
