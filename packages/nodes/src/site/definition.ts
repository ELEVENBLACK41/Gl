/** 场地节点的注册定义与归属约束 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { NodeDefinition } from "@gl/core";
import { type SiteNode, SiteNodeSchema } from "./schema.js";

/* 场地定义；Schema 约束其 parentId 为 null，通用文档规则保证根节点一致性 */
export const siteDefinition = {
  type: SiteNodeSchema.shape.type.value,
  schema: SiteNodeSchema,
} satisfies NodeDefinition<SiteNode>;
