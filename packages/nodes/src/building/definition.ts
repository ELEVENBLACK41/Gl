/** 楼栋节点的注册定义与归属约束 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from "@gl/core";
import { SiteNodeSchema } from "../site/schema.js";
import { validateParentType } from "../shared/validate-parent-type.js";
import { type BuildingNode, BuildingNodeSchema } from "./schema.js";

/* 建筑定义；只提供纯数据能力，注册行为留给宿主 */
export const buildingDefinition = {
  type: BuildingNodeSchema.shape.type.value,
  schema: BuildingNodeSchema,
  /* 校验 document 中建筑 node 的场地归属，通过 context 返回错误 */
  validateRelations(node, document, context) {
    validateParentType(
      node,
      document,
      context,
      SiteNodeSchema.shape.type.value,
    );
  },
} satisfies NodeDefinition<BuildingNode>;
