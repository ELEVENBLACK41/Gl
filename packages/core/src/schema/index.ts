/* 最后修改时间：2026-10-30；Edit By 性感蟑螂-Sliye */

import { z } from "zod";

/*
      ******  基础节点契约  ******
 * 每一个通用系统节点，至少需要具备一下的信息
 * 定义各类节点共有的数据字段，具体构件通过 extend 补充自身参数
 * 父节点是否存在、归属是否合法及是否成环，由后续文档级校验负责
 */
export const BaseNodeSchema = z.object({
  id: z.string().min(1, "节点 ID 不能为空"),
  type: z.string().min(1, "节点类型不能为空"),
  parentId: z.string().min(1, "父节点 ID 不能为空").nullable(),
});

export type BaseNode = z.infer<typeof BaseNodeSchema>;

/*
      ******  场景 Scene  ******
 * 定义场景文档的最小结构，作为后续保存与加载的数据基础。
 * 当前只校验通用字段；构件参数和节点关系的完整校验在后续步骤接入。
 */
export const SceneDocumentSchema = z.strictObject({
  /* 文件格式版本，用于识别兼容性和后续迁移，不表示编辑次数。 */
  schemaVersion: z.literal(1),
  /* 所有长度统一使用米，构件参数沿用此单位。 */
  units: z.literal("meters"),
  /* 按节点 ID 索引；保留具体构件的扩展字段，避免解析时丢失参数。 */
  nodes: z.record(z.string().min(1), BaseNodeSchema.loose()),
  /* 保存场地根节点的 ID；是否存在及是否为合法场地由文档关系校验负责。 */
  rootNodeIds: z.array(z.string().min(1, "根节点 ID 不能为空")),
});

export type SceneDocument = z.infer<typeof SceneDocumentSchema>;
