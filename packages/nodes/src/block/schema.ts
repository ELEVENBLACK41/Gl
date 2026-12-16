/** 定义正式 Block 的放置字段、构件版本和唯一形状来源 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { z } from 'zod'
import { BoxNodeSchema } from './box-schema.js'
import { getBlockDisplayBounds } from './display-bounds.js'
import type { BlockTopology } from './topology.js'
import { checkConvexFaces } from './validate-block-convex.js'
import { scaledPositions, validateBlockOrientation } from './validate-block-orientation.js'
import { checkPrismFaces, hasSlopedFace } from './validate-block-prism.js'

/* input 是单个构件的原始拓扑，context 收集组件路径，保留已验证的组件扩展字段 */
const topology = z.transform((input, context): BlockTopology => {
  const common = validateBlockOrientation(input)
  if (!common.success) {
    for (const issue of common.error.issues) context.addIssue({ ...issue })
    return z.NEVER
  }
  const positions = scaledPositions(common.data.vertices)
  const sloped = hasSlopedFace(common.data.faces, positions)
  const check = sloped ? checkConvexFaces : checkPrismFaces
  const checked = check(common.data, positions)
  if (!checked.success) {
    for (const issue of checked.error.issues) context.addIssue({ ...issue })
    return z.NEVER
  }
  /* 新增斜面必须能进入显示缓冲，保留旧竖直拉伸体的加载范围 */
  if (sloped && !getBlockDisplayBounds(common.data.vertices)) {
    context.addIssue({ code: 'custom', path: ['vertices'], message: '凸体顶点超出三维显示范围' })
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
