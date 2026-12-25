/** 按宿主注册的构件渲染器与楼层轮廓绘制三维节点并分派拾取 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon, SceneSnapshot } from '@gl/core'
import type { ThreeEvent } from '@react-three/fiber'
import { type ComponentType, type ReactNode, useRef } from 'react'
import type { BufferGeometry, Group, Vector3 } from 'three'
import { ObjectOverlay } from '../canvas/viewport-overlay'

import { MeshComponents } from './mesh-components'
import { gizmoReach } from './mesh-gizmo'
import type { MeshSelection } from './mesh-picking'
import { MeshPreview, type MeshPreviewSource } from './mesh-preview'
import { SceneOutlines } from './scene-outlines'

type SceneNode = SceneSnapshot['nodes'][string]

/* node 提供构件数据，preview 表示半透明且不参与拾取的预览模型 */
export type SceneNodeRenderer = ComponentType<{
  node: SceneNode
  footprint?: FloorPlanPolygon
  preview?: boolean
  renderMeshOverlay?: (
    geometry: BufferGeometry,
    origin: Vector3,
    faceAt: (geometry: BufferGeometry, index: number | null | undefined) => string | undefined,
  ) => ReactNode
}>

interface SceneSelection {
  hoveredNodeId: string | null
  selectedNodeId: string | null
  hiddenHoverColor?: string
  hiddenSelectionColor?: string
  hoverColor?: string
  selectionColor?: string
  onHover?: (nodeId: string | null) => void
  onSelect?: (nodeId: string, additive: boolean) => void
  overlay?: ReactNode
  mesh?: MeshSelection
  meshPreview?: MeshPreviewSource
}

/* 按 renderers 绘制 nodes，footprints 提供楼层派生轮廓，selection 接收命中，hiddenNodeId 暂时隐藏正式显示 */
export function SceneRenderer({
  nodes,
  footprints,
  renderers,
  selection,
  hiddenNodeId,
}: {
  nodes: readonly SceneNode[]
  footprints?: ReadonlyMap<string, FloorPlanPolygon>
  renderers: ReadonlyMap<string, SceneNodeRenderer>
  selection?: SceneSelection
  hiddenNodeId?: string | null
}) {
  const selectedRoot = useRef<Group>(null)

  const hoveredRoot = useRef<Group>(null)
  const selected =
    selection?.selectedNodeId &&
    selection.selectedNodeId !== hiddenNodeId &&
    selection.selectionColor
      ? {
          root: selectedRoot,
          visibleColor: selection.selectionColor,
          hiddenColor: selection.hiddenSelectionColor || selection.selectionColor,
        }
      : undefined
  const hovered =
    selection?.hoveredNodeId &&
    selection.hoveredNodeId !== selection.selectedNodeId &&
    selection.hoveredNodeId !== hiddenNodeId &&
    selection.hoverColor
      ? {
          root: hoveredRoot,
          visibleColor: selection.hoverColor,
          hiddenColor: selection.hiddenHoverColor || selection.hoverColor,
        }
      : undefined

  return (
    <>
      {/* 高亮时在正式场景深度上合成轮廓，选中优先 */}
      {(hovered || selected) && <SceneOutlines hovered={hovered} selected={selected} />}
      {nodes.map(
        /* 根据 node 的类型分派，并在视口更新时沿用稳定的节点 ID */
        (node) => {
          const Renderer = renderers.get(node.type)
          if (!Renderer) return null

          const visible = node.id !== hiddenNodeId
          const selected = visible && node.id === selection?.selectedNodeId
          const mesh = selected ? selection?.mesh : undefined
          const preview = selected
            ? selection?.meshPreview
            : selection?.meshPreview?.related?.get(node.id)
          const overlay = selected ? selection?.overlay : undefined
          /** 将子 Mesh 的短点击 event 和 Ctrl 状态交给最近命中的节点 */
          function select(event: ThreeEvent<MouseEvent>) {
            event.stopPropagation()
            selection?.onSelect?.(node.id, event.nativeEvent.ctrlKey && event.nativeEvent.button === 0)
          }

          /* 将子 Mesh 的主指针 event 归到当前节点，相机手势期间清除悬停 */
          function hover(event: ThreeEvent<PointerEvent>) {
            if (!event.isPrimary || event.pointerType === 'touch') return
            event.stopPropagation()
            selection?.onHover?.(event.buttons ? null : node.id)
          }

          /* 当可交互网格离开拾取范围时清除悬停 */
          function leave() {
            selection?.onHover?.(null)
          }

          /** display 提供本帧节点，markers 为组件选择，plan 与候选本体使用同一轮廓 */
          const draw = (display: SceneNode, markers?: MeshSelection, plan?: FloorPlanPolygon) => (
            /** 当前节点在宿主注册的三维显示组件 */
            <Renderer
              node={display}
              footprint={display === node ? footprints?.get(node.id) : plan}
              renderMeshOverlay={
                markers
                  ? /** geometry 为本体网格，origin 是显示补偿，faceAt 将三角形映射为业务面 */
                    (geometry, origin, faceAt) => (
                      /** 只在当前构件局部坐标系下装配组件层 */
                      <MeshComponents
                        geometry={geometry}
                        origin={origin}
                        faceAt={faceAt}
                        selection={markers}
                      />
                    )
                  : undefined
              }
            />
          )
          return (
            /* 节点渲染根将子网格的命中统一映射到稳定的文档 ID */
            <group
              key={node.id}
              ref={
                selected
                  ? selectedRoot
                  : node.id === selection?.hoveredNodeId
                    ? hoveredRoot
                    : undefined
              }
              visible={visible}
              onClick={visible && selection?.onSelect ? select : undefined}
              onPointerMove={visible && selection?.onHover ? hover : undefined}
              onPointerOut={visible && selection?.onHover ? leave : undefined}
            >
              {preview ? (
                /** 在原节点的拾取组内替换主构件和联动构件的几何 */
                <MeshPreview source={preview}>
                  {/** 节点、组件和轮廓同步变化 */ ({ node, mesh, footprint }) =>
                    draw(node, mesh, footprint)}
                </MeshPreview>
              ) : (
                draw(node, mesh)
              )}
              {overlay && (
                /* 将宿主提供的操作内容锚定到选中对象上方 */
                <ObjectOverlay
                  objectRef={selectedRoot}
                  nodeId={node.id}
                  interactive
                  clearance={gizmoReach}
                >
                  {overlay}
                </ObjectOverlay>
              )}
            </group>
          )
        },
      )}
    </>
  )
}
