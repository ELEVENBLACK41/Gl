/** 定义当前正式场景的版本、节点索引和根列表结构 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import { z } from "zod";
import { type BaseNode, BaseNodeSchema } from "./base.js";

type SceneNode = BaseNode & Record<string, unknown>;

/* 校验并复制 JSON 扩展字段，领域参数的具体类型由各节点定义提供 */
const SceneNodeSchema: z.ZodType<SceneNode, SceneNode> = BaseNodeSchema.catchall(
  z.json().optional(),
);

/*
 ******  场景 Scene  ******
 * 定义场景文档的最小结构，作为后续保存与加载的数据基础。
 * 仅校验数据结构和字段约束；完整文档校验使用 validateSceneDocument
 */
export const SceneDocumentSchema = z.strictObject({
  /* 文件格式版本，用于识别兼容性和后续迁移，不表示编辑次数 */
  schemaVersion: z.literal(2),
  /* 所有长度统一使用米，构件参数沿用此单位 */
  units: z.literal("meters"),
  /* 按节点 ID 索引；保留具体构件的扩展字段，避免解析时丢失参数 */
  nodes: z.record(z.string().min(1), SceneNodeSchema),
  /* 保存根节点的 ID；存在性和归属由独立的文档关系校验负责 */
  rootNodeIds: z.array(z.string().min(1, "根节点 ID 不能为空")),
});

export type SceneDocument = z.infer<typeof SceneDocumentSchema>;
