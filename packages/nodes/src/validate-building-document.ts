/** 声明正式建筑文档所需的最小空间骨架 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { NodeRegistry } from '@gl/core'
import { LevelNodeSchema } from './level/schema.js'
import { SiteNodeSchema } from './site/schema.js'

/* document 已通过通用关系校验，具体父级类型仍由节点校验，context 记录文档缺项 */
export const validateBuildingDocument: NonNullable<NodeRegistry['validateDocument']> = (
  document,
  context,
) => {
  const roots = document.rootNodeIds
  if (roots.length !== 1 || document.nodes[roots[0]!]!.type !== SiteNodeSchema.shape.type.value) {
    context.addIssue({
      code: 'custom',
      path: ['rootNodeIds'],
      message: '建筑文档须有唯一的场地根节点',
    })
  }
  if (
    !Object.values(document.nodes).some(
      /* 楼层的父链由注册定义校验 */ (node) => node.type === LevelNodeSchema.shape.type.value,
    )
  ) {
    context.addIssue({ code: 'custom', path: ['nodes'], message: '建筑文档至少需要一个楼层' })
  }
}
