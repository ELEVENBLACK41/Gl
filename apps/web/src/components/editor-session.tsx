/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */

'use client'

import {
  BuildingNodeSchema,
  type LevelNode,
  LevelNodeSchema,
  SiteNodeSchema,
} from '@gl/architecture/schema'
import {
  checkFloorPlacement,
  createSceneStore,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import type { SceneDocument } from '@gl/core/schema'
import {
  createViewportNavigation,
  EditorViewports,
  type FloorMoveTarget,
  getFloorMoveTarget,
  NodeActionMenu,
  NodePlacementPreview,
  type PlacementNode,
  resolveFloorMove,
  SiteBoundaryEditor,
  SitePlanView,
  useNodePlacement,
  useNodeSelection,
  useSiteBoundaryDrag,
} from '@gl/editor-web'
import { MoveIcon } from '@gl/ui-web'
import { type PlanPoint, type PlanReference, SceneRenderer, Viewer } from '@gl/viewer-web'
import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useSitePalette } from '@/hooks/use-site-palette'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { sceneRenderers } from '@/lib/scene-renderers'
import { BuildPalette } from './build-palette'
import { SiteDisplay } from './site-display'

const siteReference: PlanReference = { origin: [0, 0, 0], rotation: 0 }

interface LevelLayer {
  id: string
  origin: [number, number, number]
  nodes: readonly SceneDocument['nodes'][string][]
}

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

/* 校验拖动草稿 points 是否满足场地节点的边界字段约束 */
function isSiteBoundaryValid(points: readonly PlanPoint[]) {
  return SiteNodeSchema.shape.boundary.safeParse(points).success
}

/*
 * 将 boundary 和拖动草稿同时交给二维、三维视口，onCommit 校对正式点列后提交确认坐标
 * referenceOrigin 和 referenceRotation 是三维网格的楼层参考
 * levelNodes 提供活动楼层的可编辑构件，levelLayers 提供三维显示范围和各层原点
 * registry 提供构件声明的空间编辑能力
 * activeLevelId 提供待放置构件的父级，onPlaceNode 与 onMoveNode 提交已确认的候选
 * levelGroups 提供可选楼层，onSelectLevel 将新楼层 ID 交给宿主
 * buildingId 确定取景所属楼栋，跨楼栋时回到新楼层原点
 * validatePlacement 检查当前候选在楼层内是否有空间冲突
 * 2D 3D的内容交给EditorViewports，plan里面SitePlanView的是2D内容，
 * scene里面是3D内容，Viewer是3D的画布，里面有SiteDisplay和SiteBoundaryEditor
 */
function EditableSite({
  boundary,
  onCommit,
  referenceOrigin,
  referenceRotation,
  levelNodes,
  levelLayers,
  registry,
  activeLevelId,
  levelGroups,
  buildingId,
  onSelectLevel,
  onPlaceNode,
  onMoveNode,
  validatePlacement,
}: {
  boundary: readonly PlanPoint[] | undefined
  onCommit: (points: readonly PlanPoint[], previousBoundary: readonly PlanPoint[]) => boolean
  referenceOrigin: [number, number, number]
  referenceRotation: number
  levelNodes: readonly SceneDocument['nodes'][string][]
  levelLayers: readonly LevelLayer[]
  registry: NodeRegistry
  activeLevelId: string | null
  levelGroups: ReturnType<typeof getLevelGroups>
  buildingId: string | null
  onSelectLevel: (levelId: string) => void
  onPlaceNode: (node: PlacementNode) => string | null
  onMoveNode: (source: FloorMoveTarget, position: PlacementNode['position']) => string | null
  validatePlacement: (
    node: PlacementNode,
    movingNodeId?: string,
    alignmentMode?: FloorAlignmentMode,
  ) => FloorPlacementResult
}) {
  const reference: PlanReference = { origin: referenceOrigin, rotation: referenceRotation }
  const [navigation] = useState(
    /* 两个视口共用一个取景会话，场地编辑和正式文档更新不重建它 */
    () => createViewportNavigation(activeLevelId ? reference : undefined, boundary),
  )
  const previousBuildingId = useRef(buildingId)
  useLayoutEffect(
    /* 同栋切层沿用局部焦点，跨栋回到新的参考原点 */
    () => {
      if (previousBuildingId.current === buildingId) return
      previousBuildingId.current = buildingId
      navigation.resetFocus()
    },
    [buildingId, navigation],
  )
  const placement = useNodePlacement(onPlaceNode, validatePlacement, registry)
  const drag = useSiteBoundaryDrag(boundary, isSiteBoundaryValid, onCommit, !placement.active)
  const palette = useSitePalette()
  const belowSite = referenceOrigin[1] < siteReference.origin[1]
  const selectionEnabled = !placement.active && drag.draft === null
  const { hoveredNodeId, selectedNodeId, setHoveredNodeId, setSelectedNodeId } =
    useNodeSelection(selectionEnabled)
  const moveTarget = selectionEnabled
    ? getFloorMoveTarget(
        levelNodes.find(
          /* 找到有已注册模型的选中构件，供默认移动流程显示预览 */
          (node) => node.id === selectedNodeId && sceneRenderers.has(node.type),
        ),
        registry,
      )
    : undefined

  /* 三维视口的空白短点击清除构件选择和两侧共享的场地选边 */
  function clearSelection() {
    drag.selectEdge(null)
    setSelectedNodeId(null)
  }

  /* 布局变化后等待三维视口重新提供悬停命中和摆放落点 */
  function clearViewportInput() {
    setHoveredNodeId(null)
    placement.updatePoint(null)
  }

  const resetLevelInteraction = useEffectEvent(
    /* 取消旧楼层的草稿、指针捕获与两侧命中 */
    () => {
      placement.cancelPlacement()
      drag.resetBoundaryInteraction()
      setHoveredNodeId(null)
      setSelectedNodeId(null)
    },
  )
  useLayoutEffect(
    /* 活动楼层变化后在下一次输入前清理旧范围，显示布局继续保留 */
    () => resetLevelInteraction(),
    [activeLevelId],
  )

  /* 用选中构件建立移动草稿，确认时只把候选位置交给宿主 */
  function startSelectedMove() {
    if (!moveTarget) return
    placement.startPlacement(
      moveTarget.node,
      /* 将 candidate 的坐标应用到开始操作时选中的构件 */
      (candidate) => onMoveNode(moveTarget, candidate.position),
    )
  }

  const selectedOverlay = moveTarget ? (
    <>
      {/* 按选中构件当前可用的动作组装浮动操作条 */}
      <NodeActionMenu
        actions={[
          {
            id: 'move',
            label: '移动',
            icon: (
              <>
                {/* 四向箭头标识移动动作 */}
                <MoveIcon aria-hidden="true" />
              </>
            ),
            run: startSelectedMove,
          },
        ]}
      />
    </>
  ) : undefined

  const levelSelection = {
    hoveredNodeId,
    selectedNodeId: selectionEnabled ? selectedNodeId : null,
    hoverColor: palette?.nodeHoverColor,
    selectionColor: palette?.nodeSelectionColor,
    onHover: selectionEnabled ? setHoveredNodeId : undefined,
    onSelect: selectionEnabled ? setSelectedNodeId : undefined,
    overlay: selectedOverlay,
  }

  return (
    <>
      {/* Build 面板提供构件入口和预览内容 */}
      <BuildPalette
        levelId={activeLevelId}
        active={placement.intent === 'create'}
        disabled={drag.draft !== null}
        onStart={placement.startPlacement}
      />
      {/* 编辑器主视口，负责排布二维和三维内容 */}
      <EditorViewports
        isEditing={drag.draft !== null}
        feedback={placement.feedback}
        snapping={placement.snapping}
        floorSelection={{ groups: levelGroups, activeLevelId, onSelect: onSelectLevel }}
        onLayoutChange={clearViewportInput}
        plan={
          <>
            {/* 场地平面图，共享选边和角点草稿 */}
            <SitePlanView
              scopeId={activeLevelId}
              boundary={boundary}
              reference={reference}
              navigation={navigation.plan}
              drag={drag}
            />
          </>
        }
        scene={
          <>
            {/* 三维画布，使用楼层参考定位相机与网格 */}
            <Viewer
              referenceOrigin={referenceOrigin}
              referenceRotation={referenceRotation}
              cameraOffset={[0, 20, 14]}
              groundColor={belowSite ? undefined : palette?.groundColor}
              gridStep={placement.snapping?.mode === 'grid' ? placement.snapping.step : undefined}
              navigation={navigation.scene}
              navigationBlocked={drag.draft !== null}
              onPointerMissed={selectionEnabled ? clearSelection : undefined}
              planPointer={
                placement.active
                  ? {
                      reference: {
                        origin: [
                          referenceOrigin[0],
                          referenceOrigin[1] + placement.referenceHeight,
                          referenceOrigin[2],
                        ],
                        rotation: referenceRotation,
                      },
                      onMove: placement.updatePoint,
                      onClick: placement.confirmPlacement,
                    }
                  : undefined
              }
            >
              {boundary && palette && (
                <>
                  {/* 默认的场地区域 */}
                  <SiteDisplay
                    boundary={drag.draft?.valid ? drag.draft.points : boundary}
                    reference={siteReference}
                    palette={palette}
                    showFill={!belowSite}
                  />
                  {/* 场地边界的三维拾取、端点和中点手柄 */}
                  <SiteBoundaryEditor
                    reference={siteReference}
                    selectionColor={palette.selectionColor}
                    invalidColor={palette.invalidColor}
                    drag={drag}
                  />
                </>
              )}
              {/* 楼层按各自标高绘制，下层模型只作空间参照 */}
              {levelLayers.map(
                /* 按楼层 ID 保留构件实例，只为活动层接入命中和移动预览 */
                (layer) => (
                  <group key={layer.id} position={layer.origin} rotation={[0, referenceRotation, 0]}>
                    {/* 使用同一套注册的三维构件显示 */}
                    <SceneRenderer
                      nodes={layer.nodes}
                      renderers={sceneRenderers}
                      hiddenNodeId={layer.id === activeLevelId ? placement.replacedNodeId : undefined}
                      selection={layer.id === activeLevelId ? levelSelection : undefined}
                    />
                  </group>
                ),
              )}
              {/* 共享摆放预览使用楼层参考绘制构件和对齐距离 */}
              <NodePlacementPreview
                source={placement.preview}
                reference={{ origin: referenceOrigin, rotation: referenceRotation }}
                renderers={sceneRenderers}
                feedbackColors={
                  palette ? { valid: palette.selectionColor, invalid: palette.invalidColor } : undefined
                }
                alignmentColors={
                  palette ? { line: palette.alignmentLineColor, marker: palette.selectionColor } : undefined
                }
              />
            </Viewer>
          </>
        }
      />
    </>
  )
}

/* 用 initialDocument 初始化独立会话，根据活动楼层决定构件范围和工作平面 */
export function EditorSession({ initialDocument }: { initialDocument: SceneDocument }) {
  const [{ sceneStore, registry }] = useState(
    /* 仅在会话挂载时创建 Store 和节点注册表 */
    () => {
      const registry = createEditorSceneRegistry()
      return { sceneStore: createSceneStore(initialDocument, registry), registry }
    },
  )
  const { nodes, rootNodeIds } = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  )

  const levelGroups = useMemo(
    /* 从已校验的正式节点生成选择项，切层无需重新构建列表 */
    () => getLevelGroups(nodes),
    [nodes],
  )
  const defaultLevel = levelGroups[0]?.levels.reduce(
    /* 在首栋有楼层的楼栋中选择最接近零标高的楼层 */
    (nearest, level) => (Math.abs(level.elevation) < Math.abs(nearest.elevation) ? level : nearest),
  )
  const [selectedLevelId, setSelectedLevelId] = useState(defaultLevel?.id ?? null)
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
  const [x, y, z] = building?.position ?? siteReference.origin
  const activeLevelId = activeLevel?.id ?? null
  const activeLevelForCommit = useRef(activeLevelId)
  useLayoutEffect(
    /* 固定会话的回退选择，供交互开始时保存的提交回调读取当前楼层 */
    () => {
      activeLevelForCommit.current = activeLevelId
      if (selectedLevelId !== activeLevelId) setSelectedLevelId(activeLevelId)
    },
    [activeLevelId, selectedLevelId],
  )
  const nodesByLevel = useMemo(
    /* 从正式快照一次索引各楼层的直挂节点，显示多层时共用同一份索引 */
    () => {
      const index = new Map<string, SceneSnapshot['nodes'][string][]>()
      for (const node of Object.values(nodes)) {
        const levelId = node.parentId
        if (levelId === null || nodes[levelId]?.type !== LevelNodeSchema.shape.type.value) continue
        const children = index.get(levelId)
        if (children) children.push(node)
        else index.set(levelId, [node])
      }
      return index
    },
    [nodes],
  )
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

  /* 对比 previousBoundary 和当前场地，防止把过时手势的 points 写入新轮廓 */
  function commitSiteBoundary(
    points: readonly PlanPoint[],
    previousBoundary: readonly PlanPoint[],
  ) {
    if (!site) return false
    const current = SiteNodeSchema.safeParse(sceneStore.getState().nodes[site.id])
    const currentBoundary = current.success ? current.data.boundary : undefined
    if (currentBoundary?.length !== previousBoundary.length) return false
    const matches = currentBoundary.every(
      /* 将当前的 [x, z] 与手势开始时相同 index 的坐标比较 */
      ([x, z], index) => {
        const previous = previousBoundary[index]
        return previous?.[0] === x && previous[1] === z
      },
    )
    return matches && sceneStore.updateNode(site.id, { boundary: points })
  }

  /*
   * 从最新快照校验 node 的占用范围和 alignmentMode，并确认仍属于当前工作楼层
   * movingNodeId 是移动时排除的原构件
   */
  function validatePlacement(
    node: PlacementNode,
    movingNodeId?: string,
    alignmentMode?: FloorAlignmentMode,
  ) {
    const result = checkFloorPlacement(node, sceneStore.getState(), registry, movingNodeId, alignmentMode)
    return 'volume' in result && result.volume.levelId !== activeLevelForCommit.current
      ? { status: 'invalid', reason: '构件所属楼层已切换' } as const
      : result
  }

  /* 新建 node 并把场景校验回执转成工具可显示的反馈 */
  function commitNewNode(node: PlacementNode) {
    const result = sceneStore.addNode(node)
    return result.success ? null : (result.error.issues[0]?.message ?? '无法放置构件')
  }

  /* 核对 source 后将确认的楼层平移交给正式 Store 一次发布 */
  function commitNodeMove(source: FloorMoveTarget, position: PlacementNode['position']) {
    const result = resolveFloorMove(
      source,
      sceneStore.getState().nodes[source.node.id],
      position,
      registry,
    )
    if (result.status === 'rejected') return result.reason
    if (result.status === 'unchanged') return null
    return sceneStore.updateNode(source.node.id, { position: result.position })
      ? null
      : '未能完成移动，请调整落点或按 Esc 取消'
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-1">
      {/* 当前场地的双视口编辑会话 */}
      <EditableSite
        boundary={site?.boundary}
        onCommit={commitSiteBoundary}
        referenceOrigin={[x, y + (activeLevel?.elevation ?? 0), z]}
        referenceRotation={building?.rotation ?? siteReference.rotation}
        activeLevelId={activeLevelId}
        levelGroups={levelGroups}
        buildingId={building?.id ?? null}
        onSelectLevel={setSelectedLevelId}
        onPlaceNode={commitNewNode}
        onMoveNode={commitNodeMove}
        validatePlacement={validatePlacement}
        levelNodes={levelNodes}
        levelLayers={levelLayers}
        registry={registry}
      />
    </div>
  )
}
