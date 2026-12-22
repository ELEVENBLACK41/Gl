/** 平面与三维共用的调厚圆点和平移箭头，坐标按楼层局部法向和按下时的视口换算 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import { Button } from '@gl/ui-web/components/button'
import { AxisHandleOverlay, type PlanPoint, usePointerDrag } from '@gl/viewer-web'
import { type PointerEvent as ReactPointerEvent, useSyncExternalStore } from 'react'
import type { FaceResize, ResizeFace } from './face-resize'

type Pointer = Pick<PointerEvent, 'clientX' | 'clientY'>
type Measure = (pointer: Pointer) => number | null

/** source 为共用手势，center、angle 确定局部轴，size 是实时厚度，height 指定三维锚点高度，plan 提供平面取景，colors 提供三维手柄颜色 */
export function FaceResizeHandles({
  source,
  center,
  angle,
  size,
  height,
  plan,
  colors,
}: {
  source: FaceResize
  center: PlanPoint
  angle: number
  size: number
  height: number
} & (
  | { plan: { heading: number; pixelsPerMeter: number }; colors?: never }
  | { colors: { dot: string; ring: string }; plan?: never }
)) {
  const capture = usePointerDrag(source)
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)

  /** event 指向独立命中区域，face 和 action 锁定侧面与操作，measure 保留初始抓取偏移 */
  function begin(
    event: ReactPointerEvent<SVGCircleElement | HTMLButtonElement>,
    face: ResizeFace,
    measure: Measure,
    action: 'resize' | 'move',
  ) {
    event.preventDefault()
    event.stopPropagation()
    const viewport = event.currentTarget.closest('[data-editor-viewport]')
    if (!viewport) return
    const { width, height } = viewport.getBoundingClientRect()
    let observer: ResizeObserver | undefined
    const accepted = capture(event.nativeEvent, event.currentTarget, {
      /** release 交给当前控制器，外部取消时释放原生捕获 */
      onStart: (release) => source.start(face, release, action),
      /** pointer 始终相对于手势起点求位移 */
      onMove: (pointer) => source.move(/** 仅测量被本帧采用的指针 */ () => measure(pointer)),
      /** pointer 为空表示取消，松手时使用冻结的投影重新测量 */
      onEnd(pointer) {
        observer?.disconnect()
        /* 松手可能早于尺寸变化通知，旧投影不能用于提交 */
        const rect = pointer && viewport.getBoundingClientRect()
        source.end(
          pointer && rect?.width === width && rect.height === height ? measure(pointer) : null,
        )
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

  /** face 只决定位置和命中身份，法向符号由构件领域处理 */
  function handle(face: ResizeFace) {
    if (state.face && state.face !== face) return null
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
      const dotOffset = Math.max(0.09, Math.abs(offset))
      const dotHit = Math.min(dotOffset, Math.max(0.09, 9 / pixelsPerMeter), 0.11)
      const arrowHit = Math.min(0.17, Math.max(0.15, 10 / pixelsPerMeter))
      /** event 冻结屏幕起点，action 选定圆点或箭头，投影始终沿 A 面法向 */
      function beginPlan(event: ReactPointerEvent<SVGCircleElement>, action: 'resize' | 'move') {
        const { clientX, clientY } = event
        const direction = angle + heading
        begin(
          event,
          face,
          /** pointer 为当前屏幕坐标，点乘旋转后的单位法向 */ (pointer) =>
            ((pointer.clientY - clientY) * Math.cos(direction) -
              (pointer.clientX - clientX) * Math.sin(direction)) /
            pixelsPerMeter,
          action,
        )
      }
      return (
        <g key={face} transform={`translate(0 ${Math.sign(offset) * dotOffset})`}>
          {state.action !== 'move' && (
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
          {state.action !== 'resize' && (
            <g transform={`scale(1 ${Math.sign(offset)}) translate(0 0.28)`} className="group">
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
        {state.action !== 'move' && (
          <AxisHandleOverlay
            source={source}
            offset={discOffset}
            peer={{ y: lift, offset: arrowOffset }}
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
        {state.action !== 'resize' && (
          <group position={[0, lift, 0]}>
            <AxisHandleOverlay
              source={source}
              offset={arrowOffset}
              peer={{ y: -lift, offset: discOffset }}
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

  return plan ? (
    <g transform={`translate(${center.join(' ')}) rotate(${(angle * 180) / Math.PI})`}>
      {handle('A')}
      {handle('B')}
    </g>
  ) : (
    <group position={[center[0], height, center[1]]} rotation={[0, -angle, 0]}>
      {handle('A')}
      {handle('B')}
    </group>
  )
}
