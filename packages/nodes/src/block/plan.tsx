/** 从 Block 拓扑派生楼层占用和俯视投影，保留斜面悬挑及竖直拉伸体凹口 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */
import {
  CONTACT_TOLERANCE,
  cornerTurn,
  type FloorPlacementVolume,
  type FloorPlanPoint,
  type FloorPlanRing,
  getAxisAlignedBounds,
  getVolumeCorners,
} from '@gl/core'
import type { BlockNode } from './schema.js'
import { getBlockPrismProfile } from './validate-block-prism.js'
import { blockShape } from './validate-block-solid.js'

/* points 为凸体局部 XZ 投影，单调链去除重复点和共线中间点，避免把斜面内部点作为吸附角 */
function convexProjection(points: FloorPlanPoint[]) {
  points.sort(/* a、b 按 X 再按 Z 排序 */ (a, b) => a[0] - b[0] || a[1] - b[1])
  /* ordered 分别按正向和反向建立半边，末点由另一半提供 */
  function chain(ordered: FloorPlanPoint[]) {
    const hull: FloorPlanPoint[] = []
    for (const point of ordered) {
      while (hull.length >= 2 && cornerTurn(hull.at(-2)!, hull.at(-1)!, point) <= 0) hull.pop()
      hull.push(point)
    }
    hull.pop()
    return hull
  }
  return [...chain(points), ...chain(points.reverse())]
}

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

/* node 已通过实体校验，倾斜凸体保留完整三维占用，竖直实体复用原轮廓与矩形快速路径 */
export function getBlockPlacementVolume(node: BlockNode): FloorPlacementVolume {
  const { parentId: levelId, position, rotation } = node

  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)

  /* dx、dz 是相对节点原点的局部偏移，绕 Y 旋转后平移到楼层 */
  function toFloorPoint([dx, dz]: FloorPlanPoint): FloorPlanPoint {
    return [position[0] + dx * cos + dz * sin, position[2] - dx * sin + dz * cos]
  }

  const { vertices, faces } = node.topology
  const shape = blockShape(node.topology)
  if (shape.kind !== 'prism') {
    const indices = new Map<string, number>()
    const projected: FloorPlanPoint[] = []
    const corners = vertices.map(
      /* 每个共享顶点只转换一次，面环保留正式拓扑顺序 */
      ({ id, position: [x, y, z] }, index) => {
        indices.set(id, index)
        projected.push([x, z])
        const [px, pz] = toFloorPoint([x, z])
        return [px, position[1] + y, pz] as const
      },
    )
    const rings = faces.map(
      /* 顶点引用已在领域校验中确认 */
      ({ vertexIds }) => vertexIds.map(/* id 对应共享顶点 */ (id) => indices.get(id)!),
    )
    if (shape.kind === 'compound') {
      const { footprint, parts } = shape.columns
      return {
        levelId,
        boundary: { vertices: corners, faces: rings },
        footprint: {
          outer: footprint.outer.map(toFloorPoint),
          holes: footprint.holes?.map(/* ring 是投影内孔 */ (ring) => ring.map(toFloorPoint)),
        },
        parts: parts.map(
          /* part 的上下端共享同一放置变换 */ (part) => ({
            faces: part.faces,
            vertices: part.vertices.map(
              /* 只在楼层变换时应用节点高度 */ ([x, y, z]) => {
                const [px, pz] = toFloorPoint([x, z])
                return [px, position[1] + y, pz] as const
              },
            ),
          }),
        ),
      }
    }
    return {
      levelId,
      footprint: { outer: convexProjection(projected).map(toFloorPoint) },
      convex: { vertices: corners, faces: rings },
    }
  }
  const { outer, minY, maxY } = getBlockPrismProfile(node.topology)
  const bottom = position[1] + minY
  const top = position[1] + maxY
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
