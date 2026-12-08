/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 二维 SVG 画布与取景，负责网格、屏幕投影、指针平移和锚点缩放 */

'use client'

import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { usePlanPointerDrag } from '../interaction/use-plan-pointer-drag'
import { type PlanPoint, type PlanReference, planToWorld, worldToPlan } from './plan-reference'
import type { PlanNavigation } from './use-orbit-navigation'

type PointerPosition = Pick<PointerEvent, 'clientX' | 'clientY'>

interface PlanCamera {
  center: PlanPoint
  heading: number
  span: number
}

interface PlanFrame {
  x: number
  z: number
  width: number
  height: number
}

/* 固定 content 的逆变换，供一次手势把屏幕位置换算回场地坐标 */
function getPlanProjection(content: SVGGraphicsElement) {
  const matrix = content.getScreenCTM()?.inverse()
  if (!matrix) return null

  /* 将 event 的屏幕坐标转换为平面点，SVG 的 Y 对应场地 Z */
  return (event: PointerPosition): PlanPoint => {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
    return [point.x, point.y]
  }
}

/* 将世界坐标转到 camera 旋转后的 frame，浮层锚点随图形移动且文字保持正向 */
function getOverlayPosition([x, z]: PlanPoint, frame: PlanFrame, camera: PlanCamera) {
  const [centerX, centerZ] = camera.center
  const dx = x - centerX
  const dz = z - centerZ
  const cos = Math.cos(camera.heading)
  const sin = Math.sin(camera.heading)
  const rotatedX = centerX + dx * cos - dz * sin
  const rotatedZ = centerZ + dx * sin + dz * cos
  return {
    left: `${((rotatedX - frame.x) / frame.width) * 100}%`,
    top: `${((rotatedZ - frame.z) / frame.height) * 100}%`,
  }
}

/*
 * reference 将 navigation 的楼层取景转换到世界坐标，scopeId 标记当前工作范围
 * layoutRevision 或 inputId 改变时释放旧按压，blocked 暂停导航，onResize 通知上层清理编辑手势
 */
export function useViewer2D({
  reference, navigation, scopeId, layoutRevision, inputId, blocked, onResize,
}: {
  reference: PlanReference
  navigation: PlanNavigation
  scopeId?: string | null
  layoutRevision?: number
  inputId?: string
  blocked?: boolean
  onResize?: () => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const contentRef = useRef<SVGGElement>(null)
  const pose = useSyncExternalStore(navigation.subscribe, navigation.getPose, navigation.getPose)
  const [focusX, , focusZ] = planToWorld(reference, pose.center)
  const camera: PlanCamera = {
    center: [focusX, focusZ],
    heading: pose.heading + reference.rotation,
    span: pose.span,
  }
  const [size, setSize] = useState({ width: 1, height: 1 })
  const panning = useRef<(() => void) | null>(null)
  const startPlanDrag = usePlanPointerDrag(scopeId)
  const pixelsPerMeter = Math.min(size.width, size.height) / camera.span
  const width = size.width / pixelsPerMeter
  const height = size.height / pixelsPerMeter
  const frame = {
    x: camera.center[0] - width / 2,
    z: camera.center[1] - height / 2,
    width,
    height,
  }
  const floorTransform = `translate(${reference.origin[0]} ${reference.origin[2]}) rotate(${(-reference.rotation * 180) / Math.PI})`

  const zoomPlan = useEffectEvent(
    /* 将 event 的指针转换成楼层局部锚点，缩放时保持它的屏幕位置 */
    (event: WheelEvent) => {
      if (blocked || panning.current || !event.deltaY) return
      const anchor = projectToFloor(event)
      if (!anchor) return
      const [anchorX, anchorZ] = anchor
      const current = navigation.getPose()
      const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 16)
      const span = Math.min(
        navigation.maxSpan,
        Math.max(navigation.minSpan, current.span * Math.exp(delta * 0.002)),
      )
      const ratio = span / current.span
      navigation.publish({
        ...current,
        center: [
          anchorX + (current.center[0] - anchorX) * ratio,
          anchorZ + (current.center[1] - anchorZ) * ratio,
        ],
        span,
      })
    },
  )

  /* 取消已经失去输入归属的平移，保留当前会话取景 */
  function cancelPanWithoutRestore() {
    const cancel = panning.current
    panning.current = null
    cancel?.()
  }

  const cancelExternalPan = useEffectEvent(
    /* 外部取景生效后结束旧手势，避免其继续使用旧逆变换 */
    () => cancelPanWithoutRestore(),
  )
  useLayoutEffect(
    /* 接管平面取景的外部输入必须先释放平面平移的捕获 */
    () =>
      navigation.subscribe(
        /* 本地平移也会更新取景，但继续沿用当前捕获 */
        (fromPeer) => {
          if (fromPeer) cancelExternalPan()
        },
      ),
    [navigation],
  )
  useLayoutEffect(
    /* 工具接管或结束时，已捕获的短按不能留给新的操作 */
    () => cancelExternalPan(),
    [layoutRevision, inputId],
  )

  const resizePlan = useEffectEvent(
    /* rect 是视口新尺寸，隐藏或改变投影前释放仍使用旧逆变换的捕获 */
    (rect: DOMRectReadOnly | undefined) => {
      if (!rect || (rect.width === size.width && rect.height === size.height)) return
      cancelPanWithoutRestore()
      onResize?.()
      if (rect.width && rect.height) setSize({ width: rect.width, height: rect.height })
    },
  )

  useEffect(
    /* 跟踪视口的实际尺寸，隐藏时保留上一次有效尺寸 */
    () => {
      const viewport = svgRef.current?.parentElement
      if (!viewport) return
      const observer = new ResizeObserver(
        /* 将 entry 的可见尺寸交给平面投影更新 */
        ([entry]) => resizePlan(entry?.contentRect),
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
      const viewport = svgRef.current?.parentElement
      if (!viewport) return
      const controller = new AbortController()

      /* 将 event 的指针位置作为缩放锚点 */
      function zoom(event: WheelEvent) {
        event.preventDefault()
        zoomPlan(event)
      }

      viewport.addEventListener('wheel', zoom, {
        passive: false,
        signal: controller.signal,
      })

      /* 清理当前视口的滚轮监听 */
      return () => controller.abort()
    },
    [],
  )

  /* event 开始一次平移或短按，onPanStart 清除悬停，onRelease 接收释放位置及短按的楼层落点 */
  function startPan(
    event: ReactPointerEvent<SVGSVGElement>,
    onPanStart: () => void,
    onRelease: (pointer: PointerPosition, point: PlanPoint | null) => void,
  ) {
    if (blocked) return
    const svg = event.currentTarget
    const project = getProjection()
    if (!project) return
    let didPan = false

    /* center 达到像素阈值后才更新取景中心 */
    function moveCenter([x, z]: PlanPoint) {
      const moved = Math.hypot(x - camera.center[0], z - camera.center[1])
      if (!didPan && moved * pixelsPerMeter <= 4) return
      if (!didPan) onPanStart()
      didPan = true
      navigation.publish({ ...pose, center: worldToPlan(reference, { x, z }) })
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
        /* 保存取消回调，让其他输入接管时可以释放当前捕获 */
        (cancel) => {
          panning.current = cancel
        },
      onMove: moveCenter,
      onEnd:
        /* center 结束平移，pointer 提供短点击的最终坐标 */
        (center, pointer) => {
          const canRestore = panning.current !== null
          panning.current = null
          if (!center) {
            if (didPan && canRestore) navigation.publish(pose)
            return
          }
          moveCenter(center)
          if (!pointer) return

          const bounds = svg.getBoundingClientRect()
          const { clientX, clientY } = pointer
          if (
            clientX < bounds.left ||
            clientX >= bounds.right ||
            clientY < bounds.top ||
            clientY >= bounds.bottom
          ) {
            return
          }
          if (didPan) {
            onRelease(pointer, null)
            return
          }
          const [x, z] = project(pointer)
          onRelease(pointer, worldToPlan(reference, { x, z }))
        },
    })
    if (accepted) event.preventDefault()
  }

  /* 固定当前逆矩阵，供编辑图层将指针位置还原到世界坐标 */
  function getProjection() {
    return contentRef.current && getPlanProjection(contentRef.current)
  }

  /* 以当前取景将 pointer 的屏幕位置换算到楼层，用于悬停和滚轮锚点 */
  function projectToFloor(pointer: PointerPosition) {
    const point = getProjection()?.(pointer)
    return point ? worldToPlan(reference, { x: point[0], z: point[1] }) : null
  }

  return {
    svgRef,
    contentRef,
    pose,
    size,
    camera,
    frame,
    pixelsPerMeter,
    floorTransform,
    panning,
    startPlanDrag,
    startPan,
    getProjection,
    projectToFloor,
    /* point 是 HTML 浮层在世界平面上的锚点 */
    overlayPosition: (point: PlanPoint) => getOverlayPosition(point, frame, camera),
  }
}

/*
 * canvas 提供当前投影，label 描述画布，crosshair 控制取点光标，children 按世界坐标绘制
 * onPointerDown 接管按压，onPointerMove 更新悬停，onPointerLeave 处理离开与取消
 */
export function Viewer2D({
  canvas, label, crosshair, children, onPointerDown, onPointerMove, onPointerLeave,
}: {
  canvas: Pick<
    ReturnType<typeof useViewer2D>,
    'svgRef' | 'contentRef' | 'frame' | 'camera' | 'pixelsPerMeter' | 'floorTransform'
  >
  label: string
  crosshair?: boolean
  children: ReactNode
  onPointerDown: (event: ReactPointerEvent<SVGSVGElement>) => void
  onPointerMove: (event: ReactPointerEvent<SVGSVGElement>) => void
  onPointerLeave: () => void
}) {
  const { svgRef, contentRef, frame, camera, pixelsPerMeter, floorTransform } = canvas
  const [focusX, focusZ] = camera.center
  const { width, height } = frame
  const gridId = useId()
  /* 每格保持约 24 至 48 像素，相邻档位共用原点并按两倍格距合并 */
  const gridStep = 2 ** Math.ceil(Math.log2(24 / pixelsPerMeter))
  const gridSpan = Math.hypot(width, height)

  return (
    <svg
      ref={svgRef}
      role="group"
      aria-label={label}
      className={`block size-full touch-none ${crosshair ? 'cursor-crosshair' : 'cursor-grab'} active:cursor-grabbing`}
      preserveAspectRatio="none"
      viewBox={`${frame.x} ${frame.z} ${frame.width} ${frame.height}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      onPointerCancel={onPointerLeave}
    >
      <defs>
        <pattern
          id={gridId}
          width={gridStep}
          height={gridStep}
          patternUnits="userSpaceOnUse"
          patternTransform={floorTransform}
        >
          <path
            d={`M ${gridStep} 0 H 0 V ${gridStep}`}
            className="fill-none stroke-border"
            vectorEffect="non-scaling-stroke"
          />
        </pattern>
      </defs>
      <g
        ref={contentRef}
        transform={`rotate(${(camera.heading * 180) / Math.PI} ${focusX} ${focusZ})`}
      >
        {/* 网格覆盖旋转后的可见范围，并对齐当前楼层的吸附坐标轴 */}
        <rect
          x={focusX - gridSpan / 2}
          y={focusZ - gridSpan / 2}
          width={gridSpan}
          height={gridSpan}
          pointerEvents="none"
          fill={`url(#${gridId})`}
        />
        {children}
      </g>
    </svg>
  )
}
