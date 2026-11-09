/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

'use client'

import { Button } from '@gl/ui-web/components/button'
import { type PlanPoint, usePlanPointerDrag } from '@gl/viewer-web'
import { type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState } from 'react'
import { getBoundaryMeasurements, type SiteBoundaryDrag } from './site-boundary-editor'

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

/* 用 boundary 显示米制平面，drag 提供两侧共用的草稿和提交手势 */
export function SitePlanView({
  boundary,
  drag: { draft, startCorner, updateCorner, finishDrag },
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
  const points = draft?.points ?? boundary
  const filledPoints = draft?.valid ? draft.points : boundary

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

  /* 在 event 发生于平面图背景时拖动平面取景中心 */
  function startPan(event: ReactPointerEvent<SVGSVGElement>) {
    if (isEditing) return
    const project = getPlanProjection(event.currentTarget)
    if (!project) return

    /* 按 center 更新取景中心，保留按下时的缩放比例 */
    function moveCenter(center: PlanPoint) {
      setCamera({ ...camera, center })
    }

    startPlanDrag(event, {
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
        /* 使用释放位置 center，取消时回到按下前的中心 */
        (center) => {
          panning.current = false
          moveCenter(center ?? camera.center)
        },
    })
  }

  /* 将 event 对应的第 index 个 point 交给共享角点拖动 */
  function startPointDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    point: PlanPoint,
    index: number,
  ) {
    const svg = svgRef.current
    if (!svg) return
    const projectPointer = getPlanProjection(svg)
    if (!projectPointer) return

    startPlanDrag(event, {
      point,
      projectPointer,
      onStart:
        /* 由二维视口开始移动该角点 */
        () => startCorner('2d', index),
      onMove: updateCorner,
      onEnd: finishDrag,
    })
  }

  return (
    <div className="relative size-full overflow-hidden bg-background">
      <svg
        ref={svgRef}
        aria-hidden="true"
        className="block size-full touch-none cursor-grab active:cursor-grabbing"
        preserveAspectRatio="none"
        viewBox={`${frame.x} ${frame.z} ${frame.width} ${frame.height}`}
        onPointerDown={startPan}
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
            className="fill-none stroke-destructive"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {draft &&
        getBoundaryMeasurements(draft.points).map(
          /* 在 center 显示对应边的长度 */
          ({ center, length }, index) => (
            <span
              key={`edge-${index}`}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none"
              style={getOverlayPosition(center, frame)}
            >
              {length.toFixed(2)} m
            </span>
          ),
        )}
      {points?.map(
        /* 将 point 的手柄锚定到平面图，对侧拖动时仅同步位置 */
        (point, index) => (
          <Button
            key={`corner-${index}`}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`拖动场地角点 ${index + 1}`}
            disabled={draft !== null && (draft.view !== '2d' || draft.index !== index)}
            className="absolute size-8 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab rounded-full active:cursor-grabbing"
            style={getOverlayPosition(point, frame)}
            onPointerDown={
              /* 捕获 event 对应的角点拖动 */
              (event) => startPointDrag(event, point, index)
            }
          >
            <span className="size-3.5 rounded-full border-2 border-background bg-primary shadow-sm" />
          </Button>
        ),
      )}
    </div>
  )
}
