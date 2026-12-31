/**
 * 2D 平面渲染器，按宿主注册的几何生成能力绘制构件轮廓
 * 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type {
  FloorPlanGeometryBuilder,
  FloorPlanPolygon,
  FloorPlanRing,
  SceneSnapshot,
} from '@gl/core'
import { memo, type ReactNode } from 'react'
import { MeshPreview, type MeshPreviewSource } from './mesh-preview'

type SceneNode = SceneSnapshot['nodes'][string]

/** 普通构件可回退到单节点几何，底图只消费宿主提供的轮廓，不参与拾取 */
export type PlanNodeRenderer = {
  readonly getFill?: (node: SceneNode) => string | undefined
} & (
  | { readonly underlay?: false; readonly buildGeometry: FloorPlanGeometryBuilder }
  | { readonly underlay: true; readonly buildGeometry?: never }
)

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

/** ring 保留真实端盖，band 的方向决定两侧 SVG 圆弧的扫向，半圆在中点分开以免半径舍入翻向 */
function arcBandPath(ring: FloorPlanRing, band: NonNullable<FloorPlanPolygon['arcBand']>) {
  /* SVG 单精度角度在极浅弧上可能合并，半径也可能溢出，此时用同一墙带的采样边界 */
  if (Math.abs(band.sweep) < 1e-6 || !Number.isFinite(Math.fround(band.radius + band.halfWidth)))
    return toClosedPath(ring)
  const end = ring.length / 2 - 1
  const direction = Math.sign(band.sweep)
  /** start 为当前侧首点，sign 为沿轮廓的扫向 */
  function side(start: number, sign: number) {
    const r = band.radius + sign * band.halfWidth
    const arc = `A${r} ${r} 0 0 ${sign > 0 ? 1 : 0}`
    return `${ring[start]}${arc} ${ring[start + end / 2]}${arc} ${ring[start + end]}`
  }
  return `M${side(0, direction)}L${side(end + 1, -direction)}Z`
}

export const PlanNodeGeometry = memo(
  /* 优先使用楼层派生的 footprint，其余 node 通过 renderer 获取轮廓与颜色 */
  function PlanNodeGeometry({
    node,
    renderer,
    footprint,
  }: {
    node: SceneNode
    renderer: PlanNodeRenderer
    footprint?: FloorPlanPolygon
  }) {
    const geometry = footprint ? [footprint] : (renderer.buildGeometry?.(node) ?? [])
    const fill = renderer.getFill?.(node) ?? 'var(--muted-foreground)'

    return geometry.map(
      /* 按几何顺序绘制多边形，各孔洞与所属外环共享一条路径 */
      ({ outer, holes, arcBand }, index) => (
        <path
          key={index}
          d={
            arcBand
              ? arcBandPath(outer, arcBand)
              : [toClosedPath(outer), ...(holes?.map(toClosedPath) ?? [])].join(' ')
          }
          fill={fill}
          fillRule="evenodd"
          fillOpacity={0.25}
          pointerEvents={arcBand ? 'fill' : undefined}
          vectorEffect="non-scaling-stroke"
        />
      ),
    )
  },
)

export const PlanSceneRenderer = memo(
  /*
   * 用 renderers 显示 nodes 的平面轮廓，footprints 提供楼层派生轮廓，hoveredNodeId 和 selectedNodeId 对应共用选择状态
   * hiddenNodeId 在移动候选接管显示时隐藏原构件，selectedStroke 提供预览反馈色，customOutline 由构件自行绘制选中轮廓
   */
  function PlanSceneRenderer({
    nodes,
    children,
    footprints,
    renderers,
    hoveredNodeId,
    selectedNodeId,
    selectedStroke,
    customOutline,
    meshPreview,
    hiddenNodeId,
  }: {
    nodes: readonly SceneNode[]
    /** 底图标注位于可拾取构件下方 */
    children?: ReactNode
    footprints?: ReadonlyMap<string, FloorPlanPolygon>
    renderers: ReadonlyMap<string, PlanNodeRenderer>
    hoveredNodeId: string | null
    selectedNodeId: string | null
    selectedStroke?: string
    customOutline?: boolean
    meshPreview?: MeshPreviewSource
    hiddenNodeId?: string | null
  }) {
    const underlays: ReactNode[] = []
    const foreground = nodes.map(
      /* 为 node 查找平面显示能力，命中由外层按文档 ID 分派 */
      (node) => {
        const renderer = renderers.get(node.type)
        if (!renderer) return null
        if (renderer.underlay) {
          const footprint = footprints?.get(node.id)
          if (footprint && node.id !== hiddenNodeId)
            underlays.push(
              <g key={node.id} data-plan-underlay-id={node.id} pointerEvents="none" stroke="none">
                {/* 仅绘制本次宿主解析出的底图，保持在所有可编辑构件下方 */}
                <PlanNodeGeometry node={node} renderer={renderer} footprint={footprint} />
              </g>,
            )
          return null
        }

        const selected = node.id === selectedNodeId
        const hovered = node.id === hoveredNodeId
        const stroke = selected
          ? (selectedStroke ?? 'var(--editor-node-selection)')
          : hovered
            ? 'var(--editor-node-hover)'
            : 'var(--muted-foreground)'

        /** display 为当前帧节点，feedback 覆盖选中色，plan 只属于当前候选 */
        const draw = (display: SceneNode, feedback?: string, plan?: FloorPlanPolygon) => {
          return (
            <g
              key={node.id}
              data-plan-node-id={node.id}
              display={node.id === hiddenNodeId ? 'none' : undefined}
              className="cursor-pointer"
              stroke={feedback ?? stroke}
              strokeOpacity={selected && customOutline ? 0 : undefined}
              strokeWidth={selected ? 3 : hovered ? 2 : 1.5}
            >
              {/* 由公共绘制组件显示构件注册的楼层轮廓 */}
              <PlanNodeGeometry
                node={display}
                renderer={renderer}
                footprint={display === node ? footprints?.get(node.id) : plan}
              />
            </g>
          )
        }
        const preview = selected ? meshPreview : meshPreview?.related?.get(node.id)
        if (!preview) return draw(node)
        return (
          /** 主构件和联动构件分别订阅自己的轮廓 */
          <MeshPreview key={node.id} source={preview}>
            {/** 节点、颜色和轮廓来自同一候选 */ ({ node, stroke, footprint }) =>
              draw(node, stroke, footprint)}
          </MeshPreview>
        )
      },
    )
    return (
      <>
        {underlays}
        {children}
        {foreground}
      </>
    )
  },
)
