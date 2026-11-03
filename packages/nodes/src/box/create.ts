/* 最后修改时间：2026-11-03；Edit By 性感蟑螂-Sliye */

import type { z } from "zod";
import { type BoxNode, BoxNodeSchema } from "./schema.js";

/* 创建参数由 Schema 推导，必须提供 parentId，身份和类型由创建入口生成 */
export type CreateBoxNodeInput = Omit<
  z.input<typeof BoxNodeSchema>,
  "id" | "type"
>;

/* 根据 input 创建独立 Box 节点并填充默认值；只用于新建，加载已有节点使用 Schema */
export function createBoxNode(input: CreateBoxNodeInput): BoxNode {
  return BoxNodeSchema.parse({
    ...input,
    id: `box_${globalThis.crypto.randomUUID()}`,
    type: BoxNodeSchema.shape.type.value,
  });
}
