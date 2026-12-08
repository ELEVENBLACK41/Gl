/** 
 * 2D 平面渲染器，按宿主注册的几何生成能力绘制构件轮廓
 * 最后修改时间：2026-11-25；Edit By 性感蟑螂-Sliye*/ 

import type { FloorPlanGeometryBuilder, FloorPlanRing, SceneSnapshot } from '@gl/core'
import { memo } from 'react'

type SceneNode = SceneSnapshot['nodes'][string]

/* 宿主注册纯几何生成能力，getFill 可从 node 提供显示颜色 */
export interface PlanNodeRenderer {
  readonly buildGeometry: FloorPlanGeometryBuilder
  readonly getFill?: (node: SceneNode) => string | undefined
}

/* 将 ring 的楼层局部 XZ 点序转成闭合的 SVG 子路径 */
function toClosedPath(ring: FloorPlanRing) {
  const [first, ...rest] = ring
  if (!first) return ''
  const lines = rest.map(
    /* 将单个 [x, z] 追加为 SVG 路径线段 */
    ([x, z]) => `L${x} ${z}`,
  )
  return `M${first[0]} ${first[1]} ${lines.join(' ')} Z`
}

export const PlanNodeGeometry = memo(
  /* 通过 renderer 获取 node 的轮廓与颜色，外层控制描边和拾取 */
  function PlanNodeGeometry({ node, renderer }: { node: SceneNode; renderer: PlanNodeRenderer }) {
    const geometry = renderer.buildGeometry(node)
    const fill = renderer.getFill?.(node) ?? 'var(--muted-foreground)'

    return geometry.map(
      /* 按几何顺序绘制多边形，各孔洞与所属外环共享一条路径 */
      ({ outer, holes }, index) => (
        <path
          key={index}
          d={[toClosedPath(outer), ...(holes?.map(toClosedPath) ?? [])].join(' ')}
          fill={fill}
          fillRule="evenodd"
          fillOpacity={0.25}
          vectorEffect="non-scaling-stroke"
        />
      ),
    )
  },
)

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
        const renderer = renderers.get(node.type)
        if (!renderer) return null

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
            {/* 由公共绘制组件显示构件注册的楼层轮廓 */}
            <PlanNodeGeometry node={node} renderer={renderer} />
          </g>
        )
      },
    )
  },
)
