/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */
/** 组装场地和楼层图层，分发绘制、选中与场地拖动手势 */

'use client'

import { projectToSegmentInterior } from '@gl/core'
import {
  type PlanNavigation,
  type PlanPoint,
  type PlanReference,
  type PlanScreenDistance,
  useViewer2D,
  Viewer2D,
} from '@gl/viewer-web'
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from 'react'
import { projectDrawingPoint } from '../tools/drawing/drawing-measurements'
import {
  type FloorHandles,
  FloorTransformHandles,
} from '../tools/placement/floor-transform-handles'
import { getSiteEdgeIndex, SiteBoundaryEditor2D } from '../tools/site/2D-site-boundary-editor'
import type { SiteBoundaryDrag } from '../tools/site/use-site-boundary-drag'

type PointerPosition = Pick<PointerEvent, 'clientX' | 'clientY'>

interface PlanPointer {
  nodeId: string
  /* 绘制时跟随取景重算落点，导航手势不取点 */
  drawing?: boolean
  onMove: (point: PlanPoint | null, screenDistance?: PlanScreenDistance) => void
  onClick?: (point: PlanPoint, screenDistance?: PlanScreenDistance) => void
}

/* 从 target 的外层平面构件组读取对应文档节点 ID */
function getPlanNodeId(target: EventTarget | null) {
  return target instanceof SVGElement
    ? (target.closest('[data-plan-node-id]')?.getAttribute('data-plan-node-id') ?? null)
    : null
}

/* 用 node 的屏幕边界将 menu 居中放在 viewport 内的构件上方，空间不足时交给默认停靠位置 */
function getPlanActionPosition(node: DOMRect, menu: DOMRect, viewport: DOMRect) {
  const inset = 8
  const top = node.top - viewport.top - menu.height - 12
  if (
    !menu.width ||
    (!node.width && !node.height) ||
    node.right < viewport.left ||
    node.left > viewport.right ||
    node.top >= viewport.bottom ||
    top < inset ||
    menu.width + inset * 2 > viewport.width
  ) {
    return
  }

  const centered = node.left + (node.width - menu.width) / 2 - viewport.left
  const left = Math.max(inset, Math.min(centered, viewport.width - menu.width - inset))
  return { left, top }
}

/*
 * 用 boundary 显示米制平面，drag 提供双视口共用的选择、草稿和提交手势
 * scopeId 标识工作范围，reference 将 navigation 的局部取景转换到场地坐标
 * layoutRevision、planPointer 的变化会取消旧短按，renderFloor 和 nodeSelection 提供构件显示及命中
 * selectionActions 让操作内容跟踪对应构件的平面轮廓
 */
export function Editor2D({
  scopeId,
  layoutRevision,
  boundary,
  reference,
  navigation,
  renderFloor,
  nodeSelection,
  meshEdges,
  selectionActions,
  planPointer,
  handles,
  drag,
}: {
  scopeId?: string | null
  layoutRevision?: number
  boundary: readonly PlanPoint[] | undefined
  reference: PlanReference
  navigation: PlanNavigation
  renderFloor?: (view: {
    pixelsPerMeter: number
    heading: number
    center: PlanPoint
    width: number
    height: number
  }) => ReactNode
  nodeSelection?: {
    onHover: (nodeId: string | null) => void
    onSelect: (nodeId: string | null) => void
  }
  meshEdges?: {
    edges: readonly { id: string; start: PlanPoint; end: PlanPoint }[]
    position: readonly [number, number, number]
    rotation: number
    selected: string | null
    hovered: string | null
    hover: (id: string | null) => void
    select: (id: string | null) => void
  }
  selectionActions?: { nodeId: string; content: ReactNode }
  planPointer?: PlanPointer
  handles?: FloorHandles
  drag: SiteBoundaryDrag
}) {
  const { draft, edges, selectEdge, setEdgeHover, resetBoundaryInteraction } = drag
  const viewState = drag.getViewState('2d')
  const actionsRef = useRef<HTMLDivElement>(null)
  const hoverPosition = useRef<PointerPosition | null>(null)
  const isEditing = draft !== null || !!handles?.captured
  const canvas = useViewer2D({
    reference,
    navigation,
    scopeId,
    layoutRevision,
    inputId: meshEdges ? 'mesh-edge' : planPointer?.nodeId,
    blocked: isEditing,
    onResize: draft?.view === '2d' ? resetBoundaryInteraction : undefined,
  })
  const { svgRef, contentRef, pose, size, pixelsPerMeter, floorTransform, panning } = canvas

  useLayoutEffect(
    /* 在引起屏幕边界变化的更新后重算锚点，保留原来的操作元素和焦点 */
    () => {
      const menu = actionsRef.current
      const viewport = svgRef.current?.parentElement
      if (!menu || !viewport || !selectionActions) return
      const node = contentRef.current?.querySelector(
        `[data-plan-node-id="${CSS.escape(selectionActions.nodeId)}"]`,
      )
      const anchor =
        node &&
        getPlanActionPosition(
          node.getBoundingClientRect(),
          menu.getBoundingClientRect(),
          viewport.getBoundingClientRect(),
        )
      menu.style.left = anchor ? `${anchor.left}px` : ''
      menu.style.top = anchor ? `${anchor.top}px` : ''
      menu.style.bottom = anchor ? 'auto' : ''
    },
    [selectionActions, renderFloor, pose, size, layoutRevision],
  )

  /* point 为原始工作面交点，二维取景采用等比缩放，旋转不改变像素距离 */
  function distanceFrom(point: PlanPoint, pointer: PointerPosition): PlanScreenDistance {
    const view = { pixelsPerMeter, heading: pose.heading, center: pose.center, ...size }
    /* candidate 是楼层内的参考端点，画布外不参与吸附 */
    function measure(candidate: PlanPoint) {
      const [x, y] = projectDrawingPoint(candidate, view)
      if (x < 0 || x >= size.width || y < 0 || y >= size.height)
        return { pixels: Infinity, depth: 0 }
      return {
        pixels: Math.hypot(candidate[0] - point[0], candidate[1] - point[1]) * pixelsPerMeter,
        depth: 0,
      }
    }
    /* accepts 过滤当前楼层可吸附节点，直接使用真实 SVG 墙带及其接角轮廓 */
    measure.pickSurface = (accepts: (id: string) => boolean) => {
      for (const element of document.elementsFromPoint(pointer.clientX, pointer.clientY)) {
        const nodeId = getPlanNodeId(element)
        if (!nodeId || !accepts(nodeId) || !(element instanceof SVGGeometryElement)) continue
        const transform = element.getScreenCTM()
        if (!transform) continue
        const local = new DOMPoint(pointer.clientX, pointer.clientY).matrixTransform(
          transform.inverse(),
        )
        if (element.isPointInFill(local)) return { nodeId, point }
      }
      return null
    }
    return measure
  }

  /* 将 position 的屏幕坐标通过当前 SVG 矩阵转换到楼层 */
  function projectHover(position: PointerPosition) {
    const point = canvas.projectToFloor(position)
    planPointer?.onMove(
      point,
      point && planPointer.drawing ? distanceFrom(point, position) : undefined,
    )
  }

  const refreshHover = useEffectEvent(
    /* 缩放、旋转或改变窗口尺寸后重新计算静止指针下的交点 */
    () => {
      const position = hoverPosition.current
      if (!position) return
      const hit = document.elementFromPoint(position.clientX, position.clientY)
      if (!hit || !svgRef.current?.contains(hit)) return clearHover()
      if (meshEdges) meshEdges.hover(getMeshEdge(canvas.projectToFloor(position)))
      else projectHover(position)
    },
  )
  useLayoutEffect(
    /* 工具或布局换位后丢弃旧屏幕坐标 */
    () => {
      hoverPosition.current = null
    },
    [layoutRevision, planPointer?.nodeId, meshEdges?.edges, scopeId],
  )
  useLayoutEffect(
    /* 等待本帧的 SVG 变换生效 */
    () => refreshHover(),
    [pose, size],
  )

  /* point 是楼层落点，转换回局部空间，命中范围重叠时优先选择最近边 */
  function getMeshEdge(point: PlanPoint | null) {
    if (!meshEdges || !point) return null
    const [x, , z] = meshEdges.position
    const dx = point[0] - x,
      dz = point[1] - z
    const cos = Math.cos(meshEdges.rotation),
      sin = Math.sin(meshEdges.rotation)
    const local: PlanPoint = [dx * cos - dz * sin, dx * sin + dz * cos]
    let best = 6
    let hit: string | null = null
    for (const { id, start, end } of meshEdges.edges) {
      const projected = projectToSegmentInterior(local, start, end)
      if (!projected) continue
      const distance = Math.hypot(projected[0] - local[0], projected[1] - local[1]) * pixelsPerMeter
      if (distance < best) {
        best = distance
        hit = id
      }
    }
    return hit
  }

  /* 用 event 更新活动工具的楼层落点，空闲时同步构件和边界命中 */
  function updateHover(event: ReactPointerEvent<SVGSVGElement>) {
    if (
      !event.isPrimary ||
      isEditing ||
      panning.current ||
      event.buttons ||
      event.pointerType === 'touch'
    ) {
      return
    }
    if (planPointer) {
      if (planPointer.drawing) {
        hoverPosition.current = { clientX: event.clientX, clientY: event.clientY }
      }
      projectHover(event)
      return
    }

    const nodeId = getPlanNodeId(event.target)
    if (meshEdges) {
      hoverPosition.current = { clientX: event.clientX, clientY: event.clientY }
      meshEdges.hover(getMeshEdge(canvas.projectToFloor(event)))
    }
    nodeSelection?.onHover(nodeId)
    setEdgeHover('2d', nodeId ? null : getSiteEdgeIndex(event.target))
  }

  /* 离开平面视口时清除本侧的候选与悬停 */
  function clearHover() {
    hoverPosition.current = null
    planPointer?.onMove(null)
    meshEdges?.hover(null)
    nodeSelection?.onHover(null)
    setEdgeHover('2d', null)
  }

  /* 记录 event 按下时的目标，短点击优先交给活动工具 */
  function startPan(event: ReactPointerEvent<SVGSVGElement>) {
    const nodeId = getPlanNodeId(event.target)
    const edgeIndex = getSiteEdgeIndex(event.target)
    canvas.startPan(
      event,
      clearHover,
      /* pointer 是释放位置，point 仅在短按时提供，平移结束后刷新绘制光标 */
      (pointer, point) => {
        if (planPointer?.drawing) {
          hoverPosition.current = { clientX: pointer.clientX, clientY: pointer.clientY }
          if (!point) projectHover(pointer)
        }
        if (!point) return
        if (planPointer) {
          planPointer.onClick?.(
            point,
            planPointer.drawing ? distanceFrom(point, pointer) : undefined,
          )
          return
        }
        const meshEdge = getMeshEdge(point)
        if (meshEdges && meshEdge) return meshEdges.select(meshEdge)
        if (nodeSelection && (nodeId || edgeIndex === null)) nodeSelection.onSelect(nodeId)
        else selectEdge(edgeIndex)
      },
    )
  }

  return (
    <div className="relative size-full overflow-hidden bg-background">
      {/* 通用画布处理取景和投影，场地与楼层图层按编辑顺序叠放 */}
      <Viewer2D
        canvas={canvas}
        label="场地平面图"
        crosshair={!!planPointer}
        onPointerDown={startPan}
        onPointerMove={updateHover}
        onPointerLeave={clearHover}
      >
        {/* 场地边界在楼层下方，拖动手柄保持在构件上方 */}
        <SiteBoundaryEditor2D boundary={boundary} drag={drag} viewState={viewState} canvas={canvas}>
          {/* 将活动楼层的局部构件坐标放到场地平面，保持与三维参考一致 */}
          {renderFloor && (
            <g transform={floorTransform}>
              {renderFloor({ pixelsPerMeter, heading: pose.heading, center: pose.center, ...size })}
              {meshEdges && (
                /* 组件局部坐标与正式构件使用相同的楼层变换 */
                <g
                  transform={`translate(${meshEdges.position[0]} ${meshEdges.position[2]}) rotate(${(-meshEdges.rotation * 180) / Math.PI})`}
                >
                  {meshEdges.edges.map(
                    /* id 对应俯视可见的拓扑边，保留可查询的组件身份与像素线宽 */
                    ({ id, start, end }) => {
                      const selected = meshEdges.selected === id
                      const hovered = meshEdges.hovered === id
                      const d = `M${start[0]} ${start[1]}L${end[0]} ${end[1]}`
                      return (
                        <path
                          key={id}
                          data-mesh-edge={id}
                          d={d}
                          stroke={
                            selected
                              ? 'var(--editor-node-selection)'
                              : hovered
                                ? 'var(--editor-node-hover)'
                                : 'var(--editor-alignment-line)'
                          }
                          strokeWidth={selected || hovered ? 4 : 2}
                          vectorEffect="non-scaling-stroke"
                          pointerEvents="none"
                        />
                      )
                    },
                  )}
                </g>
              )}
            </g>
          )}
        </SiteBoundaryEditor2D>
      </Viewer2D>
      {/* 选中构件的整体移动与旋转手柄 */}
      {handles && <FloorTransformHandles handles={handles} reference={reference} canvas={canvas} />}
      {/* 构件操作是平面轮廓上方的 HTML 浮层，默认样式提供出屏时的停靠位置 */}
      {selectionActions && (
        <div ref={actionsRef} className="absolute bottom-8 left-2 z-20 w-max">
          {selectionActions.content}
        </div>
      )}
      {edges.map(
        /* 在 center 显示对应边的长度 */
        ({ center, length, index }) =>
          (draft || viewState.highlightedEdges.includes(index)) && (
            <span
              key={`edge-${index}`}
              className="pointer-events-none absolute -mt-5 -translate-x-1/2 -translate-y-1/2 rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none"
              style={canvas.overlayPosition(center)}
            >
              {length.toFixed(2)} m
            </span>
          ),
      )}
    </div>
  )
}
