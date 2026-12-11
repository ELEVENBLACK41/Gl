/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */
/**
 * 此文件为 DrawToolCursor 组件及其状态管理的实现，提供绘制工具的光标显示和网格吸附功能。
 */
import { snapPointToGrid } from '@gl/core'
import { PlacementGrid, PlanOverlay, type PlanPoint, type PlanReference } from '@gl/viewer-web'
import type { ComponentType, ReactNode } from 'react'
import type { PolygonPointValidator } from './use-node-drawing'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { getNextGridStep, listenForSnappingShortcuts } from '../snapping/snapping-shortcuts'
import { DrawingMeasurements, type DrawingSegment, projectDrawingPoint } from './drawing-measurements'
import { DrawingGuides } from './drawing-guides'

const stemHeight = 2.5
const badgeLift = 36

/* 用工具的 step 同步吸附和网格，连续移动只通知光标与活动预览 */
export function createDrawToolCursor(step: number) {
  const store = createStore<{ point: PlanPoint | null; step: number }>(
    /* 激活时使用工具默认步长 */
    () => ({ point: null, step }),
  )
  let rawPoint: PlanPoint | null = null

  let owner: '2d' | '3d' | null = null

  /* view 指定输入来源，point 为原始楼层交点，保留它以便静止切档时重新吸附 */
  function onMove(point: PlanPoint | null, view?: '2d' | '3d') {
    if (!point && view && owner !== view) return
    owner = point ? (view ?? '3d') : null
    rawPoint = point
    const previous = store.getState()
    const snapped = point && snapPointToGrid(point, previous.step)
    if (previous.point?.[0] === snapped?.[0] && previous.point?.[1] === snapped?.[1]) return
    store.setState({ point: snapped })
  }

  /* 复用吸附快捷键判定，在一次更新内切换格距和落点 */
  function listenForGridStep() {
    return listenForSnappingShortcuts(
      /* key 是单独轻按后释放的修饰键 */
      (key) => {
        if (key !== 'Control') return
        const next = getNextGridStep(store.getState().step)
        store.setState({ step: next, point: rawPoint && snapPointToGrid(rawPoint, next) })
      },
    )
  }

  return { store, onMove, listenForGridStep }
}

/* source 提供吸附点，reference 定位工作面，preview 提供首角、可选固定点列和预览组件 */
export function DrawToolCursor(
  props: {
    source: ReturnType<typeof createDrawToolCursor>
    icon: ReactNode
    color: string
    preview?: {
      first: PlanPoint
      vertices?: readonly PlanPoint[]
      validatePolygonPoint?: PolygonPointValidator
      height: number
      Preview: ComponentType<{
        first: PlanPoint
        vertices?: readonly PlanPoint[]
        validatePolygonPoint?: PolygonPointValidator
        height: number
        opposite: PlanPoint
        view: '2d' | '3d'
        color: string
        renderMeasurements?: (segment: DrawingSegment, adjacent?: DrawingSegment) => ReactNode
        renderGuides?: (start: PlanPoint, end?: PlanPoint) => ReactNode
      }>
    }
  } & (
    | { reference: PlanReference; gridColor: string }
    | { pixelsPerMeter: number; heading: number; center: PlanPoint; width: number; height: number }
  ),
) {
  const { source, icon, color, preview } = props
  const { point, step } = useStore(source.store)
  let badge: PlanPoint = [0, -badgeLift]
  if (point && 'pixelsPerMeter' in props) {
    const [screenX, screenY] = projectDrawingPoint(point, props)
    /* 靠近边缘时把徽标留在画布内，落点始终使用原吸附坐标 */
    const badgeX = Math.max(18, Math.min(props.width - 18, screenX)) - screenX
    badge = [badgeX, screenY < 54 ? badgeLift : -badgeLift]
  }
  const opposite = point ?? preview?.vertices?.at(-1) ?? preview?.first
  const draft = preview && opposite && (
    /* 两侧使用相同的首角和实时吸附点，预览与光标共享楼层坐标 */
    <preview.Preview
      first={preview.first}
      vertices={preview.vertices}
      validatePolygonPoint={preview.validatePolygonPoint}
      height={preview.height}
      opposite={opposite}
      view={'pixelsPerMeter' in props ? '2d' : '3d'}
      color={color}
      renderGuides={
        /* start 为当前活动段起点，end 由画法校验；移出工作面后只保留起点轴 */
        (start, end) => (
          /* 同一楼层坐标下的绘制辅助线 */
          <DrawingGuides start={start} end={point ? end : undefined}
            view={'pixelsPerMeter' in props ? '2d' : '3d'} color={color} />
        )
      }
      renderMeasurements={
        /* 预览提供有效活动段和可选邻边，移出工作面时只保留固定墙段 */
        (segment, adjacent) => point && (
          /* 两侧从同一组楼层中心线派生尺寸 */
          <DrawingMeasurements
            color={color}
            segment={segment}
            adjacent={adjacent}
            view={props}
            wallHeight={preview.height}
            vertices={preview.vertices}
            cursor={point}
            badge={badge}
            stemHeight={stemHeight}
          />
        )
      }
    />
  )
  if (!point) {
    if (!draft || 'pixelsPerMeter' in props) return draft ?? null
    return (
      <group position={props.reference.origin} rotation={[0, props.reference.rotation, 0]}>
        {draft}
      </group>
    )
  }
  const [x, z] = point
  if ('pixelsPerMeter' in props) {
    const [badgeX, badgeY] = badge
    return (
      <>
        {draft}
        <g
          pointerEvents="none"
          aria-hidden="true"
          color={color}
          transform={`translate(${x} ${z}) rotate(${(-props.heading * 180) / Math.PI}) scale(${1 / props.pixelsPerMeter})`}
        >
          <circle r="6" fill="currentColor" opacity=".25" />
          <circle r="3" fill="currentColor" />
          <path d={`M0 0 L${badgeX} ${badgeY}`} stroke="currentColor" />
          <rect
            x={badgeX - 18}
            y={badgeY - 18}
            width="36"
            height="36"
            rx="10"
            className="fill-foreground"
          />
          <g transform={`translate(${badgeX - 9} ${badgeY - 9})`}>{icon}</g>
        </g>
      </>
    )
  }
  const { reference, gridColor } = props
  const [ox, oy, oz] = reference.origin
  return (
    <>
      <group position={reference.origin} rotation={[0, reference.rotation, 0]}>
        {draft}
        {/* 共享局部渐隐网格 */}
        <PlacementGrid position={[x, 0, z]} step={step} color={gridColor} />
        <group position={[x, 0, z]}>
          <mesh position-y={0.012} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.2, 32]} />
            <meshBasicMaterial color={color} transparent opacity={0.25} depthWrite={false} />
          </mesh>
          <mesh position-y={0.016} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.06, 24]} />
            <meshBasicMaterial color={color} />
          </mesh>
          <mesh position-y={stemHeight / 2}>
            <cylinderGeometry args={[0.009, 0.009, stemHeight, 8]} />
            <meshBasicMaterial color={color} />
          </mesh>
        </group>
      </group>
      {/* 徽标在引线上端再抬高 36 像素，俯视时以短线保留落点与徽标的间隔 */}
      <PlanOverlay
        point={point}
        reference={{ origin: [ox, oy + stemHeight, oz], rotation: reference.rotation }}
      >
        <span
          className="pointer-events-none relative flex size-[36px] -translate-y-[36px] items-center justify-center rounded-xl bg-foreground shadow-md after:absolute after:top-full after:h-[18px] after:w-px after:bg-current"
          style={{ color }}
          aria-hidden="true"
        >
          {icon}
        </span>
      </PlanOverlay>
    </>
  )
}
