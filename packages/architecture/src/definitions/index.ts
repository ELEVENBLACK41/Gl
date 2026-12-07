/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */

/** 提供建筑节点定义与宿主可用的轮廓取点规则 */
import type { NodeDefinition } from "@gl/core";
import type { BaseNode, SceneDocument } from "@gl/core/schema";
import type { z } from "zod";
import {
  type BuildingNode,
  BuildingNodeSchema,
  type LevelNode,
  LevelNodeSchema,
  type SiteNode,
  SiteNodeSchema,
  type WallNode,
  WallNodeSchema,
} from "../schema/index.js";
import { buildWallPlanGeometry } from "../wall/plan.js";

export { checkPolygonPoint } from "../validation/plan-outline.js";

/* 检查 document 中 node 的父节点是否符合 expectedType，通过 context 报告归属错误 */
function validateParentType(
  node: BaseNode,
  document: Readonly<SceneDocument>,
  context: z.RefinementCtx,
  expectedType: string,
): void {
  const parent =
    node.parentId === null ? undefined : document.nodes[node.parentId];

  if (parent?.type !== expectedType) {
    context.addIssue({
      code: "custom",
      path: ["nodes", node.id, "parentId"],
      message: `节点「${node.id}」的父节点必须是「${expectedType}」`,
      params: {
        code: "invalid_parent_type",
        nodeId: node.id,
        parentId: node.parentId,
        expectedType,
      },
    });
  }
}

/* 场地定义；Schema 约束其 parentId 为 null，通用文档规则保证根节点一致性 */
export const siteDefinition = {
  type: SiteNodeSchema.shape.type.value,
  schema: SiteNodeSchema,
} satisfies NodeDefinition<SiteNode>;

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
