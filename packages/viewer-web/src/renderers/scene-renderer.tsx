/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import { Edges } from '@react-three/drei/core/Edges'
import type { ThreeEvent } from '@react-three/fiber'
import type { ComponentType, ReactNode } from 'react'

type SceneNode = SceneSnapshot['nodes'][string]

/* 宿主按类型提供显示组件，node 来自正式快照，outline 由构件挂在用于描边的网格下 */
export type SceneNodeRenderer = ComponentType<{ node: SceneNode; outline?: ReactNode }>

interface SceneSelection {
  hoveredNodeId: string | null
  selectedNodeId: string | null
  hoverColor?: string
  selectionColor?: string
  onHover?: (nodeId: string | null) => void
  onSelect?: (nodeId: string) => void
}

/* 按 renderers 绘制已校验的 nodes，selection 提供当前显示状态并接收构件命中 */
export function SceneRenderer({
  nodes,
  renderers,
  selection,
}: {
  nodes: readonly SceneNode[]
  renderers: ReadonlyMap<string, SceneNodeRenderer>
  selection?: SceneSelection
}) {
  return nodes.map(
    /* 根据 node 的类型分派，并在视口更新时沿用稳定的节点 ID */
    (node) => {
      const Renderer = renderers.get(node.type)
      if (!Renderer) return null

      const selected = node.id === selection?.selectedNodeId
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
          onClick={selection?.onSelect ? select : undefined}
          onPointerMove={selection?.onHover ? hover : undefined}
          onPointerOut={selection?.onHover ? leave : undefined}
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
        </group>
      )
    },
  )
}
