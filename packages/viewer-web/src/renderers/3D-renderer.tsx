/** 按宿主注册的构件渲染器与楼层轮廓绘制三维节点并分派拾取 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon, SceneSnapshot } from '@gl/core'
import type { ThreeEvent } from '@react-three/fiber'
import { type ComponentType, type ReactNode, useRef } from 'react'
import type { Group } from 'three'
import { ObjectOverlay } from '../canvas/viewport-overlay'

import { SceneOutlines } from './scene-outlines'

type SceneNode = SceneSnapshot['nodes'][string]

/* node 提供构件数据，preview 表示半透明且不参与拾取的预览模型 */
export type SceneNodeRenderer = ComponentType<{
  node: SceneNode
  footprint?: FloorPlanPolygon
  preview?: boolean
}>

interface SceneSelection {
  hoveredNodeId: string | null
  selectedNodeId: string | null
  hiddenHoverColor?: string
  hiddenSelectionColor?: string
  hoverColor?: string
  selectionColor?: string
  onHover?: (nodeId: string | null) => void
  onSelect?: (nodeId: string) => void
  overlay?: ReactNode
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
          const overlay = selected ? selection?.overlay : undefined
          /* 将子 Mesh 的短点击 event 归到当前节点，最近的有效命中消费事件 */
          function select(event: ThreeEvent<MouseEvent>) {
            event.stopPropagation()
            selection?.onSelect?.(node.id)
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
              {/* 当前节点在宿主注册的三维显示组件 */}
              <Renderer node={node} footprint={footprints?.get(node.id)} />
              {overlay && (
                /* 将宿主提供的操作内容锚定到选中对象上方 */
                <ObjectOverlay objectRef={selectedRoot} interactive>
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
