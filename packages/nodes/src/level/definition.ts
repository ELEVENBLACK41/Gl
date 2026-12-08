/** 楼层节点的注册定义与归属约束 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from "@gl/core";
import { BuildingNodeSchema } from "../building/schema.js";
import { validateParentType } from "../shared/validate-parent-type.js";
import { type LevelNode, LevelNodeSchema } from "./schema.js";

/* 楼层定义；后续建筑构件沿用相同的公共定义契约接入 */
export const levelDefinition = {
  type: LevelNodeSchema.shape.type.value,
  schema: LevelNodeSchema,
  /* 校验 document 中楼层 node 的建筑归属，通过 context 返回错误 */
  validateRelations(node, document, context) {
    validateParentType(
      node,
      document,
      context,
      BuildingNodeSchema.shape.type.value,
    );
  },
} satisfies NodeDefinition<LevelNode>;
