/* 最后修改时间：2026-12-03；Edit By 性感蟑螂-Sliye */
/** 组装楼层编辑会话、工具输入和双视口预览 */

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
  type CloudCover,
  createDrawToolCursor,
  createViewportNavigation,
  DrawToolCursor,
  EditorViewports,
  EnvironmentPanel,
  type FloorMoveTarget,
  getFloorMoveTarget,
  NodeActionMenu,
  NodePlacementPreview,
  type PlacementNode,
  PlanNodePlacementPreview,
  resolveFloorMove,
  SiteBoundaryEditor,
  SitePlanView,
  useNodePlacement,
  useNodeSelection,
  useSiteBoundaryDrag,
} from '@gl/editor-web'
import { MoveIcon } from '@gl/ui-web'
import {
  type PlanPoint,
  type PlanReference,
  PlanSceneRenderer,
  SceneRenderer,
  Viewer,
} from '@gl/viewer-web'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useSitePalette } from '@/hooks/use-site-palette'
import { daylightPreview } from '@/lib/daylight-preview'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { planRenderers, sceneRenderers } from '@/lib/scene-renderers'
import { BuildPalette, type DrawTool } from './build-palette'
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
  const [layoutRevision, setLayoutRevision] = useState(0)
  const placement = useNodePlacement(onPlaceNode, validatePlacement, registry)
  // 记录当前得选中得绘制工具
  const [drawTool, setDrawTool] = useState<DrawTool | null>(null)
  const cursor = useMemo(
    /* 每次激活工具使用独立的悬停预览 */
    () => drawTool && createDrawToolCursor(drawTool.gridStep),
    [drawTool],
  )
  const gridStep = useSyncExternalStore(
    /* 工具未激活时无需订阅，step 相同时 React 跳过更新 */
    (notify) => cursor?.store.subscribe(notify) ?? (() => {}),
    /* 光标连续移动时，宿主只读取当前格距 */
    () => cursor?.store.getState().step,
    /* 服务端初始没有绘制会话 */
    () => undefined,
  )
  useEffect(
    /* 仅当前绘制工具接收自己的网格快捷键 */
    () => cursor?.listenForGridStep(),
    [cursor],
  )
  const buildToolActive = placement.active || drawTool !== null

  useEffect(
    /* 绘制工具共用退出键 */
    () => {
      if (!drawTool) return
      const controller = new AbortController()
      window.addEventListener(
        'keydown',
        /* event 提供按键，已由面板处理的 Esc 留给面板 */
        (event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) setDrawTool(null)
        },
        { signal: controller.signal },
      )
      /* 退出工具或卸载会话时释放监听 */
      return () => controller.abort()
    },
    [drawTool],
  )

  const drag = useSiteBoundaryDrag(
    boundary,
    isSiteBoundaryValid,
    onCommit,
    !buildToolActive,
    /* 场地选边或手柄接管后，退出共用构件单选 */
    () => setSelectedNodeId(null),
  )
  const palette = useSitePalette()
  const [cloudCover, setCloudCover] = useState<CloudCover>(0)
  const [time, setTime] = useState<string>(daylightPreview.times[1])
  const belowSite = referenceOrigin[1] < siteReference.origin[1]
  const selectionEnabled = !buildToolActive && drag.draft === null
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
  const placementInPlan = placement.activeType !== null && planRenderers.has(placement.activeType)
  const placementInScene = placement.activeType !== null && sceneRenderers.has(placement.activeType)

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
    cursor?.onMove(null)
    placement.clearPoint()
    /* 用 revision 通知两个视口丢弃换位前尚未完成的手势 */
    setLayoutRevision((revision) => revision + 1)
  }

  const resetLevelInteraction = useEffectEvent(
    /* 取消旧楼层的草稿、指针捕获与两侧命中 */
    () => {
      setDrawTool(null)
      placement.cancelPlacement()
      drag.resetBoundaryInteraction()
      clearHoveredNodeId()
      setSelectedNodeId(null)
    },
  )
  useLayoutEffect(() => resetLevelInteraction(),
    /* 活动楼层变化后在下一次输入前清理旧范围，显示布局继续保留 */
    [activeLevelId])

  /* 用选中构件建立移动草稿，确认时只把候选位置交给宿主 */
  function startSelectedMove() {
    if (!moveTarget) return
    placement.startPlacement(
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
        activeToolId={drawTool?.id ?? (placement.intent === 'create' ? placement.activeType : null)}
        disabled={drag.draft !== null}
        onDraw={
          /* tool 提供卡片选定的绘制工具，切换前释放摆放草稿 */
          (tool) => {
            placement.cancelPlacement()
            setDrawTool(tool)
          }
        }
        onStart={
          /* node 是待摆放模板，切换时释放绘制工具 */
          (node) => {
            setDrawTool(null)
            placement.startPlacement(node)
          }
        }
      />
      {/* 编辑器主视口，负责排布二维和三维内容 */}
      <EditorViewports
        isEditing={drag.draft !== null}
        feedback={drawTool ? `${drawTool.hint} · Ctrl 切换网格：${gridStep} m` : placement.feedback}
        snapping={placement.snapping}
        selectionActions={{
          scene: !moveInPlan && moveInScene ? selectedOverlay : undefined,
        }}
        floorSelection={{ groups: levelGroups, activeLevelId, onSelect: onSelectLevel }}
        onLayoutChange={clearViewportInput}
        plan={
          <>
            {/* 场地平面图 二维画布 ，共享选边和角点草稿 */}
            <SitePlanView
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
              planPointer={
                placementInPlan && placement.activeNodeId !== null
                  ? {
                      nodeId: placement.activeNodeId,
                      /* point 已换算到楼层局部平面，交给同一个摆放会话 */
                      onMove: (point) => placement.updatePoint(point, '2d'),
                      /* 用 point 的最终点击位置重新计算并确认候选 */
                      onClick: (point) => placement.confirmPlacement(point, '2d'),
                    }
                  : cursor && drawTool
                    ? {
                        nodeId: drawTool.id,
                        /* point 已由平面视口投影至活动楼层 */
                        onMove: (point) => cursor.onMove(point, '2d'),
                      }
                    : undefined
              }
              renderFloor={
                /* 两个平面层都使用活动楼层的局部坐标 */
                ({ pixelsPerMeter, heading, center, width, height }) => (
                  <>
                    {/* 根据宿主注册绘制平面构件，沿用共享选择状态 */}
                    <PlanSceneRenderer
                      nodes={levelNodes}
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
                    {cursor && drawTool && palette && (
                      <DrawToolCursor source={cursor} icon={drawTool.icon} color={palette.alignmentLineColor}
                        pixelsPerMeter={pixelsPerMeter} heading={heading} center={center} width={width} height={height} />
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
              {/* 三维画布，使用楼层参考定位相机与网格 */}
              <Viewer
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
                navigationBlocked={drag.draft !== null}
                scopeId={activeLevelId}
                layoutRevision={layoutRevision}
                onPointerMissed={selectionEnabled ? clearSelection : undefined}
                planPointer={
                  placementInScene
                    ? {
                        reference: {
                          origin: [
                            referenceOrigin[0],
                            referenceOrigin[1] + placement.referenceHeight,
                            referenceOrigin[2],
                          ],
                          rotation: referenceRotation,
                        },
                        nodeId: placement.activeNodeId ?? undefined,
                        /* point 来自三维参考面，交给同一个摆放会话 */
                        onMove: (point) => placement.updatePoint(point, '3d'),
                        /* 用 point 的最终点击位置重新计算并确认候选 */
                        onClick: (point) => placement.confirmPlacement(point, '3d'),
                      }
                    : cursor && drawTool
                      ? {
                          nodeId: drawTool.id,
                          /* 三维离开事件仅清除本侧的悬停 */
                          onMove: (point) => cursor.onMove(point, '3d'),
                        }
                      : undefined
                }
              >
                {boundary && palette && (
                  <>
                    {/* 默认的绿色场地编辑区域 */}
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
                    <group
                      key={layer.id}
                      position={layer.origin}
                      rotation={[0, referenceRotation, 0]}
                    >
                      {/* 使用同一套注册的三维构件显示 */}
                      <SceneRenderer
                        nodes={layer.nodes}
                        renderers={sceneRenderers}
                        hiddenNodeId={
                          layer.id === activeLevelId ? placement.replacedNodeId : undefined
                        }
                        selection={
                          layer.id === activeLevelId
                            ? {
                                ...levelSelection,
                                overlay: !split && moveInScene ? selectedOverlay : undefined,
                              }
                            : undefined
                        }
                      />
                    </group>
                  ),
                )}
                {/* 活动工具的悬停反馈订阅楼层落点 */}
                {cursor && drawTool && palette && (
                  <DrawToolCursor source={cursor} reference={reference} icon={drawTool.icon}
                    gridColor={palette.gridColor} color={palette.alignmentLineColor} />
                )}
                {/* 共享摆放预览使用楼层参考绘制构件和对齐距离 */}
                <NodePlacementPreview
                  source={placement.preview}
                  reference={{ origin: referenceOrigin, rotation: referenceRotation }}
                  renderers={sceneRenderers}
                  gridColor={palette?.gridColor}
                  feedbackColors={
                    palette
                      ? { valid: palette.selectionColor, invalid: palette.invalidColor }
                      : undefined
                  }
                  alignmentColors={
                    palette
                      ? { line: palette.alignmentLineColor, marker: palette.selectionColor }
                      : undefined
                  }
                />
              </Viewer>
              {/* 天空状态条位于三维视口左下角，云量随当前编辑会话保留 */}
              <EnvironmentPanel cloudCover={cloudCover} onCloudCoverChange={setCloudCover}
                daylight={{ ...daylightPreview, time, onChange: setTime }} />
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
    const result = checkFloorPlacement(
      node,
      sceneStore.getState(),
      registry,
      movingNodeId,
      alignmentMode,
    )
    return 'volume' in result && result.volume.levelId !== activeLevelForCommit.current
      ? ({ status: 'invalid', reason: '构件所属楼层已切换' } as const)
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
