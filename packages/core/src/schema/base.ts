/* 最后修改时间：2026-11-03；Edit By 性感蟑螂-Sliye */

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
