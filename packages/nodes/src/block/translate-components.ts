/** 从按下时的 Block 和累计局部位移生成候选，失败时保留实体诊断路径 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import type { BlockNode } from './schema.js'
import { blockSelectionVertexIds, type Selection } from './selection.js'
import { transformBlockVertices } from './transform-components.js'

/* source 是已校验的源节点，selection 指定点边面，delta 为相对按下位置的局部米数 */
export function translateBlockComponents(
  source: BlockNode,
  selection: Selection,
  delta: readonly [number, number, number],
) {
  const ids = blockSelectionVertexIds(source, selection)
  if (!ids)
    return {
      success: false as const,
      issue: { path: ['selection', 'selected'], message: '所选组件不存在或已切换构件' },
    }
  for (const axis of [0, 1, 2] as const) {
    if (!Number.isFinite(delta[axis]))
      return {
        success: false as const,
        issue: { path: ['delta', axis], message: '平移距离必须是有限数值' },
      }
  }

  return transformBlockVertices(
    source,
    ids,
    /* 原始局部坐标只加一次累计位移 */
    ([x, y, z]) => [x + delta[0], y + delta[1], z + delta[2]],
  )
}
