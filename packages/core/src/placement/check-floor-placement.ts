/** 从注册表和场景快照收集同层占用体，按对齐后的最终位置检查摆放冲突 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { NodeRegistry } from '../registry/registry.js'
import type {
  FloorPlacementVolume,
  FloorPlanGeometryBuilder,
  FloorPlanPoint,
  FloorPlanPolygon,
} from '../registry/types.js'
import type { BaseNode } from '../schema/index.js'
import {
  type FloorAlignmentMode,
  type FloorAlignmentResult,
  resolveFloorAlignment,
} from '../spatial/alignment/floor-alignment.js'
import {
  type FloorBounds,
  getAxisAlignedBounds,
  getVolumeCorners,
} from '../spatial/collision/aabb.js'
import { overlapsFloorVolumes } from '../spatial/collision/sat.js'
import type { SceneSnapshot } from '../store/scene-store.js'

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

/* 从 snapshot 提取 levelId 上的占用体，registry 按需使用正式 footprints，排除 movingNodeId 原件 */
function* getNeighborBounds(
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  levelId: string,
  movingNodeId?: string,
  footprints?: ReadonlyMap<string, FloorPlanPolygon>,
) {
  for (const node of Object.values(snapshot.nodes)) {
    if (node.id === movingNodeId) continue

    const definition = registry.get(node.type)
    const volume = definition?.getFloorPlacementVolume?.(node, footprints?.get(node.id))
    if (volume?.levelId !== levelId) continue
    yield {
      nodeId: node.id,
      node,
      floorplan: definition?.floorplan,
      bounds: getAxisAlignedBounds(volume),
      approximate: volume.approximate,
    }
  }
}

/* 将 volume 整体平移 dx、dz，保持内孔、外环和预览坐标一致 */
function offsetVolume(volume: FloorPlacementVolume, dx: number, dz: number): FloorPlacementVolume {
  if (!dx && !dz) return volume
  if (!('footprint' in volume)) {
    const [x, y, z] = volume.position
    return { ...volume, position: [x + dx, y, z + dz] }
  }
  /* ring 使用楼层局部坐标，复制点列以保留原始草稿 */
  function offsetRing(ring: readonly FloorPlanPoint[]) {
    return ring.map(
      /* x、z 为吸附前的顶点坐标 */
      ([x, z]) => [x + dx, z + dz] as const,
    )
  }
  const { outer, holes } = volume.footprint
  return { ...volume, footprint: { outer: offsetRing(outer), holes: holes?.map(offsetRing) } }
}

/* 优先使用 bounds 的占地外环，再读取 node 的显示轮廓 floorplan，最后回退到长方体四角 */
function getAlignmentCorners(
  node: Readonly<BaseNode>,
  bounds: FloorBounds,
  floorplan?: FloorPlanGeometryBuilder,
) {
  const corners =
    bounds.footprint?.outer ??
    floorplan?.(node).flatMap(
      /* 取注册轮廓中每个多边形的外环顶点 */
      ({ outer }) => outer,
    )
  return corners?.length ? corners : getVolumeCorners(bounds)
}

/*
 * 用 registry 查找 candidate 和正式快照中各节点的占用体，返回同层第一个冲突
 * snapshot 已通过文档校验，movingNodeId 用于排除本次移动的原节点
 * 支持落地的候选返回本次参与判定的占用体，供编辑预览直接使用
 * alignmentMode 指定是否测量或吸附，碰撞校验始终使用偏移后的占用体
 * footprints 只提供相邻构件的正式轮廓，候选由自身定义按本次位置生成占地
 */
export function checkFloorPlacement(
  candidate: Readonly<BaseNode>,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  movingNodeId?: string,
  alignmentMode?: FloorAlignmentMode,
  footprints?: ReadonlyMap<string, FloorPlanPolygon>,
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
  const neighbors = getNeighborBounds(snapshot, registry, volume.levelId, movingNodeId, footprints)
  const measured = alignmentMode ? [...neighbors] : undefined
  const alignment =
    measured && alignmentMode
      ? resolveFloorAlignment(
          getAlignmentCorners(parsed.data, bounds, definition.floorplan),
          measured.flatMap(
            /* 优先使用视口同款正式轮廓，其次使用构件登记的平面几何 */
            ({ node, floorplan, bounds }) => getAlignmentCorners(node, bounds, floorplan),
          ),
          alignmentMode,
        )
      : undefined
  const [dx, dz] = alignment?.offset ?? [0, 0]
  const resolvedVolume = offsetVolume(volume, dx, dz)
  const resolvedBounds = resolvedVolume === volume ? bounds : getAxisAlignedBounds(resolvedVolume)
  const feedback = alignment ? { volume: resolvedVolume, alignment } : { volume: resolvedVolume }

  for (const { nodeId, bounds: otherBounds, approximate } of measured ?? neighbors) {
    if (overlapsFloorVolumes(resolvedBounds, otherBounds)) {
      return {
        status: 'conflict',
        ...feedback,
        nodeId,
        approximate: resolvedVolume.approximate === true || approximate === true,
      }
    }
  }

  return { status: 'clear', ...feedback }
}
