/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */
/** 组装楼层编辑会话、工具输入和双视口预览 */
/**
 * 编辑器的组合Root，不负责具体实现所有功能，主要负责把不同模块组合起来
 *                                EditorSession
 *                     初始化场景、Store、Registry，管理编辑会话
 *                                      |
 *                                 EditableSite
 *                      组合工具、状态、楼层、操作回调和双视口
 *                                      |
 *                  Editor2D                         Editor3D
 *                 二维编辑视口                      三维编辑视口
 *                BuildPalette                    useToolSession
 *                   工具入口                        工具状态协调
 *                                      |
 *                                  SceneStore
 *                            正式场景数据的校验与更新
 */

'use client'
/** 建筑领域的相关能力
 *  buildJoinedWallPlans 根据场景中得分墙体构件，计算墙体连接后的平面占地信息
 *  createWallPolygonValidator 用于创建墙体多边形绘制的校验器 例如用户通过鼠标绘制墙体轮廓时，需要判断用户点击的点列是否合法
 */
import { buildJoinedWallPlans, collectWallSnapTargets, createWallNode, createWallPolygonValidator, type WallNode } from '@gl/architecture'
/**
 * createSceneStore 创建场景状态的Store ，里面会保存所有的场景节点以及根节点，EditorSession会通过它创建当前编辑会话的Store
 * checkFloorPlacement 它负责检查一个构件能不能放在当前楼层的指定位置
 */
import {
  checkFloorPlacement,
  createSceneStore,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type FloorPlanPolygon,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
/**
 * 整个场景的文档的数据结构
 */
import type { SceneDocument } from '@gl/core/schema'
/**
 * useNodeSelection 管理节点选择
 * useSiteBoundaryDrag 管理场地边界拖动
 * useToolSession 管理当前工具会话，例如绘制和摆放
 */
import {
  type CloudCover,
  createViewportNavigation,
  DrawToolCursor,
  Editor2D,
  Editor3D,
  EditorViewports,
  EnvironmentPanel,
  type FloorMoveTarget,
  getFloorMoveTarget,
  type LevelLayer,
  NodeActionMenu,
  type PlacementNode,
  PlanNodePlacementPreview,
  resolveFloorMove,
  useNodeSelection,
  useSiteBoundaryDrag,
  useToolSession,
} from '@gl/editor-web'
import {
  BuildingNodeSchema,
  getLevelHeight,
  type LevelNode,
  LevelNodeSchema,
  SiteNodeSchema,
} from '@gl/nodes'
import { MoveIcon } from '@gl/ui-web'
import { type PlanPoint, type PlanReference, PlanSceneRenderer } from '@gl/viewer-web'
import {
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useSitePalette } from '@/hooks/use-site-palette'
import { daylightPreview } from '@/lib/daylight-preview'
import { type DrawTool, polygonTool } from '@/lib/drawing-tools'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { planRenderers, sceneRenderers } from '@/lib/scene-renderers'
import { BuildPalette } from './build-palette'
import { SiteDisplay } from './site-display'

const siteReference: PlanReference = { origin: [0, 0, 0], rotation: 0 }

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
 * levelNodes 提供活动楼层的可编辑构件，levelLayers 提供三维显示范围和各层原点，footprints 提供共享占地
 * registry 提供构件声明的空间编辑能力
 * activeLevelId 提供构件父级，levelHeight 提供绘制层高，绘制与摆放回调提交已确认的候选
 * levelGroups 提供可选楼层，onSelectLevel 将新楼层 ID 交给宿主
 * buildingId 确定取景所属楼栋，跨楼栋时回到新楼层原点
 * validatePlacement 检查当前候选在楼层内是否有空间冲突
 * 2D 3D的内容交给EditorViewports，plan里面Editor2D的是2D内容，
 * scene 由 Editor3D 组装三维画布和编辑工具，宿主提供 SiteDisplay
 */
function EditableSite({
  boundary,
  onCommit,
  referenceOrigin,
  referenceRotation,
  levelNodes,
  levelLayers,
  footprints,
  registry,
  activeLevelId,
  levelHeight,
  levelGroups,
  buildingId,
  onSelectLevel,
  onPlaceNode,
  onCommitTwoPointDrawing,
  onCommitPolygon,
  onMoveNode,
  validatePlacement,
}: {
  boundary: readonly PlanPoint[] | undefined
  onCommit: (points: readonly PlanPoint[], previousBoundary: readonly PlanPoint[]) => boolean
  referenceOrigin: [number, number, number]
  referenceRotation: number
  levelNodes: readonly SceneDocument['nodes'][string][]
  levelLayers: readonly LevelLayer[]
  footprints: ReadonlyMap<string, FloorPlanPolygon>
  registry: NodeRegistry
  activeLevelId: string | null
  levelHeight?: number
  levelGroups: ReturnType<typeof getLevelGroups>
  buildingId: string | null
  onSelectLevel: (levelId: string) => void
  onPlaceNode: (node: PlacementNode) => string | null
  onCommitTwoPointDrawing: (
    tool: DrawTool,
    levelId: string,
    first: PlanPoint,
    opposite: PlanPoint,
  ) => string | null
  onCommitPolygon: (
    levelId: string,
    points: readonly PlanPoint[],
    point: PlanPoint,
  ) => string | null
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
  const [layoutRevision, setLayoutRevision] = useState(0)
  const validatePolygonPoint = useMemo(
    /* 从活动楼层正式墙体派生两侧预览和取点共用的端点图 */
    () => createWallPolygonValidator(levelNodes, activeLevelId),
    [levelNodes, activeLevelId],
  )
  const { endpoints: wallEndpoints, bodies: wallBodies } = useMemo(
    /* 从当前正式楼层快照提取精确端点，供单墙和多边形共用 */
    () => collectWallSnapTargets(levelNodes, activeLevelId),
    [levelNodes, activeLevelId],
  )
  const toolSession = useToolSession<DrawTool>(
    {
      reference,
      planRenderers,
      sceneRenderers,
      activeLevelId,
      onCommitTwoPointDrawing,
      onCommitPolygon,
      validatePolygonPoint,
      wallEndpoints,
      wallBodies,
    },
    onPlaceNode,
    validatePlacement,
    registry,
  )
  const { placement, drawTool, cursor, firstCorner, vertices, planPointer, scenePointer } =
    toolSession
  const drawingCursor =
    cursor && drawTool
      ? {
          source: cursor,
          icon: drawTool.icon,
          preview:
            firstCorner && levelHeight !== undefined
              ? {
                  first: firstCorner,
                  vertices: drawTool.shape === 'polygon' ? vertices : undefined,
                  validatePolygonPoint:
                    drawTool.shape === 'polygon' ? validatePolygonPoint : undefined,
                  height: levelHeight,
                  Preview: drawTool.Preview,
                }
              : undefined,
        }
      : undefined

  const drag = useSiteBoundaryDrag(
    boundary,
    isSiteBoundaryValid,
    onCommit,
    !toolSession.active,
    /* 场地选边或手柄接管后，退出共用构件单选 */
    () => setSelectedNodeId(null),
  )
  const palette = useSitePalette()
  const [cloudCover, setCloudCover] = useState<CloudCover>(0)
  const [time, setTime] = useState<string>(daylightPreview.times[1])
  const belowSite = referenceOrigin[1] < siteReference.origin[1]
  const selectionEnabled = !toolSession.active && drag.draft === null
  const { hoveredNodeId, selectedNodeId, setHoveredNodeId, clearHoveredNodeId, setSelectedNodeId } =
    useNodeSelection(selectionEnabled)
  const moveTarget = selectionEnabled
    ? getFloorMoveTarget(
        levelNodes.find(
          /* 找到选中构件，移动能力由注册表统一判断 */
          (node) => node.id === selectedNodeId,
        ),
        registry,
      )
    : undefined

  const moveInPlan = moveTarget ? planRenderers.has(moveTarget.node.type) : false
  const moveInScene = moveTarget ? sceneRenderers.has(moveTarget.node.type) : false

  /* 空白短点击清除构件选择和两侧共享的场地选边 */
  function clearSelection() {
    selectLevelNode(null)
  }

  /* 选中 nodeId 对应的构件，清除场地选边 */
  function selectLevelNode(nodeId: string | null) {
    drag.selectEdge(null)
    setSelectedNodeId(nodeId)
  }

  /* 将平面图命中的 nodeId 写入共用悬停状态 */
  function hoverFromPlan(nodeId: string | null) {
    setHoveredNodeId('2d', nodeId)
  }

  /* 将三维命中的 nodeId 写入共用悬停状态 */
  function hoverFromScene(nodeId: string | null) {
    setHoveredNodeId('3d', nodeId)
  }

  /* 布局变化后等待当前视口重新提供悬停命中和摆放落点 */
  function clearViewportInput() {
    clearHoveredNodeId()
    toolSession.clearPoint()
    /* 用 revision 通知两个视口丢弃换位前尚未完成的手势 */
    setLayoutRevision((revision) => revision + 1)
  }

  const resetLevelInteraction = useEffectEvent(
    /* 取消旧楼层的草稿、指针捕获与两侧命中 */
    () => {
      toolSession.cancel()
      drag.resetBoundaryInteraction()
      clearHoveredNodeId()
      setSelectedNodeId(null)
    },
  )
  useLayoutEffect(
    () => resetLevelInteraction(),
    /* 活动楼层变化后在下一次输入前清理旧范围，显示布局继续保留 */
    [activeLevelId],
  )

  /* 用选中构件建立移动草稿，确认时只把候选位置交给宿主 */
  function startSelectedMove() {
    if (!moveTarget) return
    toolSession.startPlacement(
      moveTarget.node,
      /* 将 candidate 的坐标应用到开始操作时选中的构件 */
      (candidate) => onMoveNode(moveTarget, candidate.position),
    )
  }

  const moveActions = moveTarget
    ? [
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
      ]
    : undefined
  const selectedOverlay = moveActions ? (
    <>
      {/* 三维锚点上的共用构件操作条 */}
      <NodeActionMenu actions={moveActions} />
    </>
  ) : undefined

  const levelSelection = {
    hoveredNodeId,
    selectedNodeId: selectionEnabled ? selectedNodeId : null,
    hoverColor: palette?.nodeHoverColor,
    hiddenHoverColor: palette?.hiddenHoverColor,
    hiddenSelectionColor: palette?.hiddenSelectionColor,
    selectionColor: palette?.nodeSelectionColor,
    onHover: selectionEnabled ? hoverFromScene : undefined,
    onSelect: selectionEnabled ? selectLevelNode : undefined,
  }

  return (
    <>
      {/* Build 面板提供构件入口和预览内容 */}
      <BuildPalette
        levelId={activeLevelId}
        activeToolId={toolSession.activeToolId}
        disabled={drag.draft !== null}
        onDraw={toolSession.startDrawing}
        onStart={toolSession.startPlacement}
      />
      {/* 编辑器主视口，负责排布二维和三维内容 */}
      <EditorViewports
        isEditing={drag.draft !== null}
        feedback={toolSession.feedback}
        snapping={placement.snapping}
        selectionActions={{
          scene: !moveInPlan && moveInScene ? selectedOverlay : undefined,
        }}
        floorSelection={{ groups: levelGroups, activeLevelId, onSelect: onSelectLevel }}
        onLayoutChange={clearViewportInput}
        plan={
          <>
            {/* 场地平面图 二维画布 ，共享选边和角点草稿 */}
            <Editor2D
              scopeId={activeLevelId}
              layoutRevision={layoutRevision}
              boundary={boundary}
              reference={reference}
              navigation={navigation.plan}
              drag={drag}
              nodeSelection={
                selectionEnabled ? { onHover: hoverFromPlan, onSelect: selectLevelNode } : undefined
              }
              selectionActions={
                moveInPlan && moveTarget && moveActions
                  ? {
                      nodeId: moveTarget.node.id,
                      content: (
                        <>
                          {/* 平面视口按选中轮廓定位同一组构件操作 */}
                          <NodeActionMenu actions={moveActions} inline />
                        </>
                      ),
                    }
                  : undefined
              }
              planPointer={planPointer}
              renderFloor={
                /* 两个平面层都使用活动楼层的局部坐标 */
                ({ pixelsPerMeter, heading, center, width, height }) => (
                  <>
                    {/* 根据宿主注册绘制平面构件，沿用共享选择状态 */}
                    <PlanSceneRenderer
                      nodes={levelNodes}
                      footprints={footprints}
                      renderers={planRenderers}
                      hoveredNodeId={hoveredNodeId}
                      selectedNodeId={levelSelection.selectedNodeId}
                      hiddenNodeId={placement.replacedNodeId}
                    />
                    {/* 从同一草稿读取平面候选以及吸附测量 */}
                    <PlanNodePlacementPreview
                      source={placement.preview}
                      renderers={planRenderers}
                      pixelsPerMeter={pixelsPerMeter}
                      heading={heading}
                    />
                    {/* 平面标记读取双视口共用的吸附点 */}
                    {drawingCursor && palette && (
                      <DrawToolCursor
                        {...drawingCursor}
                        color={palette.alignmentLineColor}
                        endpointColor={palette.endpointColor}
                        pixelsPerMeter={pixelsPerMeter}
                        heading={heading}
                        center={center}
                        width={width}
                        height={height}
                      />
                    )}
                  </>
                )
              }
            />
          </>
        }
        scene={
          /* split 为真时选中操作归分屏布局，单三维视图使用模型锚点 */
          (split) => (
            <>
              {/* 3D 编辑层，组装楼层构件、场地手柄和工具预览 */}
              <Editor3D
                referenceOrigin={referenceOrigin}
                referenceRotation={referenceRotation}
                cameraOffset={[0, 20, 14]}
                atmosphereDate={Date.parse(`2026-11-26T${time}:00+08:00`)}
                cloudCoverage={cloudCover / 100}
                shadowRadius={(drag.draft?.valid ? drag.draft.points : boundary)?.reduce(
                  /* radius 为已覆盖的半径，场地顶点使用以世界原点为基准的米制坐标 */
                  (radius, [x, z]) => Math.max(radius, Math.hypot(x, z)),
                  0,
                )}
                groundColor={belowSite ? undefined : palette?.groundColor}
                navigation={navigation.scene}
                scopeId={activeLevelId}
                layoutRevision={layoutRevision}
                onPointerMissed={selectionEnabled ? clearSelection : undefined}
                planPointer={scenePointer}
                levelLayers={levelLayers}
                footprints={footprints}
                renderers={sceneRenderers}
                selection={{
                  ...levelSelection,
                  overlay: !split && moveInScene ? selectedOverlay : undefined,
                }}
                placement={placement}
                cursor={drawingCursor}
                drag={drag}
                palette={palette}
                site={
                  boundary && palette
                    ? {
                        reference: siteReference,
                        content: (
                          /* 默认的绿色场地编辑区域 */
                          <SiteDisplay
                            boundary={drag.draft?.valid ? drag.draft.points : boundary}
                            reference={siteReference}
                            palette={palette}
                            showFill={!belowSite}
                          />
                        ),
                      }
                    : undefined
                }
              />
              {/* 天空状态条位于三维视口左下角，云量随当前编辑会话保留 */}
              <EnvironmentPanel
                cloudCover={cloudCover}
                onCloudCoverChange={setCloudCover}
                daylight={{ ...daylightPreview, time, onChange: setTime }}
              />
            </>
          )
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

  /* 从已校验的正式节点生成选择项，切层无需重新构建列表 */
  const levelGroups = useMemo(() => getLevelGroups(nodes), [nodes])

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
  const footprints = useMemo(
    /* 正式节点快照变化时统一派生接角，悬停、选择和相机变化复用同一份轮廓 */
    () => buildJoinedWallPlans(Object.values(nodes)),
    [nodes],
  )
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
    const snapshot = sceneStore.getState()
    /* 关闭对齐时碰撞也使用最新快照的接角轮廓 */
    const alignmentFootprints =
      snapshot.nodes !== nodes
        ? buildJoinedWallPlans(Object.values(snapshot.nodes))
        : footprints
    const result = checkFloorPlacement(
      node,
      snapshot,
      registry,
      movingNodeId,
      alignmentMode,
      alignmentFootprints,
    )
    return 'volume' in result && result.volume.levelId !== activeLevelForCommit.current
      ? ({ status: 'invalid', reason: '构件所属楼层已切换' } as const)
      : result
  }

  const levelHeight =
    activeLevel && visibleBuilding ? getLevelHeight(activeLevel, visibleBuilding.levels) : undefined

  /* tool 按最终对角或端点 first 与 opposite 构造 levelId 所属的墙组 */
  function commitTwoPointDrawing(
    tool: DrawTool,
    levelId: string,
    first: PlanPoint,
    opposite: PlanPoint,
  ) {
    if (tool.shape === 'polygon') return '多边形尚未闭合'
    /* height 由当前楼层提供，两个落点保留操作顺序 */
    return commitDrawnWalls(levelId, (height) => tool.createNodes(levelId, height, first, opposite))
  }

  /* 用最新快照复核 levelId 的 points 与 point，已有闭合路径由文档保留 */
  function commitPolygon(levelId: string, points: readonly PlanPoint[], point: PlanPoint) {
    const snapshot = sceneStore.getState()
    const validate = createWallPolygonValidator(Object.values(snapshot.nodes), levelId)
    const result = validate(points, point)
    if (result.kind === 'invalid') return result.reason
    if (result.kind === 'append') return '已有墙端点未形成闭环'
    /* 原墙起点一侧保留原 ID，其余片段继承墙厚和墙高，和草稿墙一起发布 */
    const replacements = result.splits.map(
      /* split 的首段保留原墙起点、ID 与构造属性 */
      (split): WallNode => ({ ...split.wall, end: [...split.segments[0]!.end] }),
    )
    return commitDrawnWalls(levelId, (height) => {
      const walls = polygonTool.createNodes(levelId, height, result.segments)
      for (const split of result.splits) {
        /* 新墙段只继承楼层和构造尺寸，原墙的扩展字段与引用留在首段 */
        const { parentId, height: wallHeight, thickness } = split.wall
        for (const segment of split.segments.slice(1)) {
          walls.push(createWallNode({ parentId, height: wallHeight, thickness, ...segment }))
        }
      }
      return walls
    }, replacements)
  }

  /* 确认 levelId 仍是活动层，由 createWalls 构造整组墙并交给 Store 一次发布 */
  function commitDrawnWalls(levelId: string, createWalls: (height: number) => WallNode[], replacements: readonly WallNode[] = []) {
    if (levelId !== activeLevelForCommit.current || levelHeight === undefined) {
      return '绘制楼层已切换'
    }
    let walls: WallNode[]
    try {
      walls = createWalls(levelHeight)
    } catch {
      return '无法构造墙体，请调整落点或按 Esc 取消'
    }
    const result = sceneStore.applyNodeChanges(walls, replacements)
    return result.success ? null : (result.error.issues[0]?.message ?? '无法创建墙体')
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
        levelHeight={levelHeight}
        levelGroups={levelGroups}
        buildingId={building?.id ?? null}
        onSelectLevel={setSelectedLevelId}
        onPlaceNode={commitNewNode}
        onCommitTwoPointDrawing={commitTwoPointDrawing}
        onCommitPolygon={commitPolygon}
        onMoveNode={commitNodeMove}
        validatePlacement={validatePlacement}
        levelNodes={levelNodes}
        levelLayers={levelLayers}
        footprints={footprints}
        registry={registry}
      />
    </div>
  )
}
