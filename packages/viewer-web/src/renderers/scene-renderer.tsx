/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */

import type { SceneSnapshot } from '@gl/core'
import type { ComponentType } from 'react'

type SceneNode = SceneSnapshot['nodes'][string]

/* 宿主按类型提供的显示组件，参数来自正式文档快照 */
export type SceneNodeRenderer = ComponentType<{ node: SceneNode }>

/* 按 renderers 中的类型映射绘制已校验的 nodes，空间范围由宿主决定 */
export function SceneRenderer({
  nodes,
  renderers,
}: {
  nodes: readonly SceneNode[]
  renderers: ReadonlyMap<string, SceneNodeRenderer>
}) {
  return nodes.map(
    /* 根据 node 的类型分派，并在视口更新时沿用稳定的节点 ID */
    (node) => {
      const Renderer = renderers.get(node.type)
      if (!Renderer) return null

      return (
        /* 当前节点在宿主注册的三维显示组件 */
        <Renderer key={node.id} node={node} />
      )
    },
  )
}
