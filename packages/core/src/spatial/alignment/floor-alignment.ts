/**
 * 对齐算法 构件得对齐与距离测量
 * 目前两种模式 snap 和 reference,自动对齐，并生成距离辅助线，提供距离参考，保留当前位置
 * 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

type FloorPoint = readonly [x: number, z: number]
type FloorAxis = 0 | 1

interface FloorFootprint {
  x: FloorPoint
  z: FloorPoint
}

interface AlignmentMatch {
  moving: FloorPoint
  reference: FloorPoint
  delta: number
  gap: number
}

export type FloorAlignmentMode = 'snap' | 'reference'

export interface FloorAlignmentGuide {
  axis: 'x' | 'z'
  from: FloorPoint
  to: FloorPoint
  distance: number
}

export interface FloorAlignmentResult {
  offset: FloorPoint
  guides: readonly FloorAlignmentGuide[]
}

const alignmentThreshold = 0.08
const minGuideDistance = 0.005

/* 从 footprint 的楼层轴对齐占用范围提取四个对齐角点 */
function footprintCorners({ x: [minX, maxX], z: [minZ, maxZ] }: FloorFootprint): FloorPoint[] {
  return [
    [minX, minZ],
    [minX, maxZ],
    [maxX, minZ],
    [maxX, maxZ],
  ]
}

/* 在 axis 上筛选 moving 与 references，先比较垂直方向距离，再比较轴向偏差 */
function findAxisMatch(
  moving: readonly FloorPoint[],
  references: readonly FloorPoint[],
  axis: FloorAxis,
): AlignmentMatch | undefined {
  const otherAxis = axis === 0 ? 1 : 0
  let best: AlignmentMatch | undefined

  for (const anchor of moving) {
    for (const reference of references) {
      const delta = reference[axis] - anchor[axis]
      if (Math.abs(delta) > alignmentThreshold) continue
      const gap = Math.abs(reference[otherAxis] - anchor[otherAxis])
      if (!best || gap < best.gap || (gap === best.gap && Math.abs(delta) < Math.abs(best.delta))) {
        best = { moving: anchor, reference, delta, gap }
      }
    }
  }
  return best
}

/* mode 决定 moving 是否吸附到 neighbors，线段连接最终位置上双方轴对齐包围盒的 XZ 角点 */
export function resolveFloorAlignment(
  moving: FloorFootprint,
  neighbors: readonly FloorFootprint[],
  mode: FloorAlignmentMode,
): FloorAlignmentResult {
  const corners = footprintCorners(moving)
  const references = neighbors.flatMap(footprintCorners)
  const matchX = findAxisMatch(corners, references, 0)
  const matchZ = findAxisMatch(corners, references, 1)
  const offset: FloorPoint = mode === 'snap' ? [matchX?.delta ?? 0, matchZ?.delta ?? 0] : [0, 0]
  const guides: FloorAlignmentGuide[] = []

  /* 用匹配 match 和最终偏移生成 axis 对应的测量线，重合和重复线无需绘制 */
  function addGuide(axis: FloorAlignmentGuide['axis'], match: AlignmentMatch | undefined) {
    if (!match) return
    const { moving, reference } = match
    const from: FloorPoint = [moving[0] + offset[0], moving[1] + offset[1]]
    const distance = Math.hypot(reference[0] - from[0], reference[1] - from[1])
    if (
      distance < minGuideDistance ||
      (axis === 'z' && matchX?.moving === moving && matchX.reference === reference)
    ) {
      return
    }
    guides.push({ axis, from, to: reference, distance })
  }

  addGuide('x', matchX)
  addGuide('z', matchZ)
  return { offset, guides }
}
