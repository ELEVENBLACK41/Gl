/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

'use client'

import { BuildingNodeSchema, LevelNodeSchema, SiteNodeSchema } from '@gl/architecture/schema'
import {
  checkFloorPlacement,
  createSceneStore,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type NodeRegistry,
} from '@gl/core'
import type { SceneDocument } from '@gl/core/schema'
import {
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
import { useState, useSyncExternalStore } from 'react'
import { useSitePalette } from '@/hooks/use-site-palette'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { sceneRenderers } from '@/lib/scene-renderers'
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
 * levelNodes 是按同一楼层参考绘制并拾取的构件节点
 * registry 提供构件声明的空间编辑能力
 * activeLevelId 提供待放置构件的父级，onPlaceNode 与 onMoveNode 提交已确认的候选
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
  registry,
  activeLevelId,
  onPlaceNode,
  onMoveNode,
  validatePlacement,
}: {
  boundary: readonly PlanPoint[] | undefined
  onCommit: (points: readonly PlanPoint[], previousBoundary: readonly PlanPoint[]) => boolean
  referenceOrigin: [number, number, number]
  referenceRotation: number
  levelNodes: readonly SceneDocument['nodes'][string][]
  registry: NodeRegistry
  activeLevelId: string
  onPlaceNode: (node: PlacementNode) => string | null
  onMoveNode: (source: FloorMoveTarget, position: PlacementNode['position']) => string | null
  validatePlacement: (
    node: PlacementNode,
    movingNodeId?: string,
    alignmentMode?: FloorAlignmentMode,
  ) => FloorPlacementResult
}) {
  const placement = useNodePlacement(onPlaceNode, validatePlacement, registry)
  const drag = useSiteBoundaryDrag(boundary, isSiteBoundaryValid, onCommit, !placement.active)
  const palette = useSitePalette()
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
        onLayoutChange={clearViewportInput}
        plan={
          <>
            {/* 场地平面图，共享选边和角点草稿 */}
            <SitePlanView boundary={boundary} drag={drag} />
          </>
        }
        scene={
          <>
            {/* 三维画布，使用楼层参考定位相机与网格 */}
            <Viewer
              referenceOrigin={referenceOrigin}
              referenceRotation={referenceRotation}
              cameraOffset={[0, 20, 14]}
              groundColor="#e7ece8"
              gridStep={placement.snapping?.mode === 'grid' ? placement.snapping.step : undefined}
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
              {/* 将楼层局部坐标中的构件放入三维场景 */}
              <group position={referenceOrigin} rotation={[0, referenceRotation, 0]}>
                {/* 根据宿主注册的组件绘制正式构件并接收三维命中 */}
                <SceneRenderer
                  nodes={levelNodes}
                  renderers={sceneRenderers}
                  hiddenNodeId={placement.replacedNodeId}
                  selection={{
                    hoveredNodeId,
                    selectedNodeId: selectionEnabled ? selectedNodeId : null,
                    hoverColor: palette?.nodeHoverColor,
                    selectionColor: palette?.nodeSelectionColor,
                    onHover: selectionEnabled ? setHoveredNodeId : undefined,
                    onSelect: selectionEnabled ? setSelectedNodeId : undefined,
                    overlay: selectedOverlay,
                  }}
                />
              </group>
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

/* 用 initialDocument 初始化独立会话，以首层坐标为参考从正前方查看场地 */
export function EditorSession({ initialDocument }: { initialDocument: SceneDocument }) {
  const [{ sceneStore, registry }] = useState(
    /* 仅在会话挂载时创建 Store 和节点注册表 */
    () => {
      const registry = createEditorSceneRegistry()
      return { sceneStore: createSceneStore(initialDocument, registry), registry }
    },
  )
  const { nodes } = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  )

  const sceneNodes = Object.values(nodes)
  const activeLevel = LevelNodeSchema.parse(
    sceneNodes.find(
      /* 从默认场景的节点中定位首层 node */
      (node) => node.type === LevelNodeSchema.shape.type.value,
    ),
  )
  const building = BuildingNodeSchema.parse(nodes[activeLevel.parentId])
  const site = SiteNodeSchema.parse(nodes[building.parentId])
  const [x, y, z] = building.position
  const levelNodes = sceneNodes.filter(
    /* 当前楼层直接管理的构件使用楼层局部坐标 */
    (node) => node.parentId === activeLevel.id,
  )

  /* 对比 previousBoundary 和当前场地，防止把过时手势的 points 写入新轮廓 */
  function commitSiteBoundary(
    points: readonly PlanPoint[],
    previousBoundary: readonly PlanPoint[],
  ) {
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

  /* 从最新快照计算 node 的 alignmentMode 对齐反馈，移动时忽略 movingNodeId */
  function validatePlacement(
    node: PlacementNode,
    movingNodeId?: string,
    alignmentMode?: FloorAlignmentMode,
  ) {
    return checkFloorPlacement(node, sceneStore.getState(), registry, movingNodeId, alignmentMode)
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
        key={`${site.id}:${activeLevel.id}`}
        boundary={site.boundary}
        onCommit={commitSiteBoundary}
        referenceOrigin={[x, y + activeLevel.elevation, z]}
        referenceRotation={building.rotation}
        activeLevelId={activeLevel.id}
        onPlaceNode={commitNewNode}
        onMoveNode={commitNodeMove}
        validatePlacement={validatePlacement}
        levelNodes={levelNodes}
        registry={registry}
      />
    </div>
  )
}
