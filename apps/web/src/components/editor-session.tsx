/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */
/** 组装楼层编辑会话、历史命令、工具输入和双视口预览 */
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
import { collectWallSnapTargets, createWallPolygonValidator, wallDefinition } from '@gl/architecture'
import { RoomFloorMaterialProvider, WallMaterialProvider } from '@gl/architecture/render'
/**
 * createSceneStore 创建场景状态的Store ，里面会保存所有的场景节点以及根节点，EditorSession会通过它创建当前编辑会话的Store
 * createEditorOperations 复核每次确认操作
 */
import type { createSceneStore, NodeRegistry } from '@gl/core'
/**
 * 整个场景的文档的数据结构
 */
import type { SceneDocument } from '@gl/core/schema'
/**
 * useToolSession 协调绘制、摆放、场地边界拖动和构件选择
 */
import {
  type ActionView,
  type CloudCover,
  createViewportNavigation,
  DrawToolCursor,
  Editor2D,
  Editor3D,
  EditorViewports,
  EnvironmentPanel,
  getFloorMoveTarget,
  NodeInspector,
  PlanNodePlacementPreview,
  useFaceResize,
  useToolSession,
} from '@gl/editor-web'
import { SiteNodeSchema } from '@gl/nodes'
import { type MeshPreviewSource, type PlanPoint, type PlanReference, PlanSceneRenderer } from '@gl/viewer-web'
import {
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useSitePalette } from '@/hooks/use-site-palette'
import { daylightPreview } from '@/lib/daylight-preview'
import type { DrawTool } from '@/lib/drawing-tools'
import { createEditorOperations } from '@/lib/editor-operations'
import { createMeshPreviewSource, type MeshState } from '@/lib/mesh-preview'
import { createEditorNodeActions, useEditorNodeActions } from '@/lib/node-actions'
import { loadSceneDocument } from '@/lib/scene-file'
import { getSceneLevels } from '@/lib/scene-levels'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { getRoomDisplay, inspectNode, planRenderers, sceneRenderers } from '@/lib/scene-renderers'
import { prepareWallMergePreview } from '@/lib/wall-merge-preview'
import { BuildPalette } from './build-palette'
import { RoomLabels } from './room-labels'
import { SceneFileControls } from './scene-file-controls'
import { SiteDisplay } from './site-display'

const siteReference: PlanReference = { origin: [0, 0, 0], rotation: 0 }

/* 校验拖动草稿 points 是否满足场地节点的边界字段约束 */
function isSiteBoundaryValid(points: readonly PlanPoint[]) {
  return SiteNodeSchema.shape.boundary.safeParse(points).success
}

/*
 * levels 提供工作范围和楼层坐标，operations 提供预览校验与正式提交入口
 * history 提供当前文档的撤销重做命令和可用状态
 * 将 boundary 和拖动草稿同时交给二维、三维视口，onCommit 校对正式点列后提交确认坐标
 * referenceOrigin 和 referenceRotation 是三维网格的楼层参考
 * levelNodes 提供活动楼层的可编辑构件，levelLayers 提供三维显示范围和各层原点，footprints 提供共享占地
 * registry 提供构件声明的空间编辑能力，nodeActions 提供本次会话的操作插件
 * activeLevelId 提供构件父级，levelHeight 提供绘制层高，绘制与摆放回调提交已确认的候选
 * levelGroups 提供可选楼层，onSelectLevel 将新楼层 ID 交给宿主
 * buildingId 确定取景所属楼栋，跨楼栋时回到新楼层原点
 * validatePlacement 检查当前候选在楼层内是否有空间冲突
 * 2D 3D的内容交给EditorViewports，plan里面Editor2D的是2D内容，
 * scene 由 Editor3D 组装三维画布和编辑工具，宿主提供 SiteDisplay
 */
function EditableSite({
  fileControls,
  levels,
  history,
  operations,
  registry,
  nodeActions,
  onSelectLevel,
}: {
  fileControls: ReactNode
  levels: ReturnType<typeof getSceneLevels>
  history: Pick<ReturnType<typeof createSceneStore>, 'undo' | 'redo' | 'getHistoryState'>
  operations: ReturnType<typeof createEditorOperations>
  registry: NodeRegistry
  nodeActions: ReturnType<typeof createEditorNodeActions>
  onSelectLevel: (levelId: string) => void
}) {
  const {
    activeLevelId,
    activeLevel,
    levelHeight,
    levelGroups,
    levelNodes,
    nodesByLevel,
    footprints,
    building,
    site,
    x,
    y,
    z,
  } = levels
  const { displayFootprints, labels, lightAnchors, receivers } = useMemo(
    /** 同一正式快照只组装一份显示数据，工具继续使用原始占地 */
    () => getRoomDisplay(levels),
    [levels],
  )
  const {
    commitSiteBoundary: onCommit,
    commitTwoPointDrawing: onCommitTwoPointDrawing,
    commitPolygon: onCommitPolygon,
    commitNewNode: onPlaceNode,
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
        levelHeight === undefined ? undefined : { registry, height: levelHeight, footprints, nodesByLevel },
      ),
    [levelNodes, activeLevelId, registry, levelHeight, footprints, nodesByLevel],
  )
  const { endpoints: wallEndpoints, bodies: wallBodies } = useMemo(
    /* 从当前正式楼层快照提取精确端点，供单墙和多边形共用 */
    () => collectWallSnapTargets(levelNodes, activeLevelId, footprints,
      levelHeight === undefined ? undefined : { height: levelHeight, nodesByLevel }),
    [levelNodes, activeLevelId, footprints, levelHeight, nodesByLevel],
  )
  const toolSession = useToolSession<DrawTool>(
    {
      history: {
        ...history.getHistoryState(),
        /** action 切换文档快照时，两侧都要丢弃跳转前按下但尚未释放的指针 */
        run(action) {
          if (history[action]())
            setLayoutRevision(/** revision 标识旧输入范围 */ (revision) => revision + 1)
        },
      },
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
  /** 每个会话独享一份权重，拖动时刻只更新绘制参数，不重建完成面 */
  const [nightWeight] = useState({ value: 0 })
  const belowSite = referenceOrigin[1] < siteReference.origin[1]
  const { capturedNode, cancel, meshMode, mesh, hoverComponent, selectComponent } = toolSession
  const { selectedNodeIds, actionError } = selection
  const multiple = selectedNodeIds.length > 1
  const wallMerge = useMemo(
    /** 选择或文档变化时才校验整组，普通悬停和取景复用结果 */
    () => multiple ? prepareWallMergePreview(levels, selectedNodeIds) : undefined,
    [levels, multiple, selectedNodeIds],
  )
  const { numeric } = placement
  const showInspector = selectionEnabled || !!numeric
  const selectedNode =
    showInspector || capturedNode
      ? levelNodes.find(
          /* node 必须属于当前工作层 */
          (node) => node.id === selectedNodeId,
        )
      : undefined
  const moveTarget = getFloorMoveTarget(selectedNode, registry)
  const inspector = useMemo(
    /** 属性栏在输入时保持挂载，画布仍由工具独占 */
    () => showInspector && !multiple && selectedNode ? inspectNode(selectedNode, levels, operations) : undefined,
    [showInspector, multiple, selectedNode, levels, operations],
  )
  const inspection = selectionEnabled ? inspector : undefined
  const {
    resizing,
    editingEndpoint,
    snappingMove,
    invalid: resizeInvalid,
    conflictId,
  } = useFaceResize(inspection?.resize, layoutRevision, placement.snapping)
  const {
    menu,
    handles,
    topology,
    resolvePreview,
    commitTranslation,
    commitScale,
    commitComponentRotation,
  } = useEditorNodeActions(nodeActions, selectedNode, {
    moveTarget,
    wallMove: inspection?.wallMove,
    wallMerge,
    toolSession,
    operations,
  })
  const componentIds = useMemo(
    /* 正式拓扑变化时按组件种类核对 ID，保留仍存在的选择 */
    () => {
      if (!topology || !meshMode) return undefined
      const { vertices, edges, faces } = topology
      const items = meshMode === 'vertex' ? vertices : meshMode === 'edge' ? edges : faces
      return new Set(items.map(/* item 持有节点内稳定 ID */ (item) => item.id))
    },
    [topology, meshMode],
  )
  useLayoutEffect(
    /* 同一节点更换拓扑后，不能继续选中或悬停已删除的组件 */
    () => {
      if (!mesh || !componentIds) return
      if (mesh.selected && !componentIds.has(mesh.selected)) selectComponent(null)
      if (mesh.hover && !componentIds.has(mesh.hover)) hoverComponent(null)
    },
    [componentIds, mesh, selectComponent, hoverComponent],
  )
  useLayoutEffect(
    /* 目标消失、被替换或切换时，旧手柄不能继续驱动候选 */
    () => {
      if (multiple && !wallMerge) selection.setSelectedNodeId(null)
      if (capturedNode && capturedNode !== moveTarget?.node) cancel()
      if (mesh?.source && mesh.source !== selectedNode) {
        mesh.drag?.cancel()
        mesh.extrusion?.finish(null)
      }
      if (meshMode && !topology) {
        cancel()
        selection.setSelectedNodeId(null)
      } else if (selectionEnabled && selectedNodeId && !selectedNode) {
        /** 撤销新建后清除原选择，重做恢复相同 ID 时不自动选中 */
        selection.setSelectedNodeId(null)
      }
    },
    [
      capturedNode,
      multiple,
      wallMerge,
      moveTarget?.node,
      cancel,
      meshMode,
      mesh?.source,
      mesh?.drag,
      mesh?.extrusion,
      selectedNode,
      selectedNodeId,
      selectionEnabled,
      topology,
      selection.setSelectedNodeId,
    ],
  )

  /** nodeId 来自当前视口，同层墙体可用 Ctrl 切换多选成员，合并资格由建筑包判定 */
  function selectNode(nodeId: string | null, additive: boolean) {
    const node = nodeId ? levels.snapshot.nodes[nodeId] : undefined
    const extend = additive && selectedNode?.type === wallDefinition.type &&
      node?.type === wallDefinition.type && node.parentId === activeLevelId
    selectLevelNode(nodeId, extend)
  }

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
  function clearViewportInput(next: ActionView | 'split') {
    if (next === '2d' && meshMode) toolSession.finishMeshEdit()
    toolSession.clearPoint()
    /* 用 revision 通知两个视口丢弃换位前尚未完成的手势 */
    setLayoutRevision((revision) => revision + 1)
  }

  /** 网格草稿按引用只派生一次，两侧渲染与菜单读取同一份候选和错误信息 */
  function createMeshPreview() {
    if (!mesh || !topology || !palette || !selectedNode || !resolvePreview) return
    const { meshFeedback } = toolSession.meshPreview

    /** current 是当前编辑对象的实时测量，正式文档和选中身份不随预览替换 */
    const display = (current: MeshState) => {
      const { component, candidate, reason } = resolvePreview(current)
      /* 单点围绕自身旋转或缩放没有位移，只把领域判断可保持共面的局部轴交给视口 */
      const vertexAxes = current.mode === 'vertex' ? component?.axes : undefined
      const lockedVertex =
        component &&
        vertexAxes &&
        !vertexAxes.x &&
        !vertexAxes.y &&
        !vertexAxes.z &&
        !Object.values(component.constraints.planes).some(Boolean)
      const hint = lockedVertex
        ? '顶点受相邻面约束，无法沿局部轴移动，请改选相邻边或面'
        : vertexAxes && reason
          ? `${reason} · 请缩短位移或改选相邻边或面`
          : reason

      const invalidColor =
        (current.drag || current.extrusion) && reason ? palette.invalidColor : undefined
      const message = meshFeedback(current)
      return {
        node: candidate ?? selectedNode,
        stroke: invalidColor,
        feedback: hint ? `${message} · ${hint}` : message,
        invalid: !!hint,
        mesh: {
          /* 无可用方向时保留顶点高亮和清选操作，不创建空手柄 */
          gizmo:
            component && !lockedVertex && current.tool === 'transform'
              ? {
                  anchor: component.anchor,
                  translationOnly: vertexAxes,
                  constraints: component.constraints,
                  colors: palette.gizmo,
                  active: current.drag?.constraint,
                  /* 将三维输入绑定到本次按下看到的正式节点 */
                  start: toolSession.startMeshMove.bind(null, selectedNode),
                  update: toolSession.updateMeshMove,
                  /* 手势释放时按当前约束选用插件提供的提交入口 */
                  end: toolSession.endMeshMove.bind(null, {
                    translate: commitTranslation,
                    scale: commitScale,
                    rotate: commitComponentRotation,
                  }),
                }
              : undefined,
          mode: current.mode,
          extrusion: current.extrusion,
          topology: candidate?.topology ?? topology,
          selected: current.selected,
          hovered: current.hover,
          colors: {
            base: invalidColor ?? palette.alignmentLineColor,
            hover: palette.nodeHoverColor,
            selected: invalidColor ?? palette.nodeSelectionColor,
          },
          /* id 指向三维命中的真实组件 */
          hover: hoverComponent,
          select: selectComponent,
        },
      }
    }

    return createMeshPreviewSource(toolSession.meshPreview, display)
  }

  const meshPreview = createMeshPreview()
  /** 自由移动只在冲突对象或联动墙组切换时刷新宿主，连续落点由两侧预览自行订阅 */
  function getMoveConflict() {
    const draft = placement.preview.getState().draft
    const result = draft?.placement?.result
    return draft?.evaluateMove && result?.status === 'conflict' ? result.nodeId : null
  }
  const moveConflict = useSyncExternalStore(
    placement.preview.subscribe,
    getMoveConflict,
    getMoveConflict,
  )
  /** 菜单移动在靠近缺口后才知道邻墙，离开时立即恢复正式轮廓 */
  function getMoveNeighbors() {
    const draft = placement.preview.getState().draft
    return draft?.evaluateMove ? draft.placement?.related : undefined
  }
  const moveNeighbors = useSyncExternalStore(
    placement.preview.subscribe, getMoveNeighbors, getMoveNeighbors,
  )
  const editingCurve = !!numeric || inspection?.resize?.getSnapshot().action === 'curve'
  const shapePreview = useMemo(
    /** 形状取点接管选中态后，仅让关联节点订阅同一份预览，避免逐帧刷新宿主 */
    (): MeshPreviewSource | undefined => {
      const source = placement.preview
      const draft = source.getState().draft
      const neighbors = moveNeighbors?.map(/** item 提供对应的正式节点 ID */ (item) =>
        levels.snapshot.nodes[item.node.id]!,
      ) ?? draft?.shape?.neighbors
      const main = moveNeighbors ? draft?.node : selectedNode
      if (!neighbors?.length || !main || (!moveNeighbors && !editingCurve)) return
      const related = new Map<string, MeshPreviewSource>()
      for (const node of neighbors) {
        const original = { node }
        related.set(node.id, {
          subscribe: source.subscribe,
          /** 无候选或输入无效时恢复正式轮廓 */
          getSnapshot: () => source.getState().draft?.placement?.related?.find(
            /** item 对应原始节点身份 */ (item) => item.node.id === node.id,
          ) ?? original,
        })
      }
      const initial = { node: main }
      return { related, subscribe: source.subscribe, getSnapshot: /** 主构件由摆放预览接管 */ () => initial }
    },
    [placement.preview, selectedNode, editingCurve, moveNeighbors, levels.snapshot],
  )
  const selectedPreview = meshPreview ?? inspection?.resize ?? shapePreview
  const roomLabels = {
    labels,
    nodes: levels.snapshot.nodes,
    preview: numeric ? {
      subscribe: placement.preview.subscribe,
      /** 两侧标签直接订阅弓高候选的净区，取消和非法输入立即恢复正式读数 */
      getSnapshot: () => {
        const result = placement.preview.getState().draft?.placement?.result
        return result?.status === 'clear' && 'roomMeasurements' in result && result.roomMeasurements instanceof Map
          ? result.roomMeasurements : undefined
      },
    } : inspection?.roomPreview,
    selected: selectedNodeId,
    onSelect: selectionEnabled && !meshMode && !resizing && !handles?.captured ? selectLevelNode : undefined,
  }
  const meshMenu = meshPreview && menu ? { ...menu, feedbackSource: meshPreview } : undefined
  const levelSelection = {
    mesh: meshPreview?.getSnapshot().mesh,
    meshPreview: selectedPreview,
    hoveredNodeId: resizing ? (conflictId ?? null) : (moveConflict ?? hoveredNodeId),
    selectedNodeId: selectionEnabled ? selectedNodeId : null,
    hoverColor: resizing || moveConflict ? palette?.invalidColor : palette?.nodeHoverColor,
    hiddenHoverColor: palette?.hiddenHoverColor,
    hiddenSelectionColor: palette?.hiddenSelectionColor,
    selectionColor: mesh || multiple
      ? undefined
      : resizeInvalid
        ? palette?.invalidColor
        : palette?.nodeSelectionColor,
    onHover: selectionEnabled && !meshMode ? hoverFromScene : undefined,
    onSelect: selectionEnabled ? selectNode : undefined,
  }

  return (
    <>
      {/* Build 面板提供构件入口和预览内容 */}
      <BuildPalette
        fileControls={fileControls}
        levelId={activeLevelId}
        activeToolId={toolSession.activeToolId}
        disabled={dragging}
        onDraw={toolSession.startDrawing}
        onStart={toolSession.startPlacement}
      />
      {/* 编辑器主视口，负责排布二维和三维内容 */}
      <EditorViewports
        history={toolSession.history}
        isEditing={dragging}
        feedback={
          wallMerge
            ? (actionError ?? wallMerge.feedback)
            : resizing ? inspection?.feedback : meshMenu ? null : (toolSession.feedback ?? (inspection?.wallMove && actionError))
        }
        feedbackInInspector={editingCurve}
        snapping={
          mesh
            ? toolSession.meshSnapping
            : editingEndpoint || snappingMove || placement.snapping.showSnapping
              ? placement.snapping
              : null
        }
        selectionActions={resizing ? undefined : (meshMenu ?? menu)}
        floorSelection={{ groups: levelGroups, activeLevelId, onSelect: onSelectLevel }}
        sharedPanel={inspector?.showInPlan && selectedNode && (
          /** 单视图与分屏共用一份名称输入，切换视图不丢弃草稿 */
          <NodeInspector key={selectedNode.id} node={selectedNode} title={inspector.title} onClose={clearSelection}>
            {inspector.content}
          </NodeInspector>
        )}
        onLayoutChange={clearViewportInput}
        plan={
          /* actions 仅在平面视口拥有菜单时提供 */ (actions) => (
            <>
              {/* 场地平面图 二维画布 ，共享选边和角点草稿 */}
              <Editor2D
                resizing={resizing}
                handles={handles}
                scopeId={activeLevelId}
                layoutRevision={layoutRevision}
                boundary={boundary}
                reference={reference}
                navigation={navigation.plan}
                drag={drag}
                nodeSelection={
                  selectionEnabled && !meshMode
                    ? { onHover: hoverFromPlan, onSelect: selectNode }
                    : undefined
                }
                selectionActions={
                  actions && selectedNode
                    ? {
                        nodeId: selectedNode.id,
                        anchor: wallMerge?.planActionAnchor ?? inspection?.planActionAnchor,
                        content: actions,
                      }
                    : undefined
                }
                planPointer={planPointer}
                renderFloor={
                  /* 两个平面层都使用活动楼层的局部坐标 */
                  ({ pixelsPerMeter, heading, center, width, height, distanceFrom }) => (
                    <>
                      {/* 根据宿主注册绘制平面构件，沿用共享选择状态 */}
                      <PlanSceneRenderer
                        nodes={levelNodes}
                        meshPreview={selectedPreview}
                        footprints={displayFootprints}
                        renderers={planRenderers}
                        hoveredNodeId={levelSelection.hoveredNodeId}
                        selectedNodeId={levelSelection.selectedNodeId}
                        customOutline={!!inspection?.plan || multiple}
                        hiddenNodeId={placement.replacedNodeId}
                      >
                        {/* 标签固定在净区锚点，与构件重叠时由上层构件接收点击 */}
                        {labels.length > 0 && (
                          <RoomLabels
                            {...roomLabels}
                            view={{ pixelsPerMeter, heading, center, width, height }}
                          />
                        )}
                      </PlanSceneRenderer>
                      {/* 当前构件提供的平面选中标记 */}
                      {inspection?.plan?.({
                        pixelsPerMeter,
                        heading,
                        center,
                        width,
                        height,
                        distanceFrom,
                      })}
                      {/* 多选轮廓、分段标注与三维预览共用有序选择 */}
                      {wallMerge?.plan(heading, pixelsPerMeter)}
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
          )
        }
        scene={
          /* actions 由视口布局按插件策略唯一分配 */
          (actions) => (
            /** 只在可见楼层有净区时提供共享地板材质 */
            <RoomFloorMaterialProvider
              color={displayFootprints !== footprints ? palette?.roomFloorColor : undefined}
              ceilingColor={palette?.roomCeilingColor}
              nightLightColor={palette?.roomNightLightColor}
              nightWeight={nightWeight}
              lightAnchors={lightAnchors}
              receivers={receivers}
            >
              {/* 由宿主为三维视口统一提供墙面与封边的主题颜色 */}
              <WallMaterialProvider palette={palette}>
              {/* 3D 编辑层，组装楼层构件、场地手柄和工具预览 */}
              <Editor3D
                resizing={resizing}
                handles={handles}
                referenceOrigin={referenceOrigin}
                referenceRotation={referenceRotation}
                cameraOffset={[0, 20, 14]}
                atmosphereDate={Date.parse(`2026-11-26T${time}:00+08:00`)}
                nightLighting={{ weight: nightWeight, time, ...daylightPreview.arc }}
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
                levelLayers={levels.levelLayers}
                overlay={labels.length > 0 && (
                  /** 复用同一组楼层读数，按三维镜头独立投影 */
                  <RoomLabels {...roomLabels} reference={reference} />
                )}
                footprints={displayFootprints}
                renderers={sceneRenderers}
                selection={{
                  ...levelSelection,
                  overlay: multiple ? undefined : actions,
                }}
                selectionDecoration={
                  palette &&
                  (wallMerge?.scene(palette.alignmentLineColor, actions) ?? inspection?.scene?.(palette, reference))
                }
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
              {/* 选中构件共用三维视口右侧面板，切换节点时重置折叠状态 */}
              {showInspector && !multiple && selectedNode && !inspector?.showInPlan && (
                <NodeInspector
                  key={selectedNode.id}
                  node={selectedNode}
                  title={inspector?.title}
                  keepOpen={editingCurve}
                  onClose={
                    /** 关闭面板时退出组件编辑并清除对象选择 */ () => {
                      if (numeric) numeric.cancel()
                      if (meshMode) toolSession.finishMeshEdit()
                      selection.setSelectedNodeId(null)
                    }
                  }
                >
                  {/* 手柄拖动时沿用原有只读量测，空闲时显示构件提供的编辑入口 */}
                  {!resizing && inspector?.editor
                    ? inspector.editor(toolSession)
                    : inspector?.content}
                </NodeInspector>
              )}
              {/* 天空状态条位于三维视口左下角，云量随当前编辑会话保留 */}
              <EnvironmentPanel
                cloudCover={cloudCover}
                onCloudCoverChange={setCloudCover}
                daylight={{ ...daylightPreview, time, onChange: setTime }}
              />
              </WallMaterialProvider>
            </RoomFloorMaterialProvider>
          )
        }
      />
    </>
  )
}

/* initialDocument 为初始场景，nodeActions 允许客户端注入可动态注册的独立操作表 */
export function EditorSession({
  initialDocument,
  nodeActions,
}: {
  initialDocument: SceneDocument
  nodeActions?: ReturnType<typeof createEditorNodeActions>
}) {
  const [builtins] = useState(createEditorNodeActions)
  const [registry] = useState(createEditorSceneRegistry)
  const [{ sceneStore, sessionId }, setSession] = useState(
    /** 初始文档与文件导入共用 Box 迁移和完整的 Store 校验 */
    () => ({
      sceneStore: loadSceneDocument(initialDocument, registry),
      sessionId: 0,
    }),
  )
  const snapshot = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  )

  const [selectedLevelId, setSelectedLevelId] = useState<string | null>(null)
  /** next 已完成校验，切换会话时即使节点 ID 相同也重置选择、手势与视口 */
  function openDocument(next: typeof sceneStore) {
    setSelectedLevelId(null)
    setSession({ sceneStore: next, sessionId: sessionId + 1 })
  }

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
        key={sessionId}
        fileControls={
          /** 由宿主读写场景文件，工具会话只接收面板内容 */
          <SceneFileControls store={sceneStore} registry={registry} onOpen={openDocument} />
        }
        levels={levels}
        history={sceneStore}
        operations={operations}
        registry={registry}
        nodeActions={nodeActions ?? builtins}
        onSelectLevel={setSelectedLevelId}
      />
    </div>
  )
}
