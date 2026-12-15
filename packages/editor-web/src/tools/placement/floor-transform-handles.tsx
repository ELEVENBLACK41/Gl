/** 为平面角点和三维侧面显示旋转手柄，共用捕获和草稿 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { getAxisAlignedBounds, getVolumeCorners, overlapsFloorVolumes } from '@gl/core'
import { Button } from '@gl/ui-web/components/button'
import {
  PlanOverlay,
  type PlanPoint,
  type PlanReference,
  planToWorld,
  usePlanPointerDrag,
  type useViewer2D,
} from '@gl/viewer-web'
import { type PointerEvent as ReactPointerEvent, type RefCallback, useMemo, useRef } from 'react'
import { DoubleSide, type Group, Shape } from 'three'
import { useStore } from 'zustand'
import type { useToolSession } from '../use-tool-session'
import type { FloorMoveTarget } from './floor-node-move'

export type FloorHandles = ReturnType<typeof useToolSession>['handleInput'] & {
  captured: boolean
  target: FloorMoveTarget
  start: (cancel: () => void, rotationStart: PlanPoint, free: boolean) => void
}

type Project = (pointer: Pick<PointerEvent, 'clientX' | 'clientY'>) => PlanPoint | null

/* 三维浮层的 DOM 可能晚于首帧挂载，保留最近一次投影并在挂载时同步 */
function createArrowHit() {
  let element: HTMLButtonElement | null = null
  const style = { width: '', height: '', rotate: '' }
  return {
    /* button 是当前箭头独立的命中按钮 */
    attach(button: HTMLButtonElement | null) {
      element = button
      if (button) Object.assign(button.style, style)
    },
    /* tx、ty 是投影后的切向跨度，span 是正视宽度 */
    update(tx: number, ty: number, span: number) {
      style.width = `${Math.max(28, Math.hypot(tx, ty) + 10)}px`
      style.height = `${Math.max(28, span * 0.45)}px`
      style.rotate = `${Math.atan2(ty, tx)}rad`
      if (element) Object.assign(element.style, style)
    },
  }
}

/* handles 提供同一会话的变换入口，view 标记输入来源，project 从当前视口取楼层局部点 */
function HandleButtons({
  handles,
  view,
  project,
  tilt,
  hit,
}: {
  handles: FloorHandles
  view: '2d' | '3d'
  project: Project
  tilt: number
  hit?: RefCallback<HTMLButtonElement>
}) {
  const { target, preview, start, update, confirm, cancel } = handles
  const capture = usePlanPointerDrag(target.node.id)
  const [x, , z] = target.node.position

  /* event 提供初始射线和 Alt 状态，旋转期间锁定指针 */
  function begin(event: ReactPointerEvent<HTMLButtonElement>) {
    if (preview.getState().draft) return
    const point = project(event)
    if (!point || (point[0] === x && point[1] === z)) return
    event.stopPropagation()
    event.preventDefault()
    capture(event.nativeEvent, event.currentTarget, {
      point,
      minMovePixels: 3,
      projectPointer: project,
      /* release 用于失焦、切层和取消 */
      onStart: (release) => start(release, point, event.altKey),
      /* next 为本次拖动的楼层落点 */
      onMove: (next) => update(next, view),
      /* final 为空表示未超过拖动阈值或手势中断 */
      onEnd: (final) => (final ? confirm(final, view) : cancel()),
    })
  }

  return (
    /* 弧形双箭头，命中区独立于装饰圆环 */
    <Button
      ref={hit}
      type="button"
      title="旋转 · 按住 Alt 自由旋转"
      aria-label={view === '3d' ? '侧面旋转手柄' : '旋转手柄'}
      variant="ghost"
      size="icon"
      onPointerDown={begin}
      className="absolute left-0 top-0 size-7 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab text-[var(--editor-alignment-line)] hover:bg-transparent hover:text-[var(--editor-alignment-label-bg)] active:cursor-grabbing [&_svg]:size-auto"
    >
      {/* 俯视图使用纤细弧形箭头，三维视口仅保留透明命中区 */}
      {view === '2d' && (
        <svg
          style={{ transform: `rotate(${tilt}rad)` }}
          width="20"
          height="12"
          viewBox="0 0 20 12"
          aria-hidden="true"
          fill="currentColor"
        >
          <path d="M1 1 6 3 4 4 Q10 9 16 4 L14 3 19 1 18 6 17 5 Q10 11 3 5 L2 6Z" />
        </svg>
      )}
    </Button>
  )
}

/* 单位宽度的弧形双箭头，沿厚度方向挤出后侧视仍可辨认 */
const extrusion = { depth: 0.11, bevelEnabled: false }
const arrow = new Shape()
arrow.moveTo(-0.5, -0.18)
arrow.lineTo(-0.24, -0.1)
arrow.lineTo(-0.33, -0.035)
arrow.quadraticCurveTo(0, 0.15, 0.33, -0.035)
arrow.lineTo(0.24, -0.1)
arrow.lineTo(0.5, -0.18)
arrow.lineTo(0.46, 0.1)
arrow.lineTo(0.39, 0.045)
arrow.quadraticCurveTo(0, 0.28, -0.39, 0.045)
arrow.lineTo(-0.46, 0.1)
arrow.closePath()

/* corners 是相对旋转原点的屏幕方向坐标，返回最下角或齐平底边的中点 */
function handlePosition(corners: PlanPoint[]) {
  const low = Math.max(...corners.map(/* z 是屏幕向下的分量 */ ([, z]) => z))
  const edge = corners.filter(/* z 与最下点齐平时共同定位 */ ([, z]) => low - z < 1e-6)
  const x = edge.reduce(/* sum 累加底边端点横坐标 */ (sum, [px]) => sum + px, 0) / edge.length
  return [x, low] as const
}

/* 辅助图形不接收射线，拖动只由侧面手柄发起 */
function skipGuidePick() {}

/* 与环带共用单位圆，低视角下用细线补足不足一个像素的部分 */
const ringPoints = new Float32Array(128 * 3)
for (let i = 0; i < 128; i++) {
  const angle = (i * Math.PI) / 64
  ringPoints[i * 3] = Math.cos(angle)
  ringPoints[i * 3 + 1] = Math.sin(angle)
}

/* radius 是水平环半径，start 和 sweep 为局部起始方位与有向转角，color 取自视口主题 */
function RotationGuide({
  radius,
  start,
  sweep,
  color,
}: {
  radius: number
  start: number
  sweep: number
  color?: string
}) {
  const span = Math.abs(sweep)
  const from = Math.min(start, start - sweep)
  const steps = Math.max(8, Math.ceil((span * 48) / Math.PI))
  const inner = radius * 0.8
  const outline = useMemo(
    /* 由圆心和内侧弧线构成扇形边界，填充和轮廓使用同一分段 */
    () => {
      const points = new Float32Array((steps + 2) * 3)
      for (let i = 0; i <= steps; i++) {
        const angle = from + (span * i) / steps
        points[(i + 1) * 3] = inner * Math.cos(angle)
        points[(i + 1) * 3 + 1] = inner * Math.sin(angle)
      }
      return points
    },
    [from, span, steps, inner],
  )
  return (
    <group rotation={[Math.PI / 2, 0, 0]}>
      {/* 环带与扇形在同一水平面，近侧、远侧和侧边厚度由透视决定 */}
      <mesh renderOrder={1001} raycast={skipGuidePick}>
        <ringGeometry args={[radius * 0.9913, radius * 1.0087, 128]} />
        <meshBasicMaterial
          color={color}
          side={DoubleSide}
          transparent
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {/* 环带侧视时保留连续轮廓 */}
      <lineLoop scale={radius} renderOrder={1001} raycast={skipGuidePick}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[ringPoints, 3]} />
        </bufferGeometry>
        <lineBasicMaterial
          color={color}
          transparent
          opacity={0.65}
          depthTest={false}
          depthWrite={false}
          toneMapped={false}
        />
      </lineLoop>
      {span > 0 && (
        <>
          {/* 仅填充本次拖动扫过的短弧 */}
          <mesh renderOrder={1002} raycast={skipGuidePick}>
            <circleGeometry args={[inner, steps, from, span]} />
            <meshBasicMaterial
              color={color}
              side={DoubleSide}
              transparent
              opacity={0.21}
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
              forceSinglePass
            />
          </mesh>
          {/* 以像素线宽描出径向边和弧边 */}
          <lineLoop renderOrder={1003} raycast={skipGuidePick}>
            <bufferGeometry key={`${from}:${span}:${inner}`}>
              <bufferAttribute attach="attributes-position" args={[outline, 3]} />
            </bufferGeometry>
            <lineBasicMaterial
              color={color}
              transparent
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
            />
          </lineLoop>
        </>
      )}
    </group>
  )
}

/* handles 提供当前选择，reference 是楼层参考，canvas 存在时使用二维投影 */
export function FloorTransformHandles({
  handles,
  reference,
  canvas,
  color,
}: {
  handles: FloorHandles
  reference: PlanReference
  color?: string
  canvas?: ReturnType<typeof useViewer2D>
}) {
  const { target, preview } = handles
  const draft = useStore(preview, /* 两侧读取同一转角 */ (state) => state.draft)
  const [x, , z] = target.node.position
  const point: PlanPoint = [x, z]
  const { volume } = target
  const bottom = 'footprint' in volume ? volume.minY : volume.position[1]
  const top = 'footprint' in volume ? volume.maxY : bottom + volume.size[1]
  const centerHeight = (bottom + top) / 2
  const rotation = draft?.rotation
  const delta = draft?.placement?.rotationDelta ?? 0
  const degrees = Math.round((Math.abs(delta) * 1800) / Math.PI) / 10
  const start = rotation ? Math.atan2(rotation.start[1] - z, rotation.start[0] - x) : 0
  const sweep = delta
  const end = start - sweep
  const arc = `M0 0 L${Math.cos(start)} ${Math.sin(start)} A1 1 0 ${Math.abs(sweep) > Math.PI ? 1 : 0} ${sweep < 0 ? 1 : 0} ${Math.cos(end)} ${Math.sin(end)} Z`
  const sideHit = useMemo(createArrowHit, [])
  const sideArrow = useRef<Group>(null)
  const heading = canvas?.pose.heading ?? 0
  /* 环半径按实际占地到旋转原点的最远距离计算，缩小时保留可读范围 */
  const extent =
    'footprint' in volume
      ? volume.footprint.outer.reduce(
          /* max 为已遍历的最大半径，px、pz 为楼层角点 */
          (max, [px, pz]) => Math.max(max, Math.hypot(px - x, pz - z)),
          0,
        )
      : Math.hypot(volume.position[0] - x, volume.position[2] - z) +
        Math.hypot(volume.size[0], volume.size[2]) / 2
  /* 两侧外环在原尺寸上留出 15% 间距，标签位于内弧与外环之间 */
  const expansion = 1.15
  const guideRadius = extent * 0.94 * expansion
  const radius = Math.max(38, (canvas?.pixelsPerMeter ?? 0) * extent) * expansion
  const mid = start - sweep / 2
  const labelRatio = 0.93
  const angleLabel = (
    <svg width="62" height="20" className="pointer-events-none">
      <text
        x="31"
        y="10"
        data-rotation-angle={degrees}
        textAnchor="middle"
        dominantBaseline="central"
        className="fill-[var(--editor-alignment-label-fg)] stroke-foreground text-xs font-bold tabular-nums"
        strokeWidth={3}
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        {degrees}°
      </text>
    </svg>
  )
  const guide = canvas && rotation && (
    <svg
      width="2"
      height="2"
      data-rotation-guide=""
      className="pointer-events-none absolute -left-px -top-px overflow-visible text-[var(--editor-alignment-line)]"
      aria-hidden="true"
    >
      <g transform="translate(1 1)">
        <g
          transform={`rotate(${(heading * 180) / Math.PI}) scale(${radius})`}
          stroke="currentColor"
          fill="none"
        >
          <circle r="1" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {sweep !== 0 && (
            <path
              transform="scale(0.8)"
              d={arc}
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
              fill="currentColor"
              fillOpacity=".2"
            />
          )}
        </g>
      </g>
    </svg>
  )

  /* project 将屏幕点转换为楼层点，tilt 控制平面箭头的朝向 */
  function content(project: Project, tilt = 0) {
    return (
      <div className="relative size-0">
        {/* 双视口共用的旋转捕获入口 */}
        <HandleButtons
          handles={handles}
          tilt={tilt}
          hit={canvas ? undefined : sideHit.attach}
          view={canvas ? '2d' : '3d'}
          project={project}
        />
      </div>
    )
  }

  const corners =
    'footprint' in volume ? volume.footprint.outer : getVolumeCorners(getAxisAlignedBounds(volume))
  const yaw = Number(target.node.rotation)
  /* angle 指定平面内的顺时针旋转，将占地转换到屏幕或构件局部坐标 */
  function offsets(angle: number): PlanPoint[] {
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    return corners.map(
      /* px、pz 为楼层内角点，先抵消旋转原点 */
      ([px, pz]) => [(px - x) * cos - (pz - z) * sin, (px - x) * sin + (pz - z) * cos],
    )
  }

  if (canvas) {
    const [worldX, , worldZ] = planToWorld(reference, point)
    const anchor = canvas.overlayPosition([worldX, worldZ])
    const cx = (Number.parseFloat(anchor.left) * canvas.size.width) / 100
    const cy = (Number.parseFloat(anchor.top) * canvas.size.height) / 100
    const projected = offsets(heading - delta)
    const { pixelsPerMeter, size } = canvas
    /* 用统一的单位高度比较平面轮廓与取景范围，避免薄构件受高度接触容差影响 */
    if (
      !rotation &&
      !overlapsFloorVolumes(
        getAxisAlignedBounds({ footprint: { outer: corners }, minY: 0, maxY: 1 }),
        getAxisAlignedBounds({
          position: [canvas.pose.center[0], 0, canvas.pose.center[1]],
          size: [size.width / pixelsPerMeter, 1, size.height / pixelsPerMeter],
          rotation: heading,
        }),
      )
    )
      return null
    const [dx, dz] = handlePosition(projected)
    const angle = Math.atan2(-dx, dz)
    const distance = Math.max(radius + 14, Math.hypot(dx, dz) * canvas.pixelsPerMeter + 19)
    const left = Math.max(
      15 - cx,
      Math.min(canvas.size.width - 15 - cx, -Math.sin(angle) * distance),
    )
    const top = Math.max(
      18 - cy,
      Math.min(canvas.size.height - 18 - cy, Math.cos(angle) * distance),
    )
    return (
      <div className="absolute z-10" style={anchor}>
        {guide}
        {rotation && (
          /* 平移弧线中点，保持与三维相同的水平文字和描边 */
          <div
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            style={{
              left: Math.max(
                24 - cx,
                Math.min(size.width - cx - 24, Math.cos(mid + heading) * radius * labelRatio),
              ),
              top: Math.max(
                10 - cy,
                Math.min(size.height - cy - 10, Math.sin(mid + heading) * radius * labelRatio),
              ),
            }}
          >
            {angleLabel}
          </div>
        )}
        <div className="absolute" style={{ left, top }}>
          {content(canvas.projectToFloor, angle)}
        </div>
      </div>
    )
  }

  /* 让浮层默认抬高量落在构件中面，所有采样使用同一平面，避免边缘采样回退到楼层 */
  const middle: PlanReference = {
    rotation: reference.rotation,
    origin: [reference.origin[0], reference.origin[1] + centerHeight - 0.025, reference.origin[2]],
  }
  const local = offsets(yaw)
  const xs = local.map(/* px 为局部横坐标 */ ([px]) => px)
  const zs = local.map(/* pz 为局部深度 */ ([, pz]) => pz)
  const right = Math.max(...xs)
  const front = Math.max(...zs)
  const width = right - Math.min(...xs)
  const depth = front - Math.min(...zs)
  const size = Math.min(width, depth) * 0.18
  const bearing = yaw + delta
  /* 侧面箭头与拾取浮层共享构件中部的同一局部锚点 */
  function spatialArrow() {
    const dx = Math.max(right + size * 0.96, guideRadius + size * 0.18)
    const dz = front - depth / 2
    const anchor: PlanPoint = [
      x + dx * Math.cos(bearing) + dz * Math.sin(bearing),
      z - dx * Math.sin(bearing) + dz * Math.cos(bearing),
    ]
    return (
      <>
        {/* 水平实体箭头随构件和楼层一起旋转 */}
        <group
          ref={sideArrow}
          position={planToWorld(reference, anchor, centerHeight)}
          rotation={[0, reference.rotation + bearing + Math.PI / 2, 0]}
          scale={size}
        >
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.055, 0.32]} renderOrder={1000}>
            <extrudeGeometry args={[arrow, extrusion]} />
            <meshBasicMaterial
              color={color}
              depthTest={false}
              depthWrite={false}
              transparent
              toneMapped={false}
            />
          </mesh>
        </group>
        {/* 以相同高度投射抓取点，保留比可见箭头更宽的命中区 */}
        <PlanOverlay
          reference={middle}
          point={anchor}
          interactive
          screenPosition={
            /* project 量出楼层单位轴的屏幕跨度，同步实体尺寸与向外偏移后的命中中心 */ (
              project,
            ) => {
              const [ax, az] = anchor
              const [cx, cy] = project(anchor)
              const px = project([ax + 1, az])
              const pz = project([ax, az + 1])
              const ppm = Math.max(1, Math.hypot(px[0] - cx, pz[0] - cx))
              const scale = Math.max(20, Math.min(80, ppm * size)) / ppm
              sideArrow.current?.scale.setScalar(scale)
              const angle = bearing + Math.PI / 2
              /* 按箭头切向的投影长度和方向扩展透明按钮，放大后两端仍可抓取 */
              const tx = scale * (Math.cos(angle) * (px[0] - cx) - Math.sin(angle) * (pz[0] - cx))
              const ty = scale * (Math.cos(angle) * (px[1] - cy) - Math.sin(angle) * (pz[1] - cy))
              sideHit.update(tx, ty, ppm * scale)
              return project([
                ax + Math.sin(angle) * scale * 0.32,
                az + Math.cos(angle) * scale * 0.32,
              ])
            }
          }
        >
          {/* project 从箭头所在的水平面取点 */}
          {(project) => content(project)}
        </PlanOverlay>
      </>
    )
  }
  /* 环略超出方形侧边，角度落在内弧和外环之间，保持字形面向相机 */
  const label: PlanPoint = [
    x + Math.cos(mid) * guideRadius * labelRatio,
    z + Math.sin(mid) * guideRadius * labelRatio,
  ]
  return (
    <>
      {spatialArrow()}
      {rotation && (
        <>
          <group
            position={planToWorld(reference, point, centerHeight)}
            rotation={[0, reference.rotation, 0]}
          >
            {/* 构件中面的三维旋转辅助环和扇形 */}
            <RotationGuide radius={guideRadius} start={start} sweep={sweep} color={color} />
          </group>
          {/* 角度按扫过的大小显示，转向由扇形表达 */}
          <PlanOverlay reference={middle} point={label}>
            {angleLabel}
          </PlanOverlay>
        </>
      )}
    </>
  )
}
