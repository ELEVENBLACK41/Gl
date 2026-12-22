/** 平面与三维共用的对称调节圆点，坐标按楼层局部法向和按下时的视口换算 */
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

  /** event 指向独立命中区域，face 固定抓取侧，measure 保留初始抓取偏移 */
  function begin(
    event: ReactPointerEvent<SVGCircleElement | HTMLButtonElement>,
    face: ResizeFace,
    measure: Measure,
  ) {
    event.preventDefault()
    event.stopPropagation()
    const viewport = event.currentTarget.closest('[data-editor-viewport]')
    if (!viewport) return
    const { width, height } = viewport.getBoundingClientRect()
    let observer: ResizeObserver | undefined
    const accepted = capture(event.nativeEvent, event.currentTarget, {
      /** release 交给当前控制器，外部取消时释放原生捕获 */
      onStart: (release) => source.start(face, release),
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
    const color = state.reason
      ? 'var(--editor-site-invalid)'
      : state.face === face
        ? 'var(--editor-resize-ring)'
        : 'var(--editor-resize-dot)'
    if (plan) {
      const { heading, pixelsPerMeter } = plan
      const distance = Math.sign(offset) * Math.max(Math.abs(offset), 10 / pixelsPerMeter)
      return (
        <g
          key={face}
          transform={`translate(0 ${distance}) scale(${1 / pixelsPerMeter})`}
          className="group"
        >
          <circle
            r={5}
            fill={color}
            stroke="var(--background)"
            strokeWidth={2}
            pointerEvents="none"
            className="group-hover:[r:6px]"
          />
          <circle
            r={10}
            aria-label={label}
            data-resize-face={face}
            fill="transparent"
            className="touch-none cursor-grab active:cursor-grabbing"
            onPointerDown={
              /** event 的坐标与平面投影在本次手势中保持不变 */ (event) => {
                const { clientX, clientY } = event
                const direction = angle + heading
                begin(
                  event,
                  face,
                  /** pointer 为屏幕坐标，点乘旋转后的单位法向 */ (pointer) =>
                    ((pointer.clientY - clientY) * Math.cos(direction) -
                      (pointer.clientX - clientX) * Math.sin(direction)) /
                    pixelsPerMeter,
                )
              }
            }
          >
            <title>{label}</title>
          </circle>
        </g>
      )
    }
    return (
      /** 真实圆盘随侧面朝向，透明按钮仅用于捕获指针 */
      <AxisHandleOverlay
        key={face}
        source={source}
        offset={offset}
        colors={colors}
        active={state.face === face}
      >
        {
          /** project 固定本次三维相机和局部轴 */ (project) => (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={label}
              data-resize-face={face}
              className="flex size-5 touch-none cursor-grab rounded-full p-0 opacity-0 active:cursor-grabbing"
              onPointerDown={
                /** event 由 DOM 手柄独占，不触发场景选中 */ (event) =>
                  begin(event, face, project(event))
              }
            />
          )
        }
      </AxisHandleOverlay>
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
