/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */
/** 组装场地和楼层图层，分发绘制、选中与场地拖动手势 */

'use client'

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

/**
 * anchor 是构件提供的屏幕锚点，缺省时从 content 内按 nodeId 查找轮廓上沿
 * viewport 提供坐标原点，menu 只避开与自身相交的手柄，越界由视口裁剪
 */
function getPlanActionPosition(
  content: SVGGElement,
  nodeId: string,
  viewport: Element,
  menu: HTMLElement,
  anchor?: PlanPoint,
): PlanPoint | undefined {
  const id = CSS.escape(nodeId)
  const frame = viewport.getBoundingClientRect()
  if (!anchor) {
    const node = content.querySelector(`[data-plan-action-group="${id}"]`) ??
      content.querySelector(`[data-plan-node-id="${id}"]`)
    if (!node) return
    const bounds = node.getBoundingClientRect()
    return [bounds.left + bounds.width / 2 - frame.left, bounds.top - frame.top - 12]
  }

  const [x, y] = anchor
  let bottom = frame.top + y - 32
  const center = frame.left + x
  const { width, height } = menu.getBoundingClientRect()
  const handles = Array.from(
    content.querySelectorAll(`[data-plan-action-bounds="${id}"]`),
    /** handle 只标记独立的交互命中区，不计入尺寸和墙身 */ (handle) =>
      handle.getBoundingClientRect(),
  ).sort(/** 从下往上依次让出空间 */ (a, b) => b.bottom - a.bottom)
  for (const rect of handles) {
    if (rect.left >= center + width / 2 || rect.right <= center - width / 2) continue
    if (rect.top < bottom && rect.bottom > bottom - height) bottom = rect.top - 2
  }
  return [x, bottom - frame.top]
}

/*
 * 用 boundary 显示米制平面，drag 提供双视口共用的选择、草稿和提交手势
 * scopeId 标识工作范围，reference 将 navigation 的局部取景转换到场地坐标
 * layoutRevision、planPointer 的变化会取消旧短按，renderFloor 和 nodeSelection 提供构件显示及命中
 * selectionActions 提供可选楼层锚点，缺省时跟踪构件的平面轮廓
 * resizing 在任一视口拖动侧面时冻结平面取景
 */
export function Editor2D({
  scopeId,
  layoutRevision,
  boundary,
  reference,
  navigation,
  renderFloor,
  nodeSelection,
  selectionActions,
  resizing,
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
    distanceFrom: (pointer: PointerPosition) => PlanScreenDistance | undefined
    pixelsPerMeter: number
    heading: number
    center: PlanPoint
    width: number
    height: number
  }) => ReactNode
  nodeSelection?: {
    onHover: (nodeId: string | null) => void
    onSelect: (nodeId: string | null, additive: boolean) => void
  }
  selectionActions?: { nodeId: string; anchor?: PlanPoint; content: ReactNode }
  resizing?: boolean
  planPointer?: PlanPointer
  handles?: FloorHandles
  drag: SiteBoundaryDrag
}) {
  const { draft, edges, selectEdge, setEdgeHover, resetBoundaryInteraction } = drag
  const viewState = drag.getViewState('2d')
  const actionsRef = useRef<HTMLDivElement>(null)
  const hoverPosition = useRef<PointerPosition | null>(null)
  const isEditing = draft !== null || !!handles?.captured || !!resizing
  const canvas = useViewer2D({
    reference,
    navigation,
    scopeId,
    layoutRevision,
    inputId: planPointer?.nodeId,
    blocked: isEditing,
    onResize: draft?.view === '2d' ? resetBoundaryInteraction : undefined,
  })
  const { svgRef, contentRef, pose, size, pixelsPerMeter, floorTransform, panning } = canvas

  useLayoutEffect(
    /* 在引起屏幕边界变化的更新后重算锚点，保留原来的操作元素和焦点 */
    () => {
      const menu = actionsRef.current
      const viewport = svgRef.current?.parentElement
      const content = contentRef.current
      if (!menu || !viewport || !content || !selectionActions) return
      const { anchor, nodeId } = selectionActions
      const point = getPlanActionPosition(
        content,
        nodeId,
        viewport,
        menu,
        anchor &&
          projectDrawingPoint(anchor, {
            ...size,
            pixelsPerMeter,
            heading: pose.heading,
            center: pose.center,
          }),
      )
      menu.style.visibility = point ? 'visible' : 'hidden'
      if (!point) return
      menu.style.left = `${point[0]}px`
      menu.style.top = `${point[1]}px`
    },
    [selectionActions, renderFloor, pose, size, pixelsPerMeter, layoutRevision],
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
      projectHover(position)
    },
  )
  useLayoutEffect(
    /* 工具或布局换位后丢弃旧屏幕坐标 */
    () => {
      hoverPosition.current = null
    },
    [layoutRevision, planPointer?.nodeId, scopeId],
  )
  useLayoutEffect(
    /* 等待本帧的 SVG 变换生效 */
    () => refreshHover(),
    [pose, size],
  )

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
    nodeSelection?.onHover(nodeId)
    setEdgeHover('2d', nodeId ? null : getSiteEdgeIndex(event.target))
  }

  /* 离开平面视口时清除本侧的候选与悬停 */
  function clearHover() {
    hoverPosition.current = null
    planPointer?.onMove(null)
    nodeSelection?.onHover(null)
    setEdgeHover('2d', null)
  }

  /** event 记录按下时的目标和 Ctrl 状态，短点击优先交给活动工具 */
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
        if (nodeSelection && (nodeId || edgeIndex === null)) nodeSelection.onSelect(nodeId, event.ctrlKey && event.button === 0)
        else selectEdge(edgeIndex)
      },
    )
  }

  return (
    <div className="relative size-full overflow-clip bg-background">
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
              {renderFloor({
                distanceFrom: /** pointer 使用实际落点拾取，不含手柄抓取偏移 */ (pointer) => {
                  const point = canvas.projectToFloor(pointer)
                  return point ? distanceFrom(point, pointer) : undefined
                },
                pixelsPerMeter,
                heading: pose.heading,
                center: pose.center,
                ...size,
              })}
            </g>
          )}
        </SiteBoundaryEditor2D>
      </Viewer2D>
      {/* 选中构件的整体移动与旋转手柄 */}
      {handles && <FloorTransformHandles handles={handles} reference={reference} canvas={canvas} />}
      {/* 构件操作跟随平面轮廓，由视口裁剪越界部分 */}
      {selectionActions && (
        <div ref={actionsRef} className="absolute z-20 w-max -translate-x-1/2 -translate-y-full">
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
