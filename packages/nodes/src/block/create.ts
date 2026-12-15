/** 从工具栏的长方体参数创建正式 Block */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { z } from 'zod'
import { BoxNodeSchema } from './box-schema.js'
import { type BlockNode, BlockNodeSchema } from './schema.js'
import { createBoxTopology } from './topology.js'

/* 创建参数由 Schema 推导，必须提供 parentId，身份和类型由创建入口生成 */
export type CreateBlockNodeInput = Omit<z.input<typeof BoxNodeSchema>, 'id' | 'type'>

/* 根据 input 创建长方体 Block 节点并填充默认值；只用于新建，加载已有节点使用 Schema */
export function createBlockNode(input: CreateBlockNodeInput): BlockNode {
  const { size, ...fields } = BoxNodeSchema.parse({
    ...input,
    id: `box_${globalThis.crypto.randomUUID()}`,
    type: BoxNodeSchema.shape.type.value,
  })
  return {
    ...fields,
    blockVersion: BlockNodeSchema.shape.blockVersion.value,
    topology: createBoxTopology(size),
  }
}
