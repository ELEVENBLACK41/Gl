/** 绘制侧面、端点和中点手柄，坐标按楼层局部法向和按下时的视口换算 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import { Button } from '@gl/ui-web/components/button'
import {
  AxisHandleOverlay,
  EndpointHandleOverlay,
  type PlanPoint,
  type PlanReference,
  type PlanScreenDistance,
  usePointerDrag,
} from '@gl/viewer-web'
import { type PointerEvent as ReactPointerEvent, useSyncExternalStore } from 'react'
import type { FaceResize, ResizeFace } from './face-resize'

type Pointer = Pick<PointerEvent, 'clientX' | 'clientY'>
type Measure = (pointer: Pointer) => number | null

/** size 为构件厚度，pixelsPerMeter 控制最小命中尺寸，curve 表示中点手柄也占用法线空间 */
function planFaceLayout(size: number, pixelsPerMeter: number, curve?: boolean) {
  /* 两个圆点和菱形共用中点法线，缩小时按屏幕距离平分相邻命中区 */
  const dotOffset = Math.max(0.1, size / 2, curve ? 6 / pixelsPerMeter : 0)
  const dotHit = Math.min(curve ? dotOffset / 2 : dotOffset, 0.11)
  const arrowHit = Math.min(0.17, Math.max(0.15, 10 / pixelsPerMeter))
  const arrowGap = Math.max(0.28, dotHit + arrowHit)
  return { dotOffset, dotHit, arrowHit, arrowGap }
}

/** limit 由墙长决定，pixelsPerMeter 保持端点在缩小时可点选 */
function planEndpointHit(limit: number, pixelsPerMeter: number) {
  return Math.min(limit, Math.max(0.065, 10 / pixelsPerMeter))
}

/** nodeId 匹配菜单，center、angle、size 和 endpoints 来自候选，pixelsPerMeter 换算当前比例，moveOnly 和 hideFaces 控制侧面手柄 */
export function PlanFaceActionBounds({
  nodeId, center, angle, size, pixelsPerMeter, moveOnly, hideFaces, endpoints,
}: {
  nodeId: string
  center: PlanPoint
  angle: number
  size: number
  pixelsPerMeter: number
  moveOnly: boolean
  hideFaces: boolean
  endpoints: readonly PlanPoint[]
}) {
  const { dotOffset, dotHit, arrowHit, arrowGap } = planFaceLayout(size, pixelsPerMeter, !moveOnly)
  return (
    <g fill="none" stroke="none" pointerEvents="none" aria-hidden="true">
      {!hideFaces && (
        <g transform={`translate(${center}) rotate(${angle * 180 / Math.PI})`}>
          {[-1, 1].map(
            /** sign 对应两侧法线，只提供测量范围，不创建交互手柄 */ (sign) => (
              <g key={sign}>
                {!moveOnly && <circle data-plan-action-bounds={nodeId} cy={sign * dotOffset} r={dotHit} />}
                <circle data-plan-action-bounds={nodeId} cy={sign * (dotOffset + arrowGap)} r={arrowHit} />
              </g>
            ),
          )}
        </g>
      )}
      {endpoints.map(
        /** 端点沿楼层坐标定位，独立墙按四分之一弦长给中点留出空间 */ ([x, z]) => {
          const limit = Math.hypot(x - center[0], z - center[1]) / (moveOnly ? 1 : 2)
          return (
            <circle key={`${x},${z}`} data-plan-action-bounds={nodeId} cx={x} cy={z}
              r={planEndpointHit(limit, pixelsPerMeter)} />
          )
        },
      )}
    </g>
  )
}

/** source 为共用手势，endpoints 提供两端，curve 启用弯曲手柄，center、angle 确定局部轴，size 是实时厚度，height 指定三维锚点高度，reference 定位三维工作面，plan 提供平面取景，colors 提供三维手柄颜色 */
export function FaceResizeHandles({
  source,
  moveOnly,
  hideMove,
  editableEndpoints,
  hideFaces,
  curve,
  center,
  endpoints,
  angle,
  size,
  height,
  plan,
  reference,
  colors,
}: {
  source: FaceResize
  /** moveOnly 隐藏调厚和中点，editableEndpoints 提供每个可拖端的宿主 ID，hideFaces 允许只编辑端点 */
  moveOnly?: boolean
  /** 只隐藏平移箭头，允许单独提供调厚圆点 */
  hideMove?: boolean
  editableEndpoints?: { start?: ReadonlySet<string>; end?: ReadonlySet<string> }
  hideFaces?: boolean
  curve?: boolean
  endpoints?: { start: PlanPoint; end: PlanPoint }
  center: PlanPoint
  angle: number
  size: number
  height: number
} & (
  | {
      plan: {
        heading: number
        pixelsPerMeter: number
        distanceFrom: (pointer: Pointer) => PlanScreenDistance | undefined
      }
      reference?: never
      colors?: never
    }
  | { colors: { dot: string; ring: string }; reference: PlanReference; plan?: never }
)) {
  const capture = usePointerDrag(source)
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
  const bending = state.action === 'curve'
  /* 短墙按四分之一弦长划分端点和中点的命中区，缩小时不覆盖相邻手柄 */
  const quarter = endpoints
    ? Math.hypot(endpoints.end[0] - endpoints.start[0], endpoints.end[1] - endpoints.start[1]) / 4
    : Infinity
  const midpointHit = plan && curve
    ? Math.min(quarter, Math.max(0.055, 6 / plan.pixelsPerMeter))
    : 0

  /** origin 固定抓取起点，heading 和 pixelsPerMeter 冻结按下时的方向与比例 */
  function projectNormal(origin: Pointer, heading: number, pixelsPerMeter: number) {
    const { clientX, clientY } = origin
    const x = -Math.sin(angle + heading) / pixelsPerMeter
    const z = Math.cos(angle + heading) / pixelsPerMeter
    /** pointer 沿按下时的单位法向投影，忽略切向位移 */
    return (pointer: Pointer) =>
      (pointer.clientX - clientX) * x + (pointer.clientY - clientY) * z
  }

  /** event 确定捕获元素，start、move 和 end 分别处理按下、移动和结束 */
  function captureHandle(
    event: ReactPointerEvent<SVGCircleElement | HTMLButtonElement>,
    start: (release: () => void) => boolean,
    move: (pointer: PointerEvent) => void,
    end: (pointer: PointerEvent | null) => void,
  ) {
    event.preventDefault()
    event.stopPropagation()
    const viewport = event.currentTarget.closest('[data-editor-viewport]')
    if (!viewport) return
    const { width, height } = viewport.getBoundingClientRect()
    let observer: ResizeObserver | undefined
    const accepted = capture(event.nativeEvent, event.currentTarget, {
      onStart: start,
      onMove: move,
      /** pointer 为空表示取消，松手时使用冻结的投影重新测量 */
      onEnd(pointer) {
        observer?.disconnect()
        /* 松手可能早于尺寸变化通知，旧投影不能用于提交 */
        const rect = pointer && viewport.getBoundingClientRect()
        end(pointer && rect?.width === width && rect.height === height ? pointer : null)
      },
    })
    if (!accepted) return
    observer = new ResizeObserver(
      /** entry 覆盖窗口和侧栏引起的视口尺寸变化，原始投影失效后不再测量 */
      ([entry]) => {
        if (entry && (entry.contentRect.width !== width || entry.contentRect.height !== height))
          source.cancel()
      },
    )
    observer.observe(viewport)
  }

  /** event 指向独立命中区域，face 和 action 锁定侧面与操作，measure 保留初始抓取偏移 */
  function begin(
    event: ReactPointerEvent<SVGCircleElement | HTMLButtonElement>,
    face: ResizeFace,
    measure: Measure,
    action: 'resize' | 'move',
  ) {
    let last: Pointer = event.nativeEvent
    /** keyEvent 让静止指针按 Alt 的最新状态重新测量 */
    function changeFree(keyEvent: KeyboardEvent) {
      if (keyEvent.key !== 'Alt' || keyEvent.repeat) return
      keyEvent.preventDefault()
      source.move(/** 沿用最后一次投影 */ () => measure(last), keyEvent.altKey)
    }
    captureHandle(
      event,
      /** release 负责取消原生捕获 */ (release) => {
        if (!source.start(face, release, action)) return false
        if (source.usesSnapping()) {
          window.addEventListener('keydown', changeFree)
          window.addEventListener('keyup', changeFree)
        }
        return true
      },
      /** pointer 相对起点测量 */ (pointer) => {
        last = pointer
        source.move(/** 按帧投影 */ () => measure(pointer), pointer.altKey)
      },
      /** pointer 为空时取消 */ (pointer) => {
        window.removeEventListener('keydown', changeFree)
        window.removeEventListener('keyup', changeFree)
        source.end(pointer && measure(pointer), pointer?.altKey)
      },
    )
  }

  /** 中点相对按下点沿局部法向移动，保留指针在菱形命中区内的初始偏差 */
  function midpoint() {
    if (!plan || !curve || (state.action && !bending)) return null
    const { heading, pixelsPerMeter } = plan
    const radius = Math.min(midpointHit, Math.max(0.05, 3 / pixelsPerMeter))
    return (
      <g className="group" data-curve-offset-handle={state.node.id}>
        <path
          d="M0 -1 L1 0 0 1 -1 0 Z"
          transform={`scale(${radius})`}
          fill={state.reason ? 'var(--editor-site-invalid)' : 'var(--editor-node-selection)'}
          stroke="var(--background)"
          strokeWidth={0.22}
          pointerEvents="none"
        />
        <circle
          r={midpointHit}
          aria-label="拖动中点弯曲墙体"
          data-plan-action-bounds={state.node.id}
          fill="transparent"
          className="touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={
            /** event 冻结按下时的视口方向和比例 */
            (event) => {
              const measure = projectNormal(event, heading, pixelsPerMeter)
              captureHandle(
                event,
                source.startCurve,
                /** pointer 只保留最新位置 */ (pointer) =>
                  source.move(/** 按帧测量 */ () => measure(pointer)),
                /** pointer 为空表示取消 */ (pointer) => source.end(pointer && measure(pointer)),
              )
            }
          }
        >
          <title>弯曲墙体 · Curve</title>
        </circle>
      </g>
    )
  }

  /** key 决定活动端，另一端始终取原墙坐标 */
  function endpoint(key: 'start' | 'end') {
    if (bending || !endpoints || state.face || (state.endpoint && key !== state.endpoint)) return null
    const point = endpoints[key]
    const label = key === 'start' ? '拖动起点' : '拖动终点'
    /** event 锁定抓取元素，measure 还原楼层落点，distance 复用绘墙拾取 */
    function grab(
      event: ReactPointerEvent<SVGCircleElement | HTMLButtonElement>,
      measure: (pointer: Pointer) => PlanPoint | null,
      distance: (pointer: Pointer) => PlanScreenDistance | undefined,
    ) {
      let last: Pointer = event.nativeEvent
      /** free 只影响端点吸附，静止切换时复用最后一次指针位置 */
      function update(free: boolean) {
        source.moveEndpoint(
          /** 按帧投影 */ () => measure(last),
          free,
          /** 复用最后一次屏幕位置 */ () => distance(last),
        )
      }
      /** keyEvent 在按住或释放 Alt 时刷新当前落点 */
      function changeFree(keyEvent: KeyboardEvent) {
        if (keyEvent.key !== 'Alt' || keyEvent.repeat) return
        keyEvent.preventDefault()
        update(keyEvent.altKey)
      }
      captureHandle(
        event,
        /** release 供外部取消，仅捕获侧监听修饰键 */ (release) => {
          if (!source.startEndpoint(key, release)) return false
          window.addEventListener('keydown', changeFree)
          window.addEventListener('keyup', changeFree)
          if (event.altKey) update(true)
          return true
        },
        /** pointer 记录最近一次客户端位置 */ (pointer) => {
          last = pointer
          update(pointer.altKey)
        },
        /** pointer 为空表示取消，否则使用冻结投影测量最终位置并归还快捷键 */ (pointer) => {
          window.removeEventListener('keydown', changeFree)
          window.removeEventListener('keyup', changeFree)
          if (pointer)
            source.endEndpoint(
              measure(pointer),
              pointer.altKey,
              /** 在松手帧重新拾取 */ () => distance(pointer),
            )
          else source.end()
        },
      )
    }
    if (plan) {
      const { heading, pixelsPerMeter, distanceFrom } = plan
      const radius = planEndpointHit(
        curve ? quarter : Math.hypot(point[0] - center[0], point[1] - center[1]),
        pixelsPerMeter,
      )
      return (
        <circle
          key={key}
          cx={point[0]}
          cy={point[1]}
          r={radius}
          aria-label={label}
          data-edit-endpoint={key}
          data-plan-action-bounds={state.node.id}
          fill="transparent"
          className="touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={
            /** event 记录按下位置和取景角 */ (event) => {
              const { clientX, clientY } = event
              const cos = Math.cos(heading)
              const sin = Math.sin(heading)
              grab(
                event,
                /** pointer 反向旋转屏幕位移，保留抓取偏移 */ (pointer) => {
                  const dx = (pointer.clientX - clientX) / pixelsPerMeter
                  const dz = (pointer.clientY - clientY) / pixelsPerMeter
                  return [point[0] + dx * cos + dz * sin, point[1] + dz * cos - dx * sin]
                },
                distanceFrom,
              )
            }
          }
        >
          <title>{label}</title>
        </circle>
      )
    }
    return (
      /** 独立端和公共角共用墙底抓点及楼层投影 */
      <EndpointHandleOverlay
        key={key}
        source={source}
        owners={editableEndpoints?.[key]}
        point={point}
        reference={reference}
        peer={key === 'start' ? endpoints.end : endpoints.start}
        color={colors.dot}
        active={state.endpoint === key}
      >
        {
          /** project 冻结本次拖动平面 */ (project) => (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={label}
              data-edit-endpoint={key}
              className="size-5 touch-none cursor-grab rounded-full p-0 opacity-0 active:cursor-grabbing"
              onPointerDown={
                /** event 固定按下位置 */ (event) => {
                  const { measure, distance } = project(event)
                  grab(event, measure, distance)
                }
              }
            />
          )
        }
      </EndpointHandleOverlay>
    )
  }

  /** face 只决定位置和命中身份，法向符号由构件领域处理 */
  function handle(face: ResizeFace) {
    if (hideFaces || (moveOnly && hideMove) || bending || state.endpoint || (state.face && state.face !== face)) return null
    const offset = ((face === 'A' ? 1 : -1) * size) / 2
    const label = `${face} 面调厚手柄`
    const moveLabel = `${face} 面平移墙体`
    const color = state.reason
      ? 'var(--editor-site-invalid)'
      : state.face === face
        ? 'var(--editor-resize-ring)'
        : 'var(--editor-resize-dot)'
    if (plan) {
      const { heading, pixelsPerMeter } = plan
      /* 视觉大小和间距用米，透明命中区在缩小时扩至相邻手柄的分界 */
      const { dotOffset, dotHit, arrowHit, arrowGap } = planFaceLayout(size, pixelsPerMeter, curve)
      /** event 冻结屏幕起点，action 选定圆点或箭头，投影始终沿 A 面法向 */
      function beginPlan(event: ReactPointerEvent<SVGCircleElement>, action: 'resize' | 'move') {
        begin(event, face, projectNormal(event, heading, pixelsPerMeter), action)
      }
      return (
        <g key={face} transform={`translate(0 ${Math.sign(offset) * dotOffset})`}>
          {!moveOnly && state.action !== 'move' && (
            <g className="group">
              <circle
                r={0.065}
                fill={color}
                stroke="var(--background)"
                strokeWidth={0.018}
                pointerEvents="none"
                className="group-hover:scale-110"
              />
              <circle
                r={dotHit}
                aria-label={label}
                data-resize-face={face}
                data-plan-action-bounds={state.node.id}
                fill="transparent"
                className="touch-none cursor-grab active:cursor-grabbing"
                onPointerDown={/** event 从圆点开始调厚 */ (event) => beginPlan(event, 'resize')}
              >
                <title>{label}</title>
              </circle>
            </g>
          )}
          {/* 箭头位于墙面与尺寸线之间，反侧只翻转图形 */}
          {!hideMove && state.action !== 'resize' && (
            <g transform={`scale(1 ${Math.sign(offset)}) translate(0 ${arrowGap})`} className="group">
              <path
                d="M-0.047 -0.14 H0.047 V-0.005 H0.12 L0 0.15 L-0.12 -0.005 H-0.047 Z"
                fill={color}
                stroke="var(--background)"
                strokeWidth={0.014}
                strokeLinejoin="round"
                pointerEvents="none"
                className="group-hover:scale-110"
              />
              <circle
                r={arrowHit}
                aria-label={moveLabel}
                data-move-face={face}
                data-plan-action-bounds={state.node.id}
                fill="transparent"
                className="touch-none cursor-grab active:cursor-grabbing"
                onPointerDown={/** event 从箭头开始平移 */ (event) => beginPlan(event, 'move')}
              >
                <title>{moveLabel}</title>
              </circle>
            </g>
          )}
        </g>
      )
    }
    /* height 是墙面中心高度，箭头靠近墙顶并沿局部法向朝外 */
    const discOffset = offset + Math.sign(offset) * 0.006
    const lift = Math.max(0, height - 0.08)
    const arrowOffset = Math.sign(offset) * Math.max(Math.abs(offset) + 0.27, 0.33)
    return (
      <group key={face}>
        {/* 贴面调厚圆盘 */}
        {!moveOnly && state.action !== 'move' && (
          <AxisHandleOverlay
            source={source}
            offset={discOffset}
            peer={hideMove ? undefined : { y: lift, offset: arrowOffset }}
            colors={colors}
            active={state.face === face}
          >
            {
              /** project 固定按下时的三维法向 */ (project) => (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={label}
                  data-resize-face={face}
                  className="size-5 touch-none cursor-grab rounded-full p-0 opacity-0 active:cursor-grabbing"
                  onPointerDown={
                    /** event 由圆盘独占 */ (event) => begin(event, face, project(event), 'resize')
                  }
                />
              )
            }
          </AxisHandleOverlay>
        )}
        {/* 顶部平移箭头使用独立的投影原点和遮挡检测 */}
        {!hideMove && state.action !== 'resize' && (
          <group position={[0, lift, 0]}>
            <AxisHandleOverlay
              source={source}
              offset={arrowOffset}
              peer={moveOnly ? undefined : { y: -lift, offset: discOffset }}
              colors={colors}
              active={state.face === face}
              arrow
            >
              {
                /** project 固定箭头所在高度的三维轴 */ (project) => (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={moveLabel}
                    data-move-face={face}
                    className="size-5 touch-none cursor-grab rounded-full p-0 opacity-0 active:cursor-grabbing"
                    onPointerDown={
                      /** event 由箭头独占 */ (event) => begin(event, face, project(event), 'move')
                    }
                  />
                )
              }
            </AxisHandleOverlay>
          </group>
        )}
      </group>
    )
  }

  return (
    <>
      {plan ? (
        <g transform={`translate(${center.join(' ')}) rotate(${(angle * 180) / Math.PI})`}>
          {!moveOnly && midpoint()}
          {handle('A')}
          {handle('B')}
        </g>
      ) : (
        <group position={[center[0], height, center[1]]} rotation={[0, -angle, 0]}>
          {handle('A')}
          {handle('B')}
        </group>
      )}
      {(editableEndpoints ? editableEndpoints.start : !moveOnly) && endpoint('start')}
      {(editableEndpoints ? editableEndpoints.end : !moveOnly) && endpoint('end')}
    </>
  )
}
