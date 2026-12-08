/** 
 * 参照物碰撞检测
 * 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

import type { NodeRegistry } from '../registry/registry.js'
import type { FloorPlacementVolume } from '../registry/types.js'
import type { BaseNode } from '../schema/index.js'
import type { SceneSnapshot } from '../store/scene-store.js'
import {
  type FloorAlignmentMode,
  type FloorAlignmentResult,
  resolveFloorAlignment,
} from './floor-alignment.js'

const CONTACT_TOLERANCE = 1e-6

type Interval = readonly [min: number, max: number]

export type FloorPlacementResult =
  | { status: 'clear'; volume: FloorPlacementVolume; alignment?: FloorAlignmentResult }
  | { status: 'unsupported' }
  | { status: 'invalid'; reason: string }
  | {
      status: 'conflict'
      volume: FloorPlacementVolume
      nodeId: string
      approximate: boolean
      alignment?: FloorAlignmentResult
    }

/* 从 volume 的底面中心和绕 Y 轴朝向计算楼层局部轴对齐包围盒 */
function getAxisAlignedBounds(volume: FloorPlacementVolume) {
  const [x, y, z] = volume.position
  const [width, height, depth] = volume.size
  const cos = Math.abs(Math.cos(volume.rotation))
  const sin = Math.abs(Math.sin(volume.rotation))
  const halfX = (width / 2) * cos + (depth / 2) * sin
  const halfZ = (width / 2) * sin + (depth / 2) * cos

  return {
    x: [x - halfX, x + halfX] as const,
    y: [y, y + height] as const,
    z: [z - halfZ, z + halfZ] as const,
    approximate: volume.approximate === true || volume.rotation !== 0,
  }
}

/* first 和 second 的交叠长度超过米制接触容差时才算重叠 */
function overlaps(first: Interval, second: Interval) {
  return Math.min(first[1], second[1]) - Math.max(first[0], second[0]) > CONTACT_TOLERANCE
}

/* 从 snapshot 中提取 levelId 上的占用范围，排除 movingNodeId 指定的原节点 */
function* getNeighborBounds(
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  levelId: string,
  movingNodeId?: string,
) {
  for (const node of Object.values(snapshot.nodes)) {
    if (node.id === movingNodeId) continue

    const volume = registry.get(node.type)?.getFloorPlacementVolume?.(node)
    if (volume?.levelId === levelId) yield { nodeId: node.id, bounds: getAxisAlignedBounds(volume) }
  }
}

/*
 * 用 registry 查找 candidate 和正式快照中各节点的占用体，返回同层第一个冲突
 * snapshot 已通过文档校验，movingNodeId 用于排除本次移动的原节点
 * 支持落地的候选返回本次参与判定的占用体，供编辑预览直接使用
 * alignmentMode 指定是否测量或吸附，碰撞校验始终使用偏移后的占用体
 */
export function checkFloorPlacement(
  candidate: Readonly<BaseNode>,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  movingNodeId?: string,
  alignmentMode?: FloorAlignmentMode,
): FloorPlacementResult {
  const definition = registry.get(candidate.type)
  if (!definition?.getFloorPlacementVolume) return { status: 'unsupported' }

  const parsed = definition.schema.safeParse(candidate)
  if (!parsed.success) {
    return {
      status: 'invalid',
      reason: parsed.error.issues[0]?.message ?? '构件参数无效',
    }
  }

  const volume = definition.getFloorPlacementVolume(parsed.data)
  if (!volume) return { status: 'unsupported' }
  const bounds = getAxisAlignedBounds(volume)
  const neighbors = getNeighborBounds(snapshot, registry, volume.levelId, movingNodeId)
  const measured = alignmentMode ? [...neighbors] : undefined
  const alignment =
    measured && alignmentMode
      ? resolveFloorAlignment(
          bounds,
          measured.map(
            /* 对齐和碰撞复用同一批相邻构件包围盒 */
            ({ bounds }) => bounds,
          ),
          alignmentMode,
        )
      : undefined
  const [dx, dz] = alignment?.offset ?? [0, 0]
  const [x, y, z] = volume.position
  const resolvedVolume: FloorPlacementVolume =
    dx || dz ? { ...volume, position: [x + dx, y, z + dz] } : volume
  const resolvedBounds = resolvedVolume === volume ? bounds : getAxisAlignedBounds(resolvedVolume)
  const feedback = alignment ? { volume: resolvedVolume, alignment } : { volume: resolvedVolume }

  for (const { nodeId, bounds: otherBounds } of measured ?? neighbors) {
    if (
      overlaps(resolvedBounds.x, otherBounds.x) &&
      overlaps(resolvedBounds.y, otherBounds.y) &&
      overlaps(resolvedBounds.z, otherBounds.z)
    ) {
      return {
        status: 'conflict',
        ...feedback,
        nodeId,
        approximate: resolvedBounds.approximate || otherBounds.approximate,
      }
    }
  }

  return { status: 'clear', ...feedback }
}
