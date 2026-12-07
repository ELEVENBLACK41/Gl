/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 绘制楼层平面，并将平面指针输入转换为楼层局部坐标 */

'use client'

import { Button } from '@gl/ui-web/components/button'
import {
  type PlanNavigation,
  type PlanPoint,
  type PlanReference,
  planToWorld,
  usePlanPointerDrag,
  worldToPlan,
} from '@gl/viewer-web'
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
import {
  type BoundaryHandle,
  SITE_MIDPOINT_DRAG_PIXELS,
  type SiteBoundaryDrag,
} from '../tools/site/use-site-boundary-drag'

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

interface PlanPointer {
  nodeId: string
  /* 绘制时跟随取景重算落点，导航手势不取点 */
  drawing?: boolean
  onMove: (point: PlanPoint | null) => void
  onClick?: (point: PlanPoint) => void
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
export function SitePlanView({
  scopeId,
  layoutRevision,
  boundary,
  reference,
  navigation,
  renderFloor,
  nodeSelection,
  selectionActions,
  planPointer,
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
    resetBoundaryInteraction,
  },
}: {
  scopeId?: string | null
  layoutRevision?: number
  boundary: readonly PlanPoint[] | undefined
  reference: PlanReference
  navigation: PlanNavigation
  renderFloor?: (view: { pixelsPerMeter: number; heading: number; center: PlanPoint; width: number; height: number }) => ReactNode
  nodeSelection?: {
    onHover: (nodeId: string | null) => void
    onSelect: (nodeId: string | null) => void
  }
  selectionActions?: { nodeId: string; content: ReactNode }
  planPointer?: PlanPointer
  drag: SiteBoundaryDrag
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const contentRef = useRef<SVGGElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  const hoverPosition = useRef<PointerPosition | null>(null)
  const gridId = useId()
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
  const floorTransform = `translate(${reference.origin[0]} ${reference.origin[2]}) rotate(${(-reference.rotation * 180) / Math.PI})`
  /* 每格保持约 24 至 48 像素，相邻档位共用原点并按两倍格距合并 */
  const gridStep = 2 ** Math.ceil(Math.log2(24 / pixelsPerMeter))
  const gridSpan = Math.hypot(width, height)
  const filledPoints = draft?.valid ? draft.points : boundary
  const { highlightedEdges, handles } = getViewState('2d')
  const handleRadius = 6 / pixelsPerMeter
  const color =
    draft && !draft.valid ? 'var(--editor-site-invalid)' : 'var(--editor-site-selection)'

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

  const zoomPlan = useEffectEvent(
    /* 将 event 的指针转换成楼层局部锚点，缩放时保持它的屏幕位置 */
    (event: WheelEvent) => {
      const content = contentRef.current
      if (isEditing || panning.current || !event.deltaY || !content) return
      const project = getPlanProjection(content)
      if (!project) return

      const [x, z] = project(event)
      const [anchorX, anchorZ] = worldToPlan(reference, { x, z })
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
    [layoutRevision, planPointer?.nodeId],
  )

  const resizePlan = useEffectEvent(
    /* rect 是视口新尺寸，隐藏或改变投影前释放仍使用旧逆变换的捕获 */
    (rect: DOMRectReadOnly | undefined) => {
      if (!rect || (rect.width === size.width && rect.height === size.height)) return
      cancelPanWithoutRestore()
      if (draft?.view === '2d') resetBoundaryInteraction()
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

  /* 将平面朝向绕取景中心旋转 angle 弧度，并通知三维相机 */
  function rotatePlan(angle: number) {
    if (panning.current) return
    const current = navigation.getPose()
    navigation.publish({ ...current, heading: current.heading + angle })
  }

  /* 将 position 的屏幕坐标通过当前 SVG 矩阵转换到楼层 */
  function projectHover(position: PointerPosition) {
    const point = contentRef.current && getPlanProjection(contentRef.current)?.(position)
    planPointer?.onMove(point ? worldToPlan(reference, { x: point[0], z: point[1] }) : null)
  }

  const refreshHover = useEffectEvent(
    /* 缩放、旋转或改变窗口尺寸后重新计算静止指针下的交点 */
    () => {
      const position = hoverPosition.current
      if (!position) return
      const hit = document.elementFromPoint(position.clientX, position.clientY)
      if (hit && svgRef.current?.contains(hit)) projectHover(position)
      else clearHover()
    },
  )
  useLayoutEffect(
    /* 工具或布局换位后丢弃旧屏幕坐标 */
    () => { hoverPosition.current = null },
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
    if (planPointer && contentRef.current) {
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

  /* 用 event 区分短点击与画布平移，短点击优先交给活动工具 */
  function startPan(event: ReactPointerEvent<SVGSVGElement>) {
    const content = contentRef.current
    if (isEditing || !content) return
    const svg = event.currentTarget
    const project = getPlanProjection(content)
    if (!project) return
    const nodeId = getPlanNodeId(event.target)
    const edgeIndex = getSiteEdgeIndex(event.target)
    let didPan = false

    /* center 达到像素阈值后才更新取景中心 */
    function moveCenter([x, z]: PlanPoint) {
      const moved = Math.hypot(x - camera.center[0], z - camera.center[1])
      if (!didPan && moved * pixelsPerMeter <= 4) return
      if (!didPan) clearHover()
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
          /* 短按也可能有少量位移，后续取景变化以释放位置为准 */
          if (planPointer?.drawing) {
            hoverPosition.current = { clientX, clientY }
            if (didPan) projectHover(pointer)
          }
          if (didPan) return
          if (planPointer) {
            const [x, z] = project(pointer)
            planPointer.onClick?.(worldToPlan(reference, { x, z }))
            return
          }
          if (nodeSelection && (nodeId || edgeIndex === null)) nodeSelection.onSelect(nodeId)
          else selectEdge(edgeIndex)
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
    const content = contentRef.current
    if (!content) return
    const projectPointer = getPlanProjection(content)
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
    <div className="relative size-full overflow-hidden bg-background">
      <svg
        ref={svgRef}
        role="group"
        aria-label="场地平面图"
        className={`block size-full touch-none ${planPointer ? 'cursor-crosshair' : 'cursor-grab'} active:cursor-grabbing`}
        preserveAspectRatio="none"
        viewBox={`${frame.x} ${frame.z} ${frame.width} ${frame.height}`}
        onPointerDown={startPan}
        onPointerMove={updateHover}
        onPointerLeave={clearHover}
        onPointerCancel={clearHover}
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
          {/* 将活动楼层的局部构件坐标放到场地平面，保持与三维参考一致 */}
          {renderFloor && (
            <g
              transform={floorTransform}
            >
              {renderFloor({ pixelsPerMeter, heading: camera.heading - reference.rotation, center: pose.center, ...size })}
            </g>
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
        </g>
      </svg>
      {/* 构件操作是平面轮廓上方的 HTML 浮层，默认样式提供出屏时的停靠位置 */}
      {selectionActions && (
        <div ref={actionsRef} className="absolute bottom-8 left-2 z-20 w-max">
          {selectionActions.content}
        </div>
      )}
      {edges.map(
        /* 在 center 显示对应边的长度 */
        ({ center, length, index }) =>
          (draft || highlightedEdges.includes(index)) && (
            <span
              key={`edge-${index}`}
              className="pointer-events-none absolute -mt-5 -translate-x-1/2 -translate-y-1/2 rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none"
              style={getOverlayPosition(center, frame, camera)}
            >
              {length.toFixed(2)} m
            </span>
          ),
      )}
    </div>
  )
}
