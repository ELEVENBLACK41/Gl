/* 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import { type ComponentType, memo } from 'react'

type SceneNode = SceneSnapshot['nodes'][string]

/* 用 node 的楼层局部坐标绘制 SVG，继承外层的描边与命中规则 */
export type PlanNodeRenderer = ComponentType<{ node: SceneNode }>

export const PlanSceneRenderer = memo(
  /*
   * 用 renderers 显示 nodes 的平面轮廓，hoveredNodeId 和 selectedNodeId 对应共用选择状态
   * hiddenNodeId 在移动候选接管显示时隐藏原构件
   */
  function PlanSceneRenderer({
    nodes,
    renderers,
    hoveredNodeId,
    selectedNodeId,
    hiddenNodeId,
  }: {
    nodes: readonly SceneNode[]
    renderers: ReadonlyMap<string, PlanNodeRenderer>
    hoveredNodeId: string | null
    selectedNodeId: string | null
    hiddenNodeId?: string | null
  }) {
    return nodes.map(
      /* 为 node 查找平面显示能力，命中由外层按文档 ID 分派 */
      (node) => {
        const Renderer = renderers.get(node.type)
        if (!Renderer) return null

        const selected = node.id === selectedNodeId
        const hovered = node.id === hoveredNodeId
        const stroke = selected
          ? 'var(--editor-node-selection)'
          : hovered
            ? 'var(--editor-node-hover)'
            : 'var(--muted-foreground)'

        return (
          <g
            key={node.id}
            data-plan-node-id={node.id}
            display={node.id === hiddenNodeId ? 'none' : undefined}
            className="cursor-pointer"
            stroke={stroke}
            strokeWidth={selected ? 3 : hovered ? 2 : 1.5}
          >
            {/* 由构件提供自己的楼层平面图形 */}
            <Renderer node={node} />
          </g>
        )
      },
    )
  },
)
