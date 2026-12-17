/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */
/** 根据构件注册能力确定楼层移动目标，提交前核对源节点并保留原高度 */

import type { FloorPlacementVolume, FloorPlanRing, NodeRegistry, SceneSnapshot } from '@gl/core'
import type { PlacementNode } from './use-node-placement'

type SceneNode = SceneSnapshot['nodes'][string]
type Position = PlacementNode['position']

export interface FloorMoveTarget {
  node: PlacementNode
  volume: FloorPlacementVolume
}

type FloorMoveResult =
  | { status: 'ready'; position: Position }
  | { status: 'unchanged' }
  | { status: 'rejected'; reason: string }

/* 检查 node 是否有默认楼层工具需要的三个有限坐标 */
function hasPosition(node: SceneNode): node is PlacementNode {
  const position = node.position
  return Array.isArray(position) && position.length === 3 && position.every(Number.isFinite)
}

/* 根据 registry 读取 node 声明的移动能力和占用体，父级须是占用体所在楼层 */
export function getFloorMoveTarget(
  node: SceneNode | undefined,
  registry: NodeRegistry,
): FloorMoveTarget | undefined {
  if (!node || !hasPosition(node)) return undefined
  const definition = registry.get(node.type)
  if (definition?.movable !== 'floor') return undefined
  const volume = definition.getFloorPlacementVolume?.(node)
  if (!volume || volume.levelId !== node.parentId) return undefined
  return { node, volume }
}

/* 比较 first 与 second 的三个坐标分量，用于核对移动手势期间的变化 */
function sameVector(first: Position, second: Position) {
  return first[0] === second[0] && first[1] === second[1] && first[2] === second[2]
}

/* 逐点比较 first 和 second，避免快照重新解析后仅因数组引用变化拒绝移动 */
function sameRing(first: FloorPlanRing, second: FloorPlanRing) {
  return (
    first.length === second.length &&
    first.every(
      /* index 对应同一条环上顶点 [x, z] 的原始顺序 */
      ([x, z], index) => x === second[index]![0] && z === second[index]![1],
    )
  )
}

/* 核对手势开始时的 source 和提交时的 current，轮廓、孔洞或高度变化均需重新取点 */
function sameVolume(source: FloorPlacementVolume, current: FloorPlacementVolume) {
  if ('boundary' in source || 'boundary' in current) {
    if (!('boundary' in source && 'boundary' in current)) return false
    const before = source.boundary,
      after = current.boundary
    /* 同一顶点集合可能形成不同的凹体，逐环确认连接关系 */
    return (
      before.vertices.length === after.vertices.length &&
      before.faces.length === after.faces.length &&
      before.vertices.every(/* p 为起始边界点 */ (p, i) => sameVector(p, after.vertices[i]!)) &&
      before.faces.every(
        /* ring 依次引用边界点 */ (ring, i) =>
          ring.length === after.faces[i]!.length &&
          ring.every(/* id 为共享顶点序号 */ (id, j) => id === after.faces[i]![j]),
      )
    )
  }
  if ('convex' in source || 'convex' in current) {
    if (!('convex' in source && 'convex' in current)) return false
    /* 相同投影下斜面仍可改变，凸体的空间范围由全部顶点确定 */
    const before = source.convex.vertices
    const after = current.convex.vertices
    return (
      before.length === after.length &&
      before.every(
        /* point 按源拓扑顺序与当前楼层坐标比较 */
        (point, i) => sameVector(point, after[i]!),
      )
    )
  }
  if ('footprint' in source || 'footprint' in current) {
    if (!('footprint' in source && 'footprint' in current)) return false
    const before = source.footprint.holes ?? []
    const after = current.footprint.holes ?? []
    return (
      source.minY === current.minY &&
      source.maxY === current.maxY &&
      sameRing(source.footprint.outer, current.footprint.outer) &&
      before.length === after.length &&
      before.every(
        /* ring 是原始内孔，index 对应当前占地内的同一孔洞 */
        (ring, index) => sameRing(ring, after[index]!),
      )
    )
  }
  return (
    sameVector(source.position, current.position) &&
    sameVector(source.size, current.size) &&
    source.rotation === current.rotation
  )
}

/*
 * 核对 source 与 currentNode 的楼层、位置和占用体，防止旧草稿覆盖新变更
 * registry 确认当前节点仍支持移动，position 提供已校验的目标 XZ
 */
export function resolveFloorMove(
  source: FloorMoveTarget,
  currentNode: SceneNode | undefined,
  position: Position,
  registry: NodeRegistry,
): FloorMoveResult {
  const current = getFloorMoveTarget(currentNode, registry)
  if (!current) return { status: 'rejected', reason: '构件已不可用，请按 Esc 取消' }

  if (
    current.node.id !== source.node.id ||
    current.node.type !== source.node.type ||
    current.volume.levelId !== source.volume.levelId ||
    !sameVector(current.node.position, source.node.position) ||
    !sameVolume(source.volume, current.volume)
  ) {
    return { status: 'rejected', reason: '构件已变化，请按 Esc 后重新移动' }
  }

  const [x, , z] = position
  const [currentX, currentY, currentZ] = current.node.position
  if (x === currentX && z === currentZ) return { status: 'unchanged' }
  return { status: 'ready', position: [x, currentY, z] }
}
