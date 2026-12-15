/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */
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
import { WallMaterialProvider } from '@gl/architecture/render'
/**
 * createSceneStore 创建场景状态的Store ，里面会保存所有的场景节点以及根节点，EditorSession会通过它创建当前编辑会话的Store
 * createEditorOperations 复核每次确认操作
 */
import { createSceneStore, type NodeRegistry } from '@gl/core'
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
  getFloorMoveTarget,
  NodeActionMenu,
  PlanNodePlacementPreview,
  useToolSession,
} from '@gl/editor-web'
import {
  type BlockNode,
  blockDefinition,
  getBlockRotation,
  migrateBoxNodes,
  SiteNodeSchema,
} from '@gl/nodes'
import { getBlockPlanEdges } from '@gl/nodes/render'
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
 * levels 提供工作范围和楼层坐标，operations 提供预览校验与正式提交入口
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
  levels,
  operations,
  registry,
  onSelectLevel,
}: {
  levels: ReturnType<typeof getSceneLevels>
  operations: ReturnType<typeof createEditorOperations>
  registry: NodeRegistry
  onSelectLevel: (levelId: string) => void
}) {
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
  } = levels
  const {
    commitSiteBoundary: onCommit,
    commitTwoPointDrawing: onCommitTwoPointDrawing,
    commitPolygon: onCommitPolygon,
    commitNewNode: onPlaceNode,
    commitNodeMove: onMoveNode,
    validatePlacement,
  } = operations
  const boundary = site?.boundary
  const buildingId = building?.id ?? null
  const referenceOrigin: [number, number, number] = [x, y + (activeLevel?.elevation ?? 0), z]
  const referenceRotation = building?.rotation ?? siteReference.rotation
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
  const moveTarget =
    selectionEnabled || toolSession.capturedNode
      ? getFloorMoveTarget(
          levelNodes.find(
            /* 找到选中构件，移动能力由注册表统一判断 */
            (node) => node.id === selectedNodeId,
          ),
          registry,
        )
      : undefined

  const { capturedNode, cancel, meshMode, mesh, hoverComponent, selectComponent } = toolSession
  const block =
    mesh && mesh.nodeId === moveTarget?.node.id && moveTarget.node.type === blockDefinition.type
      ? (moveTarget.node as BlockNode)
      : undefined
  const edges = useMemo(
    /* 只在目标或边模式变化时派生俯视边，不随悬停重建 */
    () => (block && meshMode === 'edge' ? getBlockPlanEdges(block) : undefined),
    [block, meshMode],
  )
  const componentIds = useMemo(
    /* 正式拓扑变化时按组件种类核对 ID，保留仍存在的选择 */
    () => {
      if (!block || !meshMode) return undefined
      const { vertices, edges, faces } = block.topology
      const items = meshMode === 'vertex' ? vertices : meshMode === 'edge' ? edges : faces
      return new Set(items.map(/* item 持有节点内稳定 ID */ (item) => item.id))
    },
    [block, meshMode],
  )
  useLayoutEffect(
    /* 同一节点更换拓扑后，不能继续选中或悬停已删除的组件 */
    () => {
      if (!mesh || !componentIds) return
      if (mesh.selected && !componentIds.has(mesh.selected)) selectComponent(null)
      if (mesh.hover && !componentIds.has(mesh.hover.id)) hoverComponent(mesh.hover.view, null)
    },
    [componentIds, mesh, selectComponent, hoverComponent],
  )
  useLayoutEffect(
    /* 目标消失、被替换或切换时，旧手柄不能继续驱动候选 */
    () => {
      if (capturedNode && capturedNode !== moveTarget?.node) cancel()
      if (meshMode && !block) {
        cancel()
        selection.setSelectedNodeId(null)
      }
    },
    [capturedNode, moveTarget?.node, cancel, meshMode, block, selection.setSelectedNodeId],
  )

  const moveInPlan = moveTarget ? planRenderers.has(moveTarget.node.type) : false
  const moveInScene = moveTarget ? sceneRenderers.has(moveTarget.node.type) : false

  /* 空白短点击清除构件选择和两侧共享的场地选边 */
  function clearSelection() {
    selectLevelNode(null)
  }

  /* 将平面图命中的 nodeId 写入共用悬停状态 */
  function hoverFromPlan(nodeId: string | null) {
    if (!meshMode) setHoveredNodeId('2d', nodeId)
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

  /* 上方操作栏只负责启动移动，保留原有取点和吸附行为 */
  function startSelectedMove() {
    if (!moveTarget) return
    toolSession.startPlacement(
      moveTarget.node,
      /* candidate 的位置交给原移动确认入口 */
      (candidate) => onMoveNode(moveTarget, candidate.position),
    )
  }

  const handles =
    !meshMode && moveTarget?.node.type === blockDefinition.type
      ? {
          ...toolSession.handleInput,
          target: moveTarget,
          captured: !!toolSession.capturedNode,
          /* release 释放捕获，start 是抓取方向，free 表示按下时已持有 Alt */
          start(release: () => void, start: PlanPoint, free: boolean) {
            const { position, rotation } = moveTarget.node
            if (typeof rotation !== 'number') return
            toolSession.startPlacement(
              moveTarget.node,
              /* candidate 仅提交经过占用校验的朝向 */
              (candidate) =>
                operations.commitBlockRotation(moveTarget, candidate.rotation as number),
              {
                cancelDrag: release,
                rotation: {
                  start,
                  initial: rotation,
                  free,
                  /* point 从起始方向计算未吸附的转角 */
                  angleAt: (point) => getBlockRotation([position[0], position[2]], 0, start, point),
                },
              },
            )
          },
        }
      : undefined

  const moveActions =
    selectionEnabled && !meshMode && moveTarget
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
            /* 菜单移动等待下一次取点确认 */
            run: startSelectedMove,
          },
        ]
      : undefined
  if (moveActions && moveTarget?.node.type === blockDefinition.type) {
    moveActions.push({
      id: 'edit-mesh',
      label: '编辑网格',
      icon: (
        /* 方格标识进入拓扑编辑 */
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M3 12h18M12 3v18" />
        </svg>
      ),
      run: toolSession.startMeshEdit,
    })
  }

  /* inline 表示平面视口负责定位，分屏时只挂载一份菜单 */
  function selectionMenu(inline: boolean) {
    if (!mesh && !moveActions) return undefined
    return (
      /* 两种菜单共用定位和焦点，点边面选择归工具会话 */
      <NodeActionMenu actions={moveActions ?? []} editing={toolSession} inline={inline} />
    )
  }

  const selectedOverlay = selectionMenu(false)

  const levelSelection = {
    mesh:
      mesh && block && palette
        ? {
            mode: mesh.mode,
            topology: block.topology,
            selected: mesh.selected,
            hovered: mesh.hover?.id ?? null,
            colors: {
              base: palette.alignmentLineColor,
              hover: palette.nodeHoverColor,
              selected: palette.nodeSelectionColor,
            },
            /* id 指向三维命中的真实组件 */
            hover: (id: string | null) => hoverComponent('3d', id),
            select: selectComponent,
          }
        : undefined,
    hoveredNodeId,
    selectedNodeId: selectionEnabled ? selectedNodeId : null,
    hoverColor: palette?.nodeHoverColor,
    hiddenHoverColor: palette?.hiddenHoverColor,
    hiddenSelectionColor: palette?.hiddenSelectionColor,
    selectionColor: mesh ? undefined : palette?.nodeSelectionColor,
    onHover: selectionEnabled && !meshMode ? hoverFromScene : undefined,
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
              handles={handles}
              scopeId={activeLevelId}
              layoutRevision={layoutRevision}
              boundary={boundary}
              reference={reference}
              navigation={navigation.plan}
              drag={drag}
              meshEdges={
                mesh && block && edges
                  ? {
                      edges,
                      position: block.position,
                      rotation: block.rotation,
                      selected: mesh.selected,
                      hovered: mesh.hover?.id ?? null,
                      /* id 只来自上表面边段 */
                      hover: (id) => hoverComponent('2d', id),
                      select: selectComponent,
                    }
                  : undefined
              }
              nodeSelection={
                selectionEnabled ? { onHover: hoverFromPlan, onSelect: selectLevelNode } : undefined
              }
              selectionActions={
                moveInPlan && moveTarget && (moveActions || meshMode)
                  ? {
                      nodeId: moveTarget.node.id,
                      content: selectionMenu(true),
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
                      selectedNodeId={meshMode === 'edge' ? null : levelSelection.selectedNodeId}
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
            /* 由宿主为三维视口统一提供墙面与封边的主题颜色 */
            <WallMaterialProvider palette={palette}>
              {/* 3D 编辑层，组装楼层构件、场地手柄和工具预览 */}
              <Editor3D
                handles={handles}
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
            </WallMaterialProvider>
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
      return { sceneStore: createSceneStore(migrateBoxNodes(initialDocument), registry), registry }
    },
  )
  const snapshot = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  )

  const [selectedLevelId, setSelectedLevelId] = useState<string | null>(null)
  const levels = useMemo(
    /* 仅文档或选层变化时重建视口所需的数据 */
    () => getSceneLevels(snapshot, registry, selectedLevelId),
    [snapshot, registry, selectedLevelId],
  )
  const { activeLevelId, site } = levels
  const activeLevelForCommit = useRef(activeLevelId)
  useLayoutEffect(
    /* 固定会话的回退选择，供交互开始时保存的提交回调读取当前楼层 */
    () => {
      activeLevelForCommit.current = activeLevelId
      if (selectedLevelId !== activeLevelId) setSelectedLevelId(activeLevelId)
    },
    [activeLevelId, selectedLevelId],
  )
  const operations = useMemo(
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
        levels={levels}
        operations={operations}
        registry={registry}
        onSelectLevel={setSelectedLevelId}
      />
    </div>
  )
}
