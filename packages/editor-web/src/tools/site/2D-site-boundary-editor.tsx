/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */
/** 绘制二维场地边界和编辑手柄，拖动沿用双视口共享的场地会话 */

import type { PlanPoint, useViewer2D } from '@gl/viewer-web'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import {
  type BoundaryHandle,
  SITE_MIDPOINT_DRAG_PIXELS,
  type SiteBoundaryDrag,
} from './use-site-boundary-drag'

/* 将场地 points 转为 SVG 多边形的坐标列表 */
function polygonPoints(points: readonly PlanPoint[]) {
  return points
    .map(
      /* 将单个场地点转为 SVG 的坐标对 */
      ([x, z]) => `${x},${z}`,
    )
    .join(' ')
}

/* 从 SVG 命中目标 target 读取所属边，画布空白返回 null */
export function getSiteEdgeIndex(target: EventTarget | null) {
  const edge = target instanceof SVGElement ? target.getAttribute('data-site-edge') : null
  return edge === null ? null : Number(edge)
}

/*
 * boundary 是正式轮廓，drag 提供共享草稿与拖动操作，viewState 提供本侧高亮和手柄
 * canvas 提供像素比例、投影和指针捕获，children 将楼层构件放在边界与手柄之间
 */
export function SiteBoundaryEditor2D({
  boundary,
  drag,
  viewState: { highlightedEdges, handles },
  canvas,
  children,
}: {
  boundary: readonly PlanPoint[] | undefined
  drag: SiteBoundaryDrag
  viewState: ReturnType<SiteBoundaryDrag['getViewState']>
  canvas: Pick<ReturnType<typeof useViewer2D>, 'pixelsPerMeter' | 'getProjection' | 'startPlanDrag'>
  children: ReactNode
}) {
  const { draft, edges, startCorner, startMidpoint, updateCorner, finishDrag } = drag
  const { pixelsPerMeter, startPlanDrag } = canvas
  const filledPoints = draft?.valid ? draft.points : boundary
  const handleRadius = 6 / pixelsPerMeter
  const color =
    draft && !draft.valid ? 'var(--editor-site-invalid)' : 'var(--editor-site-selection)'

  /* 从 event 捕获指针，按手柄 kind 将 index 交给移动角点或插点手势 */
  function startPointDrag(
    event: ReactPointerEvent<SVGCircleElement>,
    { point, kind, index }: BoundaryHandle,
  ) {
    event.stopPropagation()
    const projectPointer = canvas.getProjection()
    if (!projectPointer) return

    const accepted = startPlanDrag(event, event.currentTarget, {
      point,
      minMovePixels: kind === 'midpoint' ? SITE_MIDPOINT_DRAG_PIXELS : undefined,
      projectPointer,
      onStart:
        /* 在二维开始手柄拖动，cancel 释放该视口的指针捕获 */
        (cancel) =>
          kind === 'midpoint'
            ? startMidpoint('2d', index, cancel)
            : startCorner('2d', index, cancel),
      onMove: updateCorner,
      onEnd: finishDrag,
    })
    if (accepted) event.preventDefault()
  }

  return (
    <>
      {filledPoints && (
        <polygon
          points={polygonPoints(filledPoints)}
          className="fill-primary/10 stroke-muted-foreground"
          strokeDasharray="6 4"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {draft && !draft.valid && (
        <polygon
          points={polygonPoints(draft.points)}
          className="fill-none"
          stroke="var(--editor-site-invalid)"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {/* 二维悬停、选中和拖动中分割边的高亮描边 */}
      {edges.map(
        /* 从共享视图状态读取 index 对应的高亮 */
        ({ index, start, end }) =>
          highlightedEdges.includes(index) && (
            <line
              key={index}
              x1={start[0]}
              y1={start[1]}
              x2={end[0]}
              y2={end[1]}
              stroke={color}
              strokeWidth={3}
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          ),
      )}
      {/* SVG 线段负责选边命中，透明笔触提供固定像素容差 */}
      {edges.map(
        /* 保留 index，交给平面图的短点击处理 */
        ({ index, start, end }) => (
          <line
            key={index}
            data-site-edge={index}
            x1={start[0]}
            y1={start[1]}
            x2={end[0]}
            y2={end[1]}
            className="cursor-pointer stroke-transparent"
            strokeWidth={12}
            vectorEffect="non-scaling-stroke"
            pointerEvents={draft ? 'none' : 'stroke'}
          />
        ),
      )}
      {children}
      {/* 圆点区分端点和加点，独立的 SVG 命中区域负责拖动 */}
      {handles.map(
        /* 以手柄 kind 和 index 保持插点前后的捕获对象 */
        (handle) => {
          const { kind, index, edgeIndex, point } = handle
          const disabled = draft !== null && draft.view !== '2d'
          const isAddHandle = kind === 'midpoint' && !draft
          const radius = isAddHandle ? handleRadius * 0.8 : handleRadius
          const arm = radius / 2
          const label =
            kind === 'midpoint'
              ? `拖动场地边 ${edgeIndex + 1} 的中点添加角点`
              : `拖动场地角点 ${index + 1}`
          return (
            <g key={`${kind}-${index}`}>
              <circle
                cx={point[0]}
                cy={point[1]}
                r={radius * 1.65}
                fill={color}
                fillOpacity={0.18}
                pointerEvents="none"
              />
              <circle
                cx={point[0]}
                cy={point[1]}
                r={radius}
                fill={isAddHandle ? 'var(--background)' : color}
                stroke={isAddHandle ? color : 'var(--background)'}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
              {isAddHandle && (
                <path
                  d={`M ${point[0] - arm} ${point[1]} h ${2 * arm} M ${point[0]} ${point[1] - arm} v ${2 * arm}`}
                  stroke={color}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
              )}
              <circle
                cx={point[0]}
                cy={point[1]}
                r={handleRadius * 2}
                className="cursor-grab fill-transparent active:cursor-grabbing"
                pointerEvents={disabled ? 'none' : 'all'}
                data-site-edge={edgeIndex}
                aria-label={label}
                onPointerDown={
                  /* 将 event 交给当前 handle 的捕获手势 */
                  (event) => startPointDrag(event, handle)
                }
              >
                <title>{label}</title>
              </circle>
            </g>
          )
        },
      )}
    </>
  )
}
