/** 从 Block 底面外环派生楼层局部二维轮廓，保留节点原点和凹口 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */
import {
  CONTACT_TOLERANCE,
  type FloorPlacementVolume,
  type FloorPlanPoint,
  type FloorPlanRing,
  getAxisAlignedBounds,
  getVolumeCorners,
} from '@gl/core'
import type { BlockNode } from './schema.js'
import { getBlockPrismProfile } from './validate-block-prism.js'

/* outer 从最小 X、最小 Z 起步，只有局部轴对齐的矩形才能直接复用节点朝向 */
function isLocalRectangle(outer: FloorPlanRing) {
  if (outer.length !== 4) return false
  const [a, b, c, d] = outer
  return a![1] === b![1] && b![0] === c![0] && c![1] === d![1] && d![0] === a![0]
}

/* 对比重建值 actual 和真实投影 expected，只允许浮点舍入误差，且不得超过米制接触容差 */
function sameCoordinate(actual: number, expected: number) {
  const rounding = Number.EPSILON * Math.max(1, Math.abs(expected))
  return Math.abs(actual - expected) <= Math.min(rounding, CONTACT_TOLERANCE)
}

/* node 已按对应版本解析。拓扑按底面实际位置与高度派生占用 */
export function getBlockPlacementVolume(node: BlockNode): FloorPlacementVolume {
  const { parentId: levelId, position, rotation } = node

  const { outer, minY, maxY } = getBlockPrismProfile(node.topology)
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  const bottom = position[1] + minY
  const top = position[1] + maxY

  /* dx、dz 是相对节点原点的局部偏移，绕 Y 旋转后平移到楼层 */
  function toFloorPoint([dx, dz]: FloorPlanPoint): FloorPlanPoint {
    return [position[0] + dx * cos + dz * sin, position[2] - dx * sin + dz * cos]
  }

  const points = outer.map(toFloorPoint)
  if (isLocalRectangle(outer)) {
    const [left, back] = outer[0]!
    const [right, front] = outer[2]!
    const width = right - left
    const depth = front - back
    const height = maxY - minY
    const [x, z] = toFloorPoint([left + width / 2, back + depth / 2])
    const box = {
      levelId,
      position: [x, bottom, z],
      size: [width, height, depth],
      rotation,
    } as const
    /* 中心和跨度可能因舍入或溢出丢失边界，四角与顶面可还原时才使用长方体 */
    const corners = getVolumeCorners(getAxisAlignedBounds(box))
    if (
      sameCoordinate(bottom + height, top) &&
      corners.every(
        /* i 对应同一起角、同一绕向的原始投影点 */
        ([px, pz], i) => sameCoordinate(px, points[i]![0]) && sameCoordinate(pz, points[i]![1]),
      )
    )
      return box
  }
  return { levelId, footprint: { outer: points }, minY: bottom, maxY: top }
}

/* node 的二维显示直接使用占用外环，长方体与吸附查询共用同一角点顺序 */
export function buildBlockPlanGeometry(node: BlockNode) {
  const volume = getBlockPlacementVolume(node)
  if ('footprint' in volume) return [volume.footprint]
  return [{ outer: getVolumeCorners(getAxisAlignedBounds(volume)) }]
}

/* node 已通过竖直拉伸体校验，俯视只开放最高平面上的真实边，保留分片与组件 ID */
export function getBlockPlanEdges(node: BlockNode) {
  const { vertices, edges } = node.topology
  const top = vertices.reduce(
    /* height 为当前最高标高 */ (height, v) => Math.max(height, v.position[1]),
    -Infinity,
  )
  const points = new Map<string, FloorPlanPoint>()
  for (const {
    id,
    position: [x, y, z],
  } of vertices) {
    if (y === top) points.set(id, [x, z])
  }
  const result: { id: string; start: FloorPlanPoint; end: FloorPlanPoint }[] = []
  for (const {
    id,
    vertexIds: [a, b],
  } of edges) {
    const start = points.get(a)
    const end = points.get(b)
    if (start && end) result.push({ id, start, end })
  }
  return result
}
