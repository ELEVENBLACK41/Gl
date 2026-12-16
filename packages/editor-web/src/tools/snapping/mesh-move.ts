/** 在组件局部空间按累计位移或缩放倍率吸附，保留抓取偏移与未取整的原始输入 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { snapPointToGrid } from '@gl/core'
import type { MeshMoveDelta, MeshMoveDrag } from '@gl/viewer-web'
import type { GridStep } from './snapping-shortcuts'

type Index = 0 | 1 | 2
const components: Partial<Record<MeshMoveDrag['constraint'], [Index, Index?]>> = {
  x: [0],
  y: [1],
  z: [2],
  xy: [0, 1],
  xz: [0, 2],
  yz: [1, 2],
}

/* 与位移吸附共用活动轴表，constraint 为旋转或缩放时不能触发平移提交 */
export function isMeshTranslation(constraint: MeshMoveDrag['constraint']) {
  return components[constraint] !== undefined
}

/* drag 固定轴向与杆长，distance 是相对按下点的有符号距离，step 为倍率步长 */
export function resolveMeshScale(
  drag: Pick<MeshMoveDrag, 'constraint' | 'scaleLength'>,
  distance: number,
  step?: GridStep,
) {
  const { constraint, scaleLength } = drag
  if (!scaleLength) return null
  const raw = 1 + distance / scaleLength
  const factor = step ? snapPointToGrid([raw, 0], step)[0] : raw
  const factors: [number, number, number] = [1, 1, 1]
  if (constraint === 'scale-x') factors[0] = factor
  else if (constraint === 'scale-y') factors[1] = factor
  else if (constraint === 'scale-z') factors[2] = factor
  else return null
  return { factor, factors }
}

/* constraint 选择活动分量，raw 来自视口，step 为空时保持自由移动 */
export function resolveMeshMove(
  constraint: MeshMoveDrag['constraint'],
  raw: MeshMoveDelta,
  step?: GridStep,
): MeshMoveDelta {
  const indices = components[constraint]
  if (!indices) return raw
  const [first, second] = indices
  const values = [raw.local[first], second === undefined ? 0 : raw.local[second]] as const
  const [a, b] = step ? snapPointToGrid(values, step) : values
  const local: [number, number, number] = [0, 0, 0]
  local[first] = a || 0
  if (second !== undefined) local[second] = b || 0
  return { local, distance: second === undefined ? local[first] : Math.hypot(a, b) }
}
