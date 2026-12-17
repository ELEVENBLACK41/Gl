/** 围绕选择中心和指定局部轴旋转共享顶点，保持节点整体变换不变 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import { componentFreedom, planes, rotatePoint } from './component-motion.js'
import { traceRotation } from './rotation-path.js'
import type { BlockNode } from './schema.js'
import { blockSelectionPivot, type Selection } from './selection.js'
import { transformBlockVertices } from './transform-components.js'

/* source 与 selection 取自按下帧，axis 为局部轴，angle 是相对抓取方向的累计弧度 */
export function rotateBlockComponents(
  source: BlockNode,
  selection: Selection,
  { axis, angle }: { axis: 'x' | 'y' | 'z'; angle: number },
) {
  const component = blockSelectionPivot(source, selection)
  if (!component)
    return {
      success: false as const,
      issue: { path: ['selection', 'selected'], message: '所选组件不存在或已切换构件' },
    }
  if (!Object.hasOwn(planes, axis))
    return {
      success: false as const,
      issue: { path: ['axis'], message: '旋转轴必须为局部 X、Y 或 Z' },
    }
  if (!Number.isFinite(angle))
    return {
      success: false as const,
      issue: { path: ['angle'], message: '旋转角度必须是有限数值' },
    }
  const { anchor, ids } = component
  if (!angle) return { success: true as const, data: source }
  const freedom = componentFreedom(source.topology, component, axis)
  if (freedom === 'fixed') return { success: true as const, data: source }
  if (freedom === 'warped')
    return { success: false as const, issue: { path: ['angle'], message: '旋转会使相邻面不共面' } }
  /* radians 始终相对按下时的正式节点，不能从上一帧继续变换 */
  function candidate(radians: number) {
    const cos = Math.cos(radians),
      sin = Math.sin(radians)
    return transformBlockVertices(
      source,
      ids,
      /* point 为原始局部顶点 */ (point) => rotatePoint(point, anchor, axis, cos, sin),
    )
  }
  const limit = traceRotation(
    source.topology,
    component,
    selection.mode === 'face' ? selection.selected : null,
    axis,
    angle,
  )
  if (!limit) {
    /* 只有连续路径通过后才消除整圈的三角函数尾差 */
    if (Math.cos(angle) === 1 && Math.abs(Math.sin(angle)) <= Number.EPSILON * Math.abs(angle))
      return { success: true as const, data: source }
    return candidate(angle)
  }
  /* 越界只返回失败，安全姿态仅供预览。靠近退化处显示或分区精度不足时退回区间内部 */
  for (const factor of [1, 0.999, 0.95, 0.5]) {
    const safe = limit.safe * factor
    if (!safe) break
    const preview = candidate(safe)
    if (preview.success && preview.data !== source)
      return {
        success: false as const,
        preview: preview.data,
        safeAngle: safe,
        issue: { path: ['angle'], message: limit.message },
      }
  }
  return { success: false as const, issue: { path: ['angle'], message: limit.message } }
}
