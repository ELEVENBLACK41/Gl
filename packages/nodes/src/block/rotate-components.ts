/** 围绕选择中心和指定局部轴旋转共享顶点，保持节点整体变换不变 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import type { BlockNode } from './schema.js'
import { blockSelectionPivot, type Selection } from './selection.js'
import { transformBlockVertices } from './transform-components.js'

/* 依右手系排列轴的垂直平面，局部 Y 的正向从 Z 转到 X */
const planes = { x: [1, 2], y: [2, 0], z: [0, 1] } as const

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
  /* 直接使用原角度的三角函数，避免大角度对近似 2π 取余放大误差 */
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  /* 仅在余弦仍舍入为 1 时消除整圈尾差，防止容差随累计角增长吞掉有效旋转 */
  if (cos === 1 && Math.abs(sin) <= Number.EPSILON * Math.abs(angle))
    return { success: true as const, data: source }

  const { anchor, ids } = component
  const [u, v] = planes[axis]
  return transformBlockVertices(
    source,
    ids,
    /* point 为原始局部坐标，绕轴分量直接保留，只旋转垂直平面上的偏移 */
    (point) => {
      const a = point[u] - anchor[u]
      const b = point[v] - anchor[v]
      const result: [number, number, number] = [...point]
      result[u] = anchor[u] + (a * cos - b * sin)
      result[v] = anchor[v] + (a * sin + b * cos)
      return result
    },
  )
}
