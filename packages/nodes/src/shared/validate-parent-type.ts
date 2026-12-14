/** 校验空间层级与构件的父节点类型 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import type { z } from 'zod'

/* 检查 document 中 node 的父节点是否符合 expectedType，通过 context 报告归属错误 */
export function validateParentType(
  node: BaseNode,
  document: SceneSnapshot,
  context: z.RefinementCtx,
  expectedType: string,
): void {
  const parent = node.parentId === null ? undefined : document.nodes[node.parentId]

  if (parent?.type !== expectedType) {
    context.addIssue({
      code: 'custom',
      path: ['nodes', node.id, 'parentId'],
      message: `节点「${node.id}」的父节点必须是「${expectedType}」`,
      params: {
        code: 'invalid_parent_type',
        nodeId: node.id,
        parentId: node.parentId,
        expectedType,
      },
    })
  }
}
