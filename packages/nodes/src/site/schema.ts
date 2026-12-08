/** 场地节点的字段约束与类型 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from "@gl/core/schema";
import { z } from "zod";
import { isValidSiteBoundary } from "./site-boundary.js";

const SitePointSchema = z.tuple([z.number(), z.number()]);

/*
      *******  场地Site  *******
 * 定义建筑空间的场地根节点，复用通用节点的稳定 ID
 * 类型使用 architecture 命名空间，parentId 固定为 null，表示没有父节点
 */
export const SiteNodeSchema = BaseNodeSchema.extend({
  type: z.literal("architecture:site"),
  parentId: z.null(),
  /* 场地基准面内按边界顺序存放至少三个 [x, z] 角点，单位为米，首点只存一次，旧文档可缺省 */
  boundary: z
    .array(SitePointSchema)
    .min(3)
    .refine(isValidSiteBoundary, "场地边界不能自交、重合或退化")
    .optional(),
});

/* 从校验规则推导场地节点类型，供后续文档创建和建筑节点归属使用 */
export type SiteNode = z.infer<typeof SiteNodeSchema>;
