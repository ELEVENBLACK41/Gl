/** 按选择中心和局部轴倍率生成 Block 缩放候选 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import type { BlockNode } from './schema.js'
import { blockSelectionPivot, type Selection } from './selection.js'
import { transformBlockVertices } from './transform-components.js'

/* source 与 selection 固定按下时的拓扑与选择，factors 为局部 XYZ 的累计倍率 */
export function scaleBlockComponents(
  source: BlockNode,
  selection: Selection,
  factors: readonly [number, number, number],
) {
  const component = blockSelectionPivot(source, selection)
  if (!component)
    return {
      success: false as const,
      issue: { path: ['selection', 'selected'], message: '所选组件不存在或已切换构件' },
    }
  for (const axis of [0, 1, 2] as const) {
    if (!Number.isFinite(factors[axis]) || factors[axis] <= 0)
      return {
        success: false as const,
        issue: { path: ['factors', axis], message: '缩放倍率必须为有限正数，不能压平或翻转' },
      }
  }
  const { anchor, ids } = component
  return transformBlockVertices(
    source,
    ids,
    /* 保留未缩放分量的原始精度，单点或轴向跨度为零时自然回到原值 */
    ([x, y, z]) => [
      factors[0] === 1 ? x : anchor[0] + (x - anchor[0]) * factors[0],
      factors[1] === 1 ? y : anchor[1] + (y - anchor[1]) * factors[1],
      factors[2] === 1 ? z : anchor[2] + (z - anchor[2]) * factors[2],
    ],
  )
}
