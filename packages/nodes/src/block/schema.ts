/** 定义正式 Block 的放置字段、构件版本和唯一形状来源 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { z } from 'zod'
import { BoxNodeSchema } from './box-schema.js'
import type { BlockTopology } from './topology.js'
import { validateBlockPrism } from './validate-block-prism.js'

/* input 是单个构件的原始拓扑，context 收集组件路径，保留已验证的组件扩展字段 */
const topology = z.transform((input, context): BlockTopology => {
  const checked = validateBlockPrism(input)
  if (!checked.success) {
    for (const issue of checked.error.issues) context.addIssue({ ...issue })
    return z.NEVER
  }
  return input as BlockTopology
})

export const BlockNodeSchema = BoxNodeSchema.omit({ size: true })
  .extend({
    blockVersion: z.literal(1),
    topology,
    /* 文档会合并原始扩展字段，禁止旧尺寸随提交回流 */
    size: z.never().optional(),
  })
  .refine(
    /* node 即使显式传入 undefined 也不能包含旧字段 */
    (node) => !Object.hasOwn(node, 'size'),
    { path: ['size'], message: '拓扑版本不能同时保存尺寸' },
  )

export type BlockNode = z.infer<typeof BlockNodeSchema>
