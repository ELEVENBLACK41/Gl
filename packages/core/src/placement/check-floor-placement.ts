/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

import type { NodeRegistry } from '../registry/registry.js'
import type { FloorPlacementVolume } from '../registry/types.js'
import type { BaseNode } from '../schema/index.js'
import type { SceneSnapshot } from '../store/scene-store.js'

const CONTACT_TOLERANCE = 1e-6

type Interval = readonly [min: number, max: number]

export type FloorPlacementResult =
  | { status: 'clear'; volume: FloorPlacementVolume }
  | { status: 'unsupported' }
  | { status: 'invalid'; reason: string }
  | { status: 'conflict'; volume: FloorPlacementVolume; nodeId: string; approximate: boolean }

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

/*
 * 用 registry 查找 candidate 和正式快照中各节点的占用体，返回同层第一个冲突
 * snapshot 已通过文档校验，movingNodeId 用于排除本次移动的原节点
 * 支持落地的候选返回本次参与判定的占用体，供编辑预览直接使用
 */
export function checkFloorPlacement(
  candidate: Readonly<BaseNode>,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  movingNodeId?: string,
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

  for (const node of Object.values(snapshot.nodes)) {
    if (node.id === movingNodeId) continue

    const otherVolume = registry.get(node.type)?.getFloorPlacementVolume?.(node)
    if (!otherVolume || otherVolume.levelId !== volume.levelId) continue

    const otherBounds = getAxisAlignedBounds(otherVolume)
    if (
      overlaps(bounds.x, otherBounds.x) &&
      overlaps(bounds.y, otherBounds.y) &&
      overlaps(bounds.z, otherBounds.z)
    ) {
      return {
        status: 'conflict',
        volume,
        nodeId: node.id,
        approximate: bounds.approximate || otherBounds.approximate,
      }
    }
  }

  return { status: 'clear', volume }
}
