/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */
/**
 * 此文件为 DrawToolCursor 组件及其状态管理的实现，提供绘制工具的光标显示和网格吸附功能。
 */
import {
  measurePlanSegment,
  projectToSegmentInterior,
  snapAlongSegment,
  snapPointToGrid,
} from '@gl/core'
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
import type { DrawingCandidate } from './use-node-drawing'

const defaultStemHeight = 2.5
const badgeLift = 36

export interface DrawingBody extends DrawingSegment {
  height: number
  /** 非直线目标由构件提供真实中点和沿路径的投影 */
  path?: {
    midpoint: PlanPoint
    project: (point: PlanPoint, step?: number) => PlanPoint | null
  }
}

export interface DrawingEndpoint {
  nodeId: string
  height: number
  point: PlanPoint
}

/* 从 candidates 中挑选 radius 像素内最近的点，投影重合时由 distance 的深度值决定前后 */
function nearestSnapPoint(
  candidates: readonly DrawingEndpoint[],
  distance: PlanScreenDistance,
  radius: number,
) {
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

/* step 指定网格步长，polygon 控制多边形在落点旁的文字反馈 */
export function createDrawToolCursor(step: number, polygon = false) {
  const store = createStore<{
    point: PlanPoint | null
    candidate?: DrawingCandidate
    error: string | null
    atFirst: boolean
    step: number
    endpoint: DrawingEndpoint | null
    midpoint: DrawingEndpoint | null
    body: DrawingBody | null
  }>(
    /* 激活时使用工具默认步长 */
    () => ({
      point: null,
      error: null,
      atFirst: false,
      step,
      endpoint: null,
      midpoint: null,
      body: null,
    }),
  )
  let evaluate: ((point: PlanPoint) => DrawingCandidate) | undefined
  let rawPoint: PlanPoint | null = null

  let owner: '2d' | '3d' | null = null

  let endpoints: readonly DrawingEndpoint[] = []
  let midpoints: DrawingEndpoint[] = []
  let bodies: ReadonlyMap<string, DrawingBody> | undefined
  let second: PlanPoint | undefined
  let first: PlanPoint | undefined
  let distance: PlanScreenDistance | undefined

  /** grid 决定是否按 step 吸附，targetsChanged 时复核原落点，从原始交点选最近的 14 像素内端点，同距时保留先遍历到的墙；未命中则沿用网格 */
  function refresh(step: number, targetsChanged = false, grid = true) {
    const previous = store.getState()
    let point = rawPoint && grid ? snapPointToGrid(rawPoint, step) : rawPoint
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
      const closesAtFirst =
        closePoint &&
        firstDistance <= nearest.pixels + tolerance &&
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
          const projected = target.path
            ? target.path.project(hit.point, grid ? step : undefined)
            : projectToSegmentInterior(hit.point, target.start, target.end)
          if (projected) {
            point = grid && !target.path ? snapAlongSegment(projected, target.start, target.end, step) : projected
            if (point === target.start || point === target.end) {
              /* 沿墙档位落在端头时沿用正式端点及其方形标记 */
              endpoint =
                endpoints.find(
                  /* candidate 与宿主墙匹配，使用精确楼层坐标 */
                  (candidate) =>
                    candidate.nodeId === hit.nodeId &&
                    candidate.point[0] === point?.[0] &&
                    candidate.point[1] === point?.[1],
                ) ?? null
            } else {
              body = target
              bodyId = hit.nodeId
            }
          }
        }
      }
      /* 用楼层交点投影到首边，两个视口均以屏幕距离决定是否吸附 */
      if (!endpoint && !midpoint && !body && !closesAtFirst && first && second && rawPoint) {
        const projected = projectToSegmentInterior(rawPoint, first, second)
        if (projected && distance(projected).pixels <= 10) {
          point = snapAlongSegment(projected, first, second, step)
        }
      }
      /* Ctrl 沿墙取整、回首点或网格落点也可能正好落在中点，标记以最终坐标为准 */
      if (point && !endpoint && !midpoint) {
        const finalPoint = point
        /* 同坐标优先标识命中的墙；仅该墙的沿墙计算需要容纳舍入差 */
        midpoint =
          (bodyId &&
            midpoints.find(
              /* candidate 来自已吸附墙的精确中点 */
              (candidate) =>
                candidate.nodeId === bodyId &&
                Math.hypot(
                  candidate.point[0] - finalPoint[0],
                  candidate.point[1] - finalPoint[1],
                ) <= 1e-9,
            )) ||
          midpoints.find(
            /* 空白区域不按距离搜索，只有最终坐标与中点完全重合才显示三角 */
            (candidate) =>
              candidate.point[0] === finalPoint[0] && candidate.point[1] === finalPoint[1],
          ) ||
          null
        if (midpoint) {
          if (!closesAtFirst) point = midpoint.point
          body = null
        }
      }
    }
    /* 网格与磁吸都可能命中首点，按最终落点统一标记 */
    const atFirst = Boolean(first && point && first[0] === point[0] && first[1] === point[1])
    if (
      !targetsChanged &&
      previous.atFirst === atFirst &&
      previous.step === step &&
      previous.endpoint === endpoint &&
      previous.midpoint === midpoint &&
      previous.body === body &&
      previous.point?.[0] === point?.[0] &&
      previous.point?.[1] === point?.[1]
    )
      return
    const candidate = point ? evaluate?.(point) : undefined
    store.setState({ point, step, endpoint, midpoint, body, atFirst, candidate, error: null })
  }

  /* targets 为最新正式端点，closePoint 与 secondPoint 定义可供闭合的草稿首边，evaluatePoint 提供当前点列的判定 */
  function setTargets(
    targets: readonly DrawingEndpoint[],
    closePoint?: PlanPoint,
    wallBodies?: ReadonlyMap<string, DrawingBody>,
    secondPoint?: PlanPoint,
    evaluatePoint?: (point: PlanPoint) => DrawingCandidate,
  ) {
    endpoints = targets
    if (bodies !== wallBodies) {
      midpoints = []
      for (const [nodeId, wall] of wallBodies ?? []) {
        const point = wall.path?.midpoint ?? measurePlanSegment(wall.start, wall.end)?.center
        if (point) midpoints.push({ nodeId, point, height: wall.height })
      }
      bodies = wallBodies
    }
    second = secondPoint
    first = closePoint
    evaluate = evaluatePoint
    refresh(store.getState().step, true)
  }

  /** view 指定输入来源，point 为原始楼层交点，screenDistance 提供拾取，snapping 沿用端点工具的档位 */
  function onMove(
    point: PlanPoint | null,
    view?: '2d' | '3d',
    screenDistance?: PlanScreenDistance,
    snapping?: { step: number; grid: boolean },
  ) {
    if (!point && !screenDistance && view && owner !== view) return
    owner = point || screenDistance ? (view ?? '3d') : null
    rawPoint = point
    distance = screenDistance
    refresh(snapping?.step ?? store.getState().step, false, snapping?.grid)
  }

  /* 格距和落点同步切换，onEscape 交由绘制工具决定取消取点或退出 */
  function listenForGridStep(onEscape: () => void) {
    return listenForSnappingShortcuts(
      /* key 是单独轻按后释放的修饰键 */
      (key) => {
        if (key !== 'Control') return
        const next = getNextGridStep(store.getState().step)
        refresh(next)
      },
      onEscape,
    )
  }

  return { polygon, store, onMove, listenForGridStep, setTargets }
}

/** snapOnly 在楼层组内只显示接墙提示，source 提供吸附点，reference 定位工作面，preview 提供首角、可选固定点列和预览组件 */
export function DrawToolCursor(
  props: {
    source: ReturnType<typeof createDrawToolCursor>
    endpointColor: string
    snapOnly?: boolean
    icon: ReactNode
    color: string
    preview?: {
      first: PlanPoint
      vertices?: readonly PlanPoint[]
      height: number
      Preview: ComponentType<{
        first: PlanPoint
        vertices?: readonly PlanPoint[]
        candidate?: DrawingCandidate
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
  const { source, icon, color, preview, snapOnly } = props
  const { point, step, endpoint, midpoint, body, atFirst, error, candidate } = useStore(
    source.store,
  )
  const target = endpoint ?? midpoint ?? body
  const isEndpoint = Boolean(endpoint || (atFirst && !midpoint))
  let badge: PlanPoint = [0, -badgeLift]
  if (point && 'pixelsPerMeter' in props) {
    const [screenX, screenY] = projectDrawingPoint(point, props)
    /* 靠近边缘时把徽标留在画布内，落点始终使用原吸附坐标 */
    const badgeX = Math.max(18, Math.min(props.width - 18, screenX)) - screenX
    badge = [badgeX, screenY < 54 ? badgeLift : -badgeLift]
  }
  const opposite = point ?? preview?.vertices?.at(-1) ?? preview?.first
  const splitClose = candidate?.kind === 'split-close'
  const snapped = Boolean(target || atFirst || splitClose)
  const stemHeight =
    target?.height ?? (splitClose ? preview?.height : undefined) ?? defaultStemHeight
  /* 无效的两点草稿收回到首点，保留起点辅助轴；多边形仍显示已取边 */
  const blocked = !source.polygon && candidate?.kind === 'invalid'
  const draft = preview && opposite && (
    /* 两侧使用相同的首角和实时吸附点，预览与光标共享楼层坐标 */
    <preview.Preview
      first={preview.first}
      vertices={preview.vertices}
      candidate={candidate}
      height={preview.height}
      opposite={blocked ? preview.first : opposite}
      view={'pixelsPerMeter' in props ? '2d' : '3d'}
      color={color}
      renderGuides={
        /* start 为当前活动段起点，end 由画法校验；移出工作面后只保留起点轴 */
        (start, end) => (
          /* 同一楼层坐标下的绘制辅助线 */
          <DrawingGuides
            start={start}
            end={point && !blocked ? end : undefined}
            view={'pixelsPerMeter' in props ? '2d' : '3d'}
            color={color}
          />
        )
      }
      renderMeasurements={
        /* 预览提供有效活动段和可选邻边，移出工作面时只保留固定墙段 */
        (segment, adjacent) =>
          point &&
          !blocked && (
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
  const label = isEndpoint
    ? 'Endpoint'
    : midpoint
      ? 'Midpoint'
      : body || splitClose
        ? 'On wall'
        : 'Grid'
  const labelColor = isEndpoint ? props.endpointColor : 'var(--editor-alignment-label-bg)'
  const labelStyle = {
    backgroundColor: labelColor,
    color: isEndpoint ? 'var(--background)' : 'var(--editor-alignment-label-fg)',
  }
  const last = preview?.vertices?.at(-1) ?? preview?.first
  /* 光标停在刚确认的角点时保留命中标签，重复点击的错误由确认入口提供 */
  const hovered = last?.[0] === x && last?.[1] === z ? undefined : candidate
  const detail =
    error ??
    (hovered?.kind === 'invalid'
      ? hovered.reason
      : hovered?.kind === 'append'
        ? hovered.warning
        : splitClose
          ? '点击闭合'
          : null)
  const caption = detail ? `${label} · ${detail}` : label
  /* 以紧凑字号估算标签宽度，为边缘落点留出文字空间 */
  const tagWidth = label.length * 7 + (detail ? (detail.length + 2) * 10 : 0) + 8
  /* sx 为落点屏幕横坐标，width 限定标签在当前视口内可用的空间 */
  function labelOffset(sx: number, width: number) {
    if (sx + tagWidth + 8 <= width || sx > width) return 8
    return Math.max(-sx, -tagWidth - 8)
  }
  const tag = (snapOnly || source.polygon || detail) && (
    <span
      className="pointer-events-none inline-block whitespace-nowrap rounded-sm px-1 py-0.5 text-[10px] leading-none font-bold"
      style={labelStyle}
    >
      {caption}
    </span>
  )
  if ('pixelsPerMeter' in props) {
    const [badgeX, badgeY] = badge
    const [sx, sy] = projectDrawingPoint(point, props)
    const nearEdge = Math.min(sx, sy, props.width - sx, props.height - sy) < tagWidth + 12
    /* 把文字角度收在可读的半圈内，沿远离徽标的方向展开 */
    const angle = nearEdge
      ? 0
      : Math.atan2(Math.sin(2 * props.heading), Math.cos(2 * props.heading)) / 2
    const below = badgeY < 0
    const extendsLeft = Math.sin(angle) * (below ? 1 : -1) < 0
    const tagX = nearEdge ? labelOffset(sx, props.width) : extendsLeft ? -tagWidth : 0
    const tagY = below ? 0 : -18
    const anchorY = nearEdge
      ? Math.max(-sy - tagY, Math.min(props.height - sy - tagY - 18, below ? 10 : -10))
      : below
        ? 10
        : -10
    return (
      <>
        {draft}
        <g
          pointerEvents="none"
          aria-hidden="true"
          color={color}
          transform={`translate(${x} ${z}) rotate(${(-props.heading * 180) / Math.PI}) scale(${1 / props.pixelsPerMeter})`}
        >
          {isEndpoint ? (
            <rect
              x={-5}
              y={-5}
              width={10}
              height={10}
              fill="var(--editor-snap-endpoint, var(--editor-site-selection))"
            />
          ) : midpoint ? (
            midpointTriangle
          ) : body || splitClose ? (
            <circle r={7} fill="currentColor" />
          ) : (
            <>
              <circle r="6" fill="currentColor" opacity=".25" />
              <circle r="3" fill="currentColor" />
            </>
          )}
          {tag && (
            /* 标签保持屏幕字号，沿平面坐标轴随视图转向 */
            <g
              transform={`translate(${nearEdge ? 0 : 8} ${anchorY}) rotate(${(angle * 180) / Math.PI})`}
            >
              <foreignObject
                x={tagX}
                y={tagY}
                width={1}
                height={1}
                overflow="visible"
                className="leading-none"
              >
                {tag}
              </foreignObject>
            </g>
          )}
          {!snapOnly && (
            <>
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
            </>
          )}
        </g>
      </>
    )
  }
  const { reference, gridColor } = props
  const [ox, oy, oz] = reference.origin
  return (
    <>
      <group
        position={snapOnly ? undefined : reference.origin}
        rotation={[0, snapOnly ? 0 : reference.rotation, 0]}
      >
        {draft}
        {/* 共享局部渐隐网格 */}
        {!snapOnly && <PlacementGrid position={[x, 0, z]} step={step} color={gridColor} />}
        <group position={[x, 0, z]}>
          <mesh
            visible={!isEndpoint && !midpoint}
            renderOrder={body || splitClose ? 11 : 0}
            position-y={0.012}
            rotation-x={-Math.PI / 2}
          >
            <circleGeometry args={[0.2, 32]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={body || splitClose ? 0.85 : 0.25}
              depthTest={!body && !splitClose}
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
      {tag && (
        /* 屏幕浮层锚定工作面实际落点 */
        <PlanOverlay
          point={point}
          reference={reference}
          lift={0}
          screenPosition={
            /* project 投影墙脚，靠近 size 边缘时把浮层移向视口内侧 */
            (project, size) => {
              const [sx, sy] = project(point)
              return [sx + labelOffset(sx, size.width), sy + (sy + 26 > size.height ? -24 : 8)]
            }
          }
        >
          <span className="pointer-events-none absolute top-0 left-0 leading-none">{tag}</span>
        </PlanOverlay>
      )}
      {isEndpoint && (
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
          <svg
            width="16"
            height="16"
            viewBox="-8 -8 16 16"
            color={color}
            aria-hidden="true"
            pointerEvents="none"
          >
            {midpointTriangle}
          </svg>
        </PlanOverlay>
      )}
      {/* 徽标在引线上端再抬高 36 像素，俯视时以短线保留落点与徽标的间隔 */}
      {!snapOnly && (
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
      )}
    </>
  )
}
