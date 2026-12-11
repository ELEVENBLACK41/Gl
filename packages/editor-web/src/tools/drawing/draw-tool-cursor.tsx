/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */
/**
 * 此文件为 DrawToolCursor 组件及其状态管理的实现，提供绘制工具的光标显示和网格吸附功能。
 */
import { measurePlanSegment, projectToSegmentInterior, snapAlongSegment, snapPointToGrid } from '@gl/core'
import {
  PlacementGrid,
  PlanOverlay,
  type PlanPoint,
  type PlanReference,
  type PlanScreenDistance,
} from '@gl/viewer-web'
import type { ComponentType, ReactNode } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { getNextGridStep, listenForSnappingShortcuts } from '../snapping/snapping-shortcuts'
import { DrawingGuides } from './drawing-guides'
import {
  DrawingMeasurements,
  type DrawingSegment,
  projectDrawingPoint,
} from './drawing-measurements'
import type { PolygonPointValidator } from './use-node-drawing'

const defaultStemHeight = 2.5
const badgeLift = 36

export interface DrawingBody extends DrawingSegment {
  height: number
}

export interface DrawingEndpoint {
  nodeId: string
  height: number
  point: PlanPoint
}

/* 从 candidates 中挑选 radius 像素内最近的点，投影重合时由 distance 的深度值决定前后 */
function nearestSnapPoint(candidates: readonly DrawingEndpoint[], distance: PlanScreenDistance, radius: number) {
  const tolerance = 1e-8
  let nearest = radius
  let nearestDepth = Infinity
  let target: DrawingEndpoint | null = null
  for (const candidate of candidates) {
    const { pixels, depth } = distance(candidate.point, candidate.height)
    if (pixels > radius + tolerance || pixels > nearest + tolerance) continue
    if (Math.abs(pixels - nearest) <= tolerance && depth >= nearestDepth) continue
    target = candidate
    nearest = pixels
    nearestDepth = depth
  }
  return { target, pixels: nearest }
}

/* 三角形以标记中心为固定像素坐标系原点，两个视口共用相同的中点三角形 */
const midpointTriangle = <path d="M0 -7 L7 5 L-7 5 Z" fill="currentColor" />

/* 用工具的 step 同步吸附和网格，连续移动只通知光标与活动预览 */
export function createDrawToolCursor(step: number) {
  const store = createStore<{
    point: PlanPoint | null
    step: number
    endpoint: DrawingEndpoint | null
    midpoint: DrawingEndpoint | null
    body: DrawingBody | null
  }>(
    /* 激活时使用工具默认步长 */
    () => ({ point: null, step, endpoint: null, midpoint: null, body: null }),
  )
  let rawPoint: PlanPoint | null = null

  let owner: '2d' | '3d' | null = null

  let endpoints: readonly DrawingEndpoint[] = []
  let midpoints: DrawingEndpoint[] = []
  let bodies: ReadonlyMap<string, DrawingBody> | undefined
  let first: PlanPoint | undefined
  let distance: PlanScreenDistance | undefined

  /* 从原始交点选最近的 14 像素内端点，同距时保留先遍历到的墙；未命中则沿用网格 */
  function refresh(step: number) {
    const previous = store.getState()
    let point = rawPoint && snapPointToGrid(rawPoint, step)
    let body: DrawingBody | null = null
    let bodyId: string | undefined
    let endpoint: DrawingEndpoint | null = null
    let midpoint: DrawingEndpoint | null = null
    if (distance) {
      const tolerance = 1e-8
      const nearest = nearestSnapPoint(endpoints, distance, 14)
      endpoint = nearest.target
      /* 首点按真实屏幕距离参与竞争，切换格距后仍可精确收口 */
      const closePoint = first
      const firstDistance = closePoint ? distance(closePoint).pixels : Infinity
      const closesAtFirst = closePoint && firstDistance <= nearest.pixels + tolerance &&
        (!endpoint || endpoint.point[0] !== closePoint[0] || endpoint.point[1] !== closePoint[1])
      if (closesAtFirst) {
        point = closePoint
        endpoint = null
      } else if (endpoint) point = endpoint.point
      else {
        midpoint = nearestSnapPoint(midpoints, distance, 10).target
        if (midpoint) point = midpoint.point
      }
      if (!endpoint && !midpoint && !closesAtFirst && bodies?.size && distance.pickSurface) {
        const targets = bodies
        const hit = distance.pickSurface(/* id 必须属于当前楼层的正式墙 */ (id) => targets.has(id))
        const target = hit && targets.get(hit.nodeId)
        if (hit && target) {
          const projected = projectToSegmentInterior(hit.point, target.start, target.end)
          if (projected) {
            point = snapAlongSegment(projected, target.start, target.end, step)
            if (point === target.start || point === target.end) {
              /* 沿墙档位落在端头时沿用正式端点及其方形标记 */
              endpoint = endpoints.find(
                /* candidate 与宿主墙匹配，使用精确楼层坐标 */
                (candidate) => candidate.nodeId === hit.nodeId &&
                  candidate.point[0] === point?.[0] && candidate.point[1] === point?.[1],
              ) ?? null
            } else {
              body = target
              bodyId = hit.nodeId
            }
          }
        }
      }
      /* Ctrl 沿墙取整、回首点或网格落点也可能正好落在中点，标记以最终坐标为准 */
      if (point && !endpoint && !midpoint) {
        const finalPoint = point
        /* 同坐标优先标识命中的墙；仅该墙的沿墙计算需要容纳舍入差 */
        midpoint = (bodyId && midpoints.find(
          /* candidate 来自已吸附墙的精确中点 */
          (candidate) => candidate.nodeId === bodyId &&
            Math.hypot(candidate.point[0] - finalPoint[0], candidate.point[1] - finalPoint[1]) <= 1e-9,
        )) || midpoints.find(
          /* 空白区域不按距离搜索，只有最终坐标与中点完全重合才显示三角 */
          (candidate) => candidate.point[0] === finalPoint[0] && candidate.point[1] === finalPoint[1],
        ) || null
        if (midpoint) {
          if (!closesAtFirst) point = midpoint.point
          body = null
        }
      }
    }
    if (
      previous.step === step &&
      previous.endpoint === endpoint &&
      previous.midpoint === midpoint &&
      previous.body === body &&
      previous.point?.[0] === point?.[0] &&
      previous.point?.[1] === point?.[1]
    )
      return
    store.setState({ point, step, endpoint, midpoint, body })
  }

  /* targets 为最新正式端点，closePoint 只在 Polygon 有足够顶点时提供 */
  function setTargets(
    targets: readonly DrawingEndpoint[],
    closePoint?: PlanPoint,
    wallBodies?: ReadonlyMap<string, DrawingBody>,
  ) {
    endpoints = targets
    if (bodies !== wallBodies) {
      midpoints = []
      for (const [nodeId, wall] of wallBodies ?? []) {
        const segment = measurePlanSegment(wall.start, wall.end)
        if (segment) midpoints.push({ nodeId, point: segment.center, height: wall.height })
      }
      bodies = wallBodies
    }
    first = closePoint
    refresh(store.getState().step)
  }

  /* view 指定输入来源，point 为原始楼层交点，保留它以便静止切档时重新吸附 */
  function onMove(
    point: PlanPoint | null,
    view?: '2d' | '3d',
    screenDistance?: PlanScreenDistance,
  ) {
    if (!point && !screenDistance && view && owner !== view) return
    owner = point || screenDistance ? (view ?? '3d') : null
    rawPoint = point
    distance = screenDistance
    refresh(store.getState().step)
  }

  /* 复用吸附快捷键判定，在一次更新内切换格距和落点 */
  function listenForGridStep() {
    return listenForSnappingShortcuts(
      /* key 是单独轻按后释放的修饰键 */
      (key) => {
        if (key !== 'Control') return
        const next = getNextGridStep(store.getState().step)
        refresh(next)
      },
    )
  }

  return { store, onMove, listenForGridStep, setTargets }
}

/* source 提供吸附点，reference 定位工作面，preview 提供首角、可选固定点列和预览组件 */
export function DrawToolCursor(
  props: {
    source: ReturnType<typeof createDrawToolCursor>
    endpointColor: string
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
  const { point, step, endpoint, midpoint, body } = useStore(source.store)
  const snapped = endpoint ?? midpoint ?? body
  const stemHeight = snapped?.height ?? defaultStemHeight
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
          <DrawingGuides
            start={start}
            end={point ? end : undefined}
            view={'pixelsPerMeter' in props ? '2d' : '3d'}
            color={color}
          />
        )
      }
      renderMeasurements={
        /* 预览提供有效活动段和可选邻边，移出工作面时只保留固定墙段 */
        (segment, adjacent) =>
          point && (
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
          {endpoint ? (
            <rect
              x={-5}
              y={-5}
              width={10}
              height={10}
              fill="var(--editor-snap-endpoint, var(--editor-site-selection))"
            />
          ) : midpoint ? midpointTriangle : body ? (
            <circle r={7} fill="currentColor" />
          ) : (
            <>
              <circle r="6" fill="currentColor" opacity=".25" />
              <circle r="3" fill="currentColor" />
            </>
          )}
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
          <mesh
            visible={!endpoint && !midpoint}
            renderOrder={body ? 11 : 0}
            position-y={0.012}
            rotation-x={-Math.PI / 2}
          >
            <circleGeometry args={[0.2, 32]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={body ? 0.85 : 0.25}
              depthTest={!body}
              depthWrite={false}
            />
          </mesh>
          <mesh visible={!snapped} position-y={0.016} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.06, 24]} />
            <meshBasicMaterial color={color} />
          </mesh>
          <mesh position-y={stemHeight / 2} renderOrder={snapped ? 10 : 0}>
            <cylinderGeometry
              args={[snapped ? 0.035 : 0.009, snapped ? 0.035 : 0.009, stemHeight, 8]}
            />
            <meshBasicMaterial
              color={snapped ? props.endpointColor : color}
              depthTest={!snapped}
              depthWrite={!snapped}
            />
          </mesh>
        </group>
      </group>
      {endpoint && (
        /* 方形浮层锚定真实端点，两侧方形都保持 10 像素 */
        <PlanOverlay point={point} reference={reference} lift={0}>
          <span
            aria-hidden="true"
            className="pointer-events-none block size-[10px]"
            style={{ backgroundColor: 'var(--editor-snap-endpoint, var(--editor-site-selection))' }}
          />
        </PlanOverlay>
      )}
      {midpoint && (
        /* 面向屏幕的中点三角锚定在楼层中心线，沿用绘制反馈色 */
        <PlanOverlay point={point} reference={reference} lift={0}>
          <svg width="16" height="16" viewBox="-8 -8 16 16" color={color} aria-hidden="true" pointerEvents="none">
            {midpointTriangle}
          </svg>
        </PlanOverlay>
      )}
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
