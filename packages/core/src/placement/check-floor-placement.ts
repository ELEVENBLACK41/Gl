/** 从注册表和场景快照收集同层占用体，按对齐后的最终位置检查摆放冲突 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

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
import { isSceneSnapshot, type SceneSnapshot } from '../store/scene-store.js'
import { getFloorContext } from './floor-context.js'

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

type LevelNodes = readonly Readonly<BaseNode>[]
const emptyLevel: LevelNodes = []

/* 每份不可变快照只保留最近一次摆放的邻居，快照释放时一并回收 */
const placementCache = new WeakMap<
  SceneSnapshot,
  ReturnType<typeof getNeighborBounds> & { references?: FloorPlanPoint[] }
>()

/** snapshot 与 registry 提供 levelId 的正式占用，movingNodeId 排除单件或整组原件，legacyPlans 仅供旧定义使用 */
function getNeighborBounds(
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  levelId: string,
  movingNodeId?: string | ReadonlySet<string>,
  legacyPlans?: ReadonlyMap<string, FloorPlanPolygon>,
) {
  const { footprints, nodesByLevel, directPlacementOnly } = getFloorContext(snapshot, registry)
  const levelNodes = directPlacementOnly ? (nodesByLevel.get(levelId) ?? emptyLevel) : undefined
  const neighbors = []
  for (const node of levelNodes ?? Object.values(snapshot.nodes)) {
    if (typeof movingNodeId === 'string' ? node.id === movingNodeId : movingNodeId?.has(node.id)) continue

    const definition = registry.get(node.type)
    const plans = definition?.buildFloorPlans ? footprints : legacyPlans
    const volume = definition?.getFloorPlacementVolume?.(node, plans?.get(node.id))
    if (volume?.levelId !== levelId) continue
    neighbors.push({
      nodeId: node.id,
      node,
      floorplan: definition?.floorplan,
      bounds: getAxisAlignedBounds(volume),
      approximate: volume.approximate,
    })
  }
  return { registry, levelId, movingNodeId, neighbors }
}

/** 按 snapshot 与 registry 收集占用 levelId 的构件，excludedIds 指定整组原件，由一次手势复用结果 */
export function getFloorPlacementObstacles(
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  levelId: string,
  excludedIds: ReadonlySet<string>,
): readonly { readonly nodeId: string; readonly bounds: FloorBounds; readonly approximate?: boolean }[] {
  return getNeighborBounds(snapshot, registry, levelId, excludedIds).neighbors
}

/** snapshot 和 registry 提供同层占用，levelId 指定楼层，movingNodeId 排除原件，legacyPlans 兼容旧轮廓 */
function getPlacementNeighbors(
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  levelId: string,
  movingNodeId?: string | ReadonlySet<string>,
  legacyPlans?: ReadonlyMap<string, FloorPlanPolygon>,
) {
  const cacheable = isSceneSnapshot(snapshot) && !legacyPlans
  let cached = cacheable ? placementCache.get(snapshot) : undefined
  if (
    cached?.registry !== registry ||
    cached.levelId !== levelId ||
    cached.movingNodeId !== movingNodeId
  ) {
    cached = getNeighborBounds(snapshot, registry, levelId, movingNodeId, legacyPlans)
    if (cacheable) placementCache.set(snapshot, cached)
  }
  return cached
}

/** cached 为已排除原件的邻居，单点和整件共用同一份正式角点 */
function getAlignmentReferences(cached: ReturnType<typeof getPlacementNeighbors>) {
  if (!cached.references) {
    const references: FloorPlanPoint[] = []
    for (const neighbor of cached.neighbors) {
      const { node, bounds, floorplan } = neighbor
      for (const point of getAlignmentCorners(node, bounds, floorplan)) references.push(point)
    }
    cached.references = references
  }
  return cached.references
}

/** point 为活动点，snapshot、registry 和 levelId 确定楼层，movingNodeId 排除单件或整组原件，mode 决定只测量还是吸附 */
export function resolveFloorPointAlignment(
  point: FloorPlanPoint,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  levelId: string,
  movingNodeId: string | ReadonlySet<string>,
  mode: FloorAlignmentMode,
) {
  const cached = getPlacementNeighbors(snapshot, registry, levelId, movingNodeId)
  return resolveFloorAlignment([point], getAlignmentReferences(cached), mode)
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
  const { outer, holes, arcBand } = volume.footprint
  const footprint: FloorPlanPolygon = {
    outer: offsetRing(outer),
    holes: holes?.map(offsetRing),
    arcBand: arcBand && {
      ...arcBand,
      midpoint: [arcBand.midpoint[0] + dx, arcBand.midpoint[1] + dz],
    },
  }
  if ('parts' in volume) {
    const parts = volume.parts.map(
      /* part 与投影使用同一吸附偏移 */ (part) => ({
        ...part,
        vertices: part.vertices.map(
          /* 楼层角点高度不变 */ ([x, y, z]) => [x + dx, y, z + dz] as const,
        ),
      }),
    )
    const boundary = {
      ...volume.boundary,
      vertices: volume.boundary.vertices.map(
        /* 原始边界跟随凸片平移 */ ([x, y, z]) => [x + dx, y, z + dz] as const,
      ),
    }
    return { ...volume, footprint, parts, boundary }
  }
  if ('convex' in volume) {
    const vertices = volume.convex.vertices.map(
      /* 顶点与俯视投影使用相同楼层偏移，高度和面环索引保持不变 */
      ([x, y, z]) => [x + dx, y, z + dz] as const,
    )
    return { ...volume, footprint, convex: { ...volume.convex, vertices } }
  }
  return { ...volume, footprint }
}

/* 优先使用 bounds 的占地外环，再读取 node 的显示轮廓 floorplan，最后回退到长方体四角 */
function getAlignmentCorners(
  node: Readonly<BaseNode>,
  bounds: FloorBounds,
  floorplan?: FloorPlanGeometryBuilder,
) {
  if (bounds.footprint) return bounds.footprint.outer
  const polygons = floorplan?.(node)
  const corners =
    polygons?.length === 1
      ? polygons[0]!.outer
      : polygons?.flatMap(/* 复合构件取各部分的外环顶点 */ ({ outer }) => outer)
  return corners?.length ? corners : getVolumeCorners(bounds)
}

/*
 * 用 registry 查找 candidate 和正式快照中各节点的占用体，返回同层第一个冲突
 * snapshot 已通过文档校验，movingNodeId 用于排除本次移动的原节点
 * 支持落地的候选返回本次参与判定的占用体，供编辑预览直接使用
 * alignmentMode 指定是否测量或吸附，碰撞校验始终使用偏移后的占用体
 * 正式邻居轮廓与楼层分组由快照和注册表统一派生
 */
export function checkFloorPlacement(
  candidate: Readonly<BaseNode>,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  options?: { movingNodeId?: string; alignmentMode?: FloorAlignmentMode } | string,
  ...legacy: [
    alignmentMode?: FloorAlignmentMode,
    footprints?: ReadonlyMap<string, FloorPlanPolygon>,
    nodesByLevel?: ReadonlyMap<string, LevelNodes>,
  ]
): FloorPlacementResult {
  /* 兼容旧位置参数，历史调用传入的可选缓存不再覆盖当前快照的领域几何 */
  const { movingNodeId, alignmentMode } =
    typeof options === 'object' && options
      ? options
      : { movingNodeId: options ?? undefined, alignmentMode: legacy[0] }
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
  const legacyPlans = legacy[1]
  /* 旧调用传入的轮廓可能原地变化，和普通可写文档一样逐次查询 */
  const cached = getPlacementNeighbors(
    snapshot,
    registry,
    volume.levelId,
    movingNodeId,
    legacyPlans,
  )
  let alignment: FloorAlignmentResult | undefined
  if (alignmentMode) {
    /* 参考线和吸附共用正式角点，候选角点仍随指针位置实时计算 */
    alignment = resolveFloorAlignment(
      getAlignmentCorners(parsed.data, bounds, definition.floorplan),
      getAlignmentReferences(cached),
      alignmentMode,
    )
  }
  const [dx, dz] = alignment?.offset ?? [0, 0]
  const resolvedVolume = offsetVolume(volume, dx, dz)
  const resolvedBounds = resolvedVolume === volume ? bounds : getAxisAlignedBounds(resolvedVolume)
  const feedback = alignment ? { volume: resolvedVolume, alignment } : { volume: resolvedVolume }

  for (const { nodeId, bounds: otherBounds, approximate } of cached.neighbors) {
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
