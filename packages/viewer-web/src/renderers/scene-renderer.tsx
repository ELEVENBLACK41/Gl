/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import { Edges } from '@react-three/drei/core/Edges'
import type { ThreeEvent } from '@react-three/fiber'
import { type ComponentType, type ReactNode, useRef } from 'react'
import type { Group } from 'three'
import { ObjectOverlay } from '../canvas/viewport-overlay'

type SceneNode = SceneSnapshot['nodes'][string]

/* node 提供构件数据，outline 用于描边，preview 表示半透明且不参与拾取的预览模型 */
export type SceneNodeRenderer = ComponentType<{
  node: SceneNode
  outline?: ReactNode
  preview?: boolean
}>

interface SceneSelection {
  hoveredNodeId: string | null
  selectedNodeId: string | null
  hoverColor?: string
  selectionColor?: string
  onHover?: (nodeId: string | null) => void
  onSelect?: (nodeId: string) => void
  overlay?: ReactNode
}

/* 按 renderers 绘制 nodes，selection 接收命中并提供选中浮层，hiddenNodeId 暂时隐藏正式显示 */
export function SceneRenderer({
  nodes,
  renderers,
  selection,
  hiddenNodeId,
}: {
  nodes: readonly SceneNode[]
  renderers: ReadonlyMap<string, SceneNodeRenderer>
  selection?: SceneSelection
  hiddenNodeId?: string | null
}) {
  const selectedRoot = useRef<Group>(null)

  return nodes.map(
    /* 根据 node 的类型分派，并在视口更新时沿用稳定的节点 ID */
    (node) => {
      const Renderer = renderers.get(node.type)
      if (!Renderer) return null

      const visible = node.id !== hiddenNodeId
      const selected = visible && node.id === selection?.selectedNodeId
      const overlay = selected ? selection?.overlay : undefined
      const outlineColor = selected
        ? selection?.selectionColor
        : node.id === selection?.hoveredNodeId
          ? selection?.hoverColor
          : undefined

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
          ref={overlay ? selectedRoot : undefined}
          visible={visible}
          onClick={visible && selection?.onSelect ? select : undefined}
          onPointerMove={visible && selection?.onHover ? hover : undefined}
          onPointerOut={visible && selection?.onHover ? leave : undefined}
        >
          {/* 当前节点在宿主注册的三维显示组件 */}
          <Renderer
            node={node}
            outline={
              outlineColor ? (
                /* 独立于原材质和拾取的构件描边，选中时加粗 */
                <Edges color={outlineColor} lineWidth={selected ? 3 : 2} depthWrite={false} />
              ) : undefined
            }
          />
          {overlay && (
            /* 将宿主提供的操作内容锚定到选中对象上方 */
            <ObjectOverlay objectRef={selectedRoot} interactive>
              {overlay}
            </ObjectOverlay>
          )}
        </group>
      )
    },
  )
}
