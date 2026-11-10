/* 最后修改时间：2026-11-10；Edit By 性感蟑螂-Sliye */

'use client'

import { type PlanPoint, usePlanPointerDrag } from '@gl/viewer-web'
import { type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState } from 'react'
import {
  type BoundaryHandle,
  SITE_MIDPOINT_DRAG_PIXELS,
  type SiteBoundaryDrag,
} from './use-site-boundary-drag'

type PointerPosition = Pick<PointerEvent, 'clientX' | 'clientY'>

interface PlanCamera {
  center: PlanPoint
  span: number
}

interface PlanFrame {
  x: number
  z: number
  width: number
  height: number
}

/* 根据初始 boundary 计算平面取景中心与留白，坐标单位为米 */
function frameBoundary(boundary: readonly PlanPoint[] | undefined): PlanCamera {
  const first = boundary?.[0]
  if (!boundary || !first) return { center: [0, 0], span: 14 }

  let [minX, minZ] = first
  let [maxX, maxZ] = first
  for (const [x, z] of boundary) {
    minX = Math.min(minX, x)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxZ = Math.max(maxZ, z)
  }

  return {
    center: [(minX + maxX) / 2, (minZ + maxZ) / 2],
    span: Math.max(maxX - minX, maxZ - minZ) + 4,
  }
}

/* 固定 svg 当前的投影矩阵，供一次手势将屏幕坐标转换为米 */
function getPlanProjection(svg: SVGSVGElement) {
  const matrix = svg.getScreenCTM()?.inverse()
  if (!matrix) return null

  /* 将 event 的屏幕坐标转换为平面点，SVG 的 Y 对应场地 Z */
  return (event: PointerPosition): PlanPoint => {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
    return [point.x, point.y]
  }
}

/* 将米制 point 换算为 frame 内的浮层位置 */
function getOverlayPosition([x, z]: PlanPoint, frame: PlanFrame) {
  return {
    left: `${((x - frame.x) / frame.width) * 100}%`,
    top: `${((z - frame.z) / frame.height) * 100}%`,
  }
}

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
function getSiteEdgeIndex(target: EventTarget | null) {
  const edge = target instanceof SVGElement ? target.getAttribute('data-site-edge') : null
  return edge === null ? null : Number(edge)
}

/* 用 boundary 显示米制平面，drag 提供两侧共用的选择、草稿和提交手势 */
export function SitePlanView({
  boundary,
  drag: {
    draft,
    edges,
    getViewState,
    selectEdge,
    setEdgeHover,
    startCorner,
    startMidpoint,
    updateCorner,
    finishDrag,
  },
}: {
  boundary: readonly PlanPoint[] | undefined
  drag: SiteBoundaryDrag
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const gridId = useId()
  const [camera, setCamera] = useState(
    /* 取景只根据初始场地生成，编辑轮廓时保持当前视角 */
    () => frameBoundary(boundary),
  )
  const maxSpan = useRef(camera.span * 10)
  const [size, setSize] = useState({ width: 1, height: 1 })
  const panning = useRef(false)
  const startPlanDrag = usePlanPointerDrag()
  const isEditing = draft !== null
  const pixelsPerMeter = Math.min(size.width, size.height) / camera.span
  const width = size.width / pixelsPerMeter
  const height = size.height / pixelsPerMeter
  const frame = {
    x: camera.center[0] - width / 2,
    z: camera.center[1] - height / 2,
    width,
    height,
  }
  const gridStep = pixelsPerMeter < 8 ? 5 : 1
  const filledPoints = draft?.valid ? draft.points : boundary
  const { highlightedEdges, handles } = getViewState('2d')
  const handleRadius = 6 / pixelsPerMeter
  const color =
    draft && !draft.valid ? 'var(--editor-site-invalid)' : 'var(--editor-site-selection)'

  useEffect(
    /* 跟踪视口的实际尺寸，隐藏时保留上一次有效尺寸 */
    () => {
      const viewport = svgRef.current?.parentElement
      if (!viewport) return
      const observer = new ResizeObserver(
        /* 按 entry 的可见尺寸重新计算米制范围 */
        ([entry]) => {
          const rect = entry?.contentRect
          if (rect?.width && rect.height) {
            setSize({ width: rect.width, height: rect.height })
          }
        },
      )
      observer.observe(viewport)

      /* 卸载时释放尺寸观察器 */
      return () => observer.disconnect()
    },
    [],
  )

  useEffect(
    /* 在平面视口内处理滚轮缩放，角点拖动时固定取景范围 */
    () => {
      const svg = svgRef.current
      const viewport = svg?.parentElement
      if (!svg || !viewport) return
      const controller = new AbortController()

      /* 将 event 的指针位置作为缩放锚点 */
      function zoom(event: WheelEvent) {
        event.preventDefault()
        if (isEditing || panning.current || !event.deltaY || !svg) return
        const project = getPlanProjection(svg)
        if (!project) return
        const [x, z] = project(event)
        const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 16)
        setCamera(
          /* 根据 current 的比例缩放并保持锚点的屏幕位置 */
          (current) => {
            const span = Math.min(
              maxSpan.current,
              Math.max(2, current.span * Math.exp(delta * 0.002)),
            )
            const ratio = span / current.span
            return {
              center: [x + (current.center[0] - x) * ratio, z + (current.center[1] - z) * ratio],
              span,
            }
          },
        )
      }

      viewport.addEventListener('wheel', zoom, {
        passive: false,
        signal: controller.signal,
      })

      /* 清理当前视口的滚轮监听 */
      return () => controller.abort()
    },
    [isEditing],
  )

  /* 用 event 的 SVG 命中同步当前悬停边，线段和手柄使用同一边序号 */
  function updateHover(event: ReactPointerEvent<SVGSVGElement>) {
    if (isEditing || panning.current || event.buttons || event.pointerType === 'touch') return
    setEdgeHover('2d', getSiteEdgeIndex(event.target))
  }

  /* 离开平面视口时清除它的悬停 */
  function clearHover() {
    setEdgeHover('2d', null)
  }

  /* 用 event 的按下位置区分短点击和画布平移 */
  function startPan(event: ReactPointerEvent<SVGSVGElement>) {
    if (isEditing) return
    const project = getPlanProjection(event.currentTarget)
    if (!project) return
    const edgeIndex = getSiteEdgeIndex(event.target)
    let didPan = false

    /* center 达到像素阈值后才更新取景中心 */
    function moveCenter(center: PlanPoint) {
      const moved = Math.hypot(center[0] - camera.center[0], center[1] - camera.center[1])
      if (!didPan && moved * pixelsPerMeter <= 4) return
      if (!didPan) clearHover()
      didPan = true
      setCamera({ ...camera, center })
    }

    const accepted = startPlanDrag(event, event.currentTarget, {
      point: camera.center,
      projectPointer:
        /* 视图中心的平移方向与 pointer 的世界位移相反 */
        (pointer) => {
          const [x, z] = project(pointer)
          return [-x, -z]
        },
      onStart:
        /* 平移期间暂停滚轮，保持抓取位置稳定 */
        () => {
          panning.current = true
        },
      onMove: moveCenter,
      onEnd:
        /* 释放位置 center 用于结束平移，短点击则选择按下的边 */
        (center) => {
          panning.current = false
          if (!center) {
            if (didPan) setCamera(camera)
            return
          }
          moveCenter(center)
          if (!didPan) selectEdge(edgeIndex)
        },
    })
    if (accepted) event.preventDefault()
  }

  /* 从 event 捕获指针，按手柄 kind 将 index 交给移动角点或插点手势 */
  function startPointDrag(
    event: ReactPointerEvent<SVGCircleElement>,
    { point, kind, index }: BoundaryHandle,
  ) {
    event.stopPropagation()
    const svg = svgRef.current
    if (!svg) return
    const projectPointer = getPlanProjection(svg)
    if (!projectPointer) return

    const accepted = startPlanDrag(event, event.currentTarget, {
      point,
      minMovePixels: kind === 'midpoint' ? SITE_MIDPOINT_DRAG_PIXELS : undefined,
      projectPointer,
      onStart:
        /* 由二维视口开始当前手柄对应的手势 */
        () => (kind === 'midpoint' ? startMidpoint('2d', index) : startCorner('2d', index)),
      onMove: updateCorner,
      onEnd: finishDrag,
    })
    if (accepted) event.preventDefault()
  }

  return (
    <div className="relative size-full overflow-hidden bg-background">
      <svg
        ref={svgRef}
        role="group"
        aria-label="场地平面图"
        className="block size-full touch-none cursor-grab active:cursor-grabbing"
        preserveAspectRatio="none"
        viewBox={`${frame.x} ${frame.z} ${frame.width} ${frame.height}`}
        onPointerDown={startPan}
        onPointerMove={updateHover}
        onPointerLeave={clearHover}
      >
        <defs>
          <pattern id={gridId} width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
            <path
              d={`M ${gridStep} 0 H 0 V ${gridStep}`}
              className="fill-none stroke-border"
              vectorEffect="non-scaling-stroke"
            />
          </pattern>
        </defs>
        <rect x={frame.x} y={frame.z} width={width} height={height} fill={`url(#${gridId})`} />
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
      </svg>
      {edges.map(
        /* 在 center 显示对应边的长度 */
        ({ center, length, index }) =>
          (draft || highlightedEdges.includes(index)) && (
            <span
              key={`edge-${index}`}
              className="pointer-events-none absolute -mt-5 -translate-x-1/2 -translate-y-1/2 rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none"
              style={getOverlayPosition(center, frame)}
            >
              {length.toFixed(2)} m
            </span>
          ),
      )}
    </div>
  )
}
