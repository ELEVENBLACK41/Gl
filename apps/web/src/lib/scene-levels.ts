/** 从正式场景推导工作层、楼栋坐标和可见楼层 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { getFloorContext, type NodeRegistry, type SceneSnapshot } from '@gl/core'
import type { LevelLayer } from '@gl/editor-web'
import {
  BuildingNodeSchema,
  getLevelHeight,
  type LevelNode,
  LevelNodeSchema,
  SiteNodeSchema,
} from '@gl/nodes'

/* 按 nodes 中真实的父链分组楼层，从楼栋顺序和标高派生显示标签 */
function getLevelGroups(nodes: SceneSnapshot['nodes']) {
  const levelsByBuilding = new Map<string, LevelNode[]>()
  for (const node of Object.values(nodes)) {
    if (node.type !== LevelNodeSchema.shape.type.value) continue
    const level = LevelNodeSchema.parse(node)
    const levels = levelsByBuilding.get(level.parentId)
    if (levels) levels.push(level)
    else levelsByBuilding.set(level.parentId, [level])
  }

  return [...levelsByBuilding]
    .sort(
      /* 按楼栋 a、b 的稳定 ID 确定首次选择和分组顺序 */
      ([a], [b]) => a.localeCompare(b),
    )
    .map(
      /* 由同栋 levels 的标高派生从高到低的列表，同标高按稳定 ID 定序 */
      ([id, levels], index) => ({
        id,
        label: `楼栋 ${index + 1}`,
        levels: levels
          .sort(
            /* 先比较 a、b 的标高，标高相同时再比较 ID */
            (a, b) => b.elevation - a.elevation || a.id.localeCompare(b.id),
          )
          .map(
            /* 通过 level 的标高和所在顺序生成可区分的显示标签 */
            (level, order) => ({
              ...level,
              label: `${levels.length - order} 层 · ${level.elevation} m`,
            }),
          ),
      }),
    )
}

/* 从 levels 的活动层原位替换 candidate，两侧共用节点列表，正式索引和其他楼层不变 */
export function getPreviewLevels(
  levels: ReturnType<typeof getSceneLevels>,
  candidate: SceneSnapshot['nodes'][string] | undefined,
) {
  if (!candidate) return levels
  const levelNodes = levels.levelNodes.map(
    /* 保持节点 ID 和渲染顺序，手柄捕获期间不能卸载选择层 */
    (node) => (node.id === candidate.id ? candidate : node),
  )
  const levelLayers = levels.levelLayers.map(
    /* 下层参照继续使用正式节点 */
    (layer) => (layer.id === levels.activeLevelId ? { ...layer, nodes: levelNodes } : layer),
  )
  return { levelNodes, levelLayers }
}

/* 按 selectedLevelId 选择 snapshot 的活动层，registry 和摆放查询复用同一份正式轮廓 */
export function getSceneLevels(
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  selectedLevelId: string | null,
) {
  const { nodes, rootNodeIds } = snapshot
  const levelGroups = getLevelGroups(nodes)
  const defaultLevel = levelGroups[0]?.levels.reduce(
    /* 在首栋有楼层的楼栋中选择最接近零标高的楼层 */
    (nearest, level) => (Math.abs(level.elevation) < Math.abs(nearest.elevation) ? level : nearest),
  )
  const selectedLevel = selectedLevelId ? nodes[selectedLevelId] : undefined
  const activeLevel =
    selectedLevel?.type === LevelNodeSchema.shape.type.value
      ? LevelNodeSchema.parse(selectedLevel)
      : defaultLevel
  const building = activeLevel ? BuildingNodeSchema.parse(nodes[activeLevel.parentId]) : undefined
  const siteId =
    building?.parentId ??
    rootNodeIds.find(
      /* 无活动楼层时使用第一个可用场地 */
      (id) => nodes[id]?.type === SiteNodeSchema.shape.type.value,
    )
  const site = siteId ? SiteNodeSchema.parse(nodes[siteId]) : undefined
  const [x, y, z] = building?.position ?? ([0, 0, 0] as const)
  const activeLevelId = activeLevel?.id ?? null
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  const levelNodes = activeLevelId ? (nodesByLevel.get(activeLevelId) ?? []) : []
  const visibleBuilding = levelGroups.find(
    /* 显示范围只使用活动楼层所属的楼栋 */
    (group) => group.id === building?.id,
  )
  const levelLayers: LevelLayer[] =
    activeLevel && visibleBuilding
      ? visibleBuilding.levels
          .filter(
            /* 当前层与更低标高的楼层可见，同标高按当前层 ID 区分 */
            (level) => level.id === activeLevel.id || level.elevation < activeLevel.elevation,
          )
          .map(
            /* 按 level 的楼栋局部标高计算世界坐标原点 */
            (level) => ({
              id: level.id,
              origin: [x, y + level.elevation, z],
              nodes: nodesByLevel.get(level.id) ?? [],
            }),
          )
      : []

  const levelHeight =
    activeLevel && visibleBuilding ? getLevelHeight(activeLevel, visibleBuilding.levels) : undefined

  return {
    activeLevelId,
    activeLevel,
    levelHeight,
    levelGroups,
    levelNodes,
    levelLayers,
    footprints,
    building,
    site,
    x,
    y,
    z,
  }
}
