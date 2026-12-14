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
 *  楼层派生和接角计算由 getSceneLevels 统一提供
 *  createWallPolygonValidator 用于创建墙体多边形绘制的校验器 例如用户通过鼠标绘制墙体轮廓时，需要判断用户点击的点列是否合法
 */
import { collectWallSnapTargets, createWallPolygonValidator } from '@gl/architecture'
/**
 * createSceneStore 创建场景状态的Store ，里面会保存所有的场景节点以及根节点，EditorSession会通过它创建当前编辑会话的Store
 * createEditorOperations 复核每次确认操作
 */
import {
  createSceneStore,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type FloorPlanPolygon,
  type NodeRegistry,
} from '@gl/core'
/**
 * 整个场景的文档的数据结构
 */
import type { SceneDocument } from '@gl/core/schema'
/**
 * useToolSession 协调绘制、摆放、场地边界拖动和构件选择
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
  useToolSession,
} from '@gl/editor-web'
import { SiteNodeSchema } from '@gl/nodes'
import { MoveIcon } from '@gl/ui-web'
import { type PlanPoint, type PlanReference, PlanSceneRenderer } from '@gl/viewer-web'
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useSitePalette } from '@/hooks/use-site-palette'
import { daylightPreview } from '@/lib/daylight-preview'
import type { DrawTool } from '@/lib/drawing-tools'
import { createEditorOperations } from '@/lib/editor-operations'
import { getSceneLevels } from '@/lib/scene-levels'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { planRenderers, sceneRenderers } from '@/lib/scene-renderers'
import { BuildPalette } from './build-palette'
import { SiteDisplay } from './site-display'

const siteReference: PlanReference = { origin: [0, 0, 0], rotation: 0 }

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
  levelGroups: ReturnType<typeof getSceneLevels>['levelGroups']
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
    () =>
      createWallPolygonValidator(
        levelNodes,
        activeLevelId,
        levelHeight === undefined ? undefined : { registry, height: levelHeight },
      ),
    [levelNodes, activeLevelId, registry, levelHeight],
  )
  const { endpoints: wallEndpoints, bodies: wallBodies } = useMemo(
    /* 从当前正式楼层快照提取精确端点，供单墙和多边形共用 */
    () => collectWallSnapTargets(levelNodes, activeLevelId),
    [levelNodes, activeLevelId],
  )
  const toolSession = useToolSession<DrawTool>(
    {
      site: { boundary, isBoundaryValid: isSiteBoundaryValid, onCommit },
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
                  height: levelHeight,
                  Preview: drawTool.Preview,
                }
              : undefined,
        }
      : undefined

  const { drag, dragging, selectionEnabled, selectLevelNode, selection } = toolSession
  const { hoveredNodeId, selectedNodeId, setHoveredNodeId } = selection
  const palette = useSitePalette()
  const [cloudCover, setCloudCover] = useState<CloudCover>(0)
  const [time, setTime] = useState<string>(daylightPreview.times[1])
  const belowSite = referenceOrigin[1] < siteReference.origin[1]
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
    toolSession.clearPoint()
    /* 用 revision 通知两个视口丢弃换位前尚未完成的手势 */
    setLayoutRevision((revision) => revision + 1)
  }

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
        disabled={dragging}
        onDraw={toolSession.startDrawing}
        onStart={toolSession.startPlacement}
      />
      {/* 编辑器主视口，负责排布二维和三维内容 */}
      <EditorViewports
        isEditing={dragging}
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
  const snapshot = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  )

  const [selectedLevelId, setSelectedLevelId] = useState<string | null>(null)
  const {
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
  } = useMemo(
    /* 仅文档或选层变化时重建视口所需的数据 */
    () => getSceneLevels(snapshot, registry, selectedLevelId),
    [snapshot, registry, selectedLevelId],
  )
  const activeLevelForCommit = useRef(activeLevelId)
  useLayoutEffect(
    /* 固定会话的回退选择，供交互开始时保存的提交回调读取当前楼层 */
    () => {
      activeLevelForCommit.current = activeLevelId
      if (selectedLevelId !== activeLevelId) setSelectedLevelId(activeLevelId)
    },
    [activeLevelId, selectedLevelId],
  )
  const {
    validatePlacement,
    commitSiteBoundary,
    commitTwoPointDrawing,
    commitPolygon,
    commitNewNode,
    commitNodeMove,
  } = useMemo(
    /* 工具保留的旧回调也必须读取最新快照与当前工作层 */
    () =>
      createEditorOperations(
        sceneStore,
        registry,
        /* 操作确认时读取活动层 */ () => activeLevelForCommit.current,
        site?.id,
      ),
    [sceneStore, registry, site?.id],
  )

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
