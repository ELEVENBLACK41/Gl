/** 从正式墙带派生选中斜线、端点和三维竖向虚线，所有标记均不参与拾取 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon } from '@gl/core'
import type {} from '@react-three/fiber'
import { useId } from 'react'
import { getWallGeometry } from './geometry.js'
import type { WallFootprint } from './joins.js'
import { buildWallRing } from './plan.js'
import type { WallNode } from './schema.js'
import type { getWallIndependence } from './wall-junctions.js'
import { measureWallFaces, type WallFaceSpan } from './wall-measurements.js'

/** wall 提供正式尺寸，footprint 提供接角轮廓，connectedWallIds 用于排除只处理了部分接点的量测 */
export function getWallSelection(
  wall: WallNode,
  footprint?: FloorPlanPolygon,
  connectedWallIds: readonly string[] = [],
) {
  const geometry = getWallGeometry(wall)
  if (!geometry) return
  const { center } = geometry
  const polygon: WallFootprint = footprint ?? {
    outer: buildWallRing(wall.start, wall.end, geometry),
  }
  const { outer, holes, sideEdges } = polygon
  const complete = connectedWallIds.every(
    /** id 必须出现在实际接角中 */ (id) => polygon.joinedWallIds?.has(id),
  )
  const { sideA, sideB } = complete
    ? measureWallFaces(geometry.normal, polygon)
    : { sideA: [], sideB: [] }
  /** spans 已按原墙方向排列，face 与三维材质一致，编号不随相机翻转 */
  function describeFace(spans: WallFaceSpan[], face: 'A' | 'B') {
    return spans.map(
      /** 每个连续面的中心与方向由实际起点 start 和终点 end 决定 */
      ({ start, end, length }, index) => {
        const dx = end[0] - start[0]
        const dz = end[1] - start[1]
        return {
          label: spans.length > 1 ? `${face}${index + 1}` : face,
          length,
          center: [start[0] + dx / 2, start[1] + dz / 2] as const,
          angle: Math.atan2(dz, dx),
          outward: face === 'A' ? 1 : -1,
        }
      },
    )
  }
  const path = [outer, ...(holes ?? [])]
    .map(/** ring 与正式墙带共用楼层局部坐标 */ (ring) => `M${ring.join('L')}Z`)
    .join(' ')
  const sides = new Set(sideEdges ?? [0, 2])
  const positions: number[] = []
  const distances: number[] = []
  for (const index of sides) {
    const next = (index + 1) % outer.length
    const [x, z] = outer[index]!
    const [endX, endZ] = outer[next]!
    const length = Math.hypot(endX - x, endZ - z)
    if (!length) continue
    /* 沿侧边内收，避开实线轮廓，向外偏移 1 mm 避免墙面与虚线争用深度 */
    const dx = (endX - x) / length
    const dz = (endZ - z) / length
    const inset = Math.min(0.16, length / 4)
    /** distance 从当前侧边起点量起，相邻两段共用的墙身接点不画线 */
    function addGuide(distance: number) {
      const px = x - center[0] + distance * dx + dz * 0.001
      const pz = z - center[1] + distance * dz - dx * 0.001
      positions.push(px, 0, pz, px, wall.height, pz)
      distances.push(0, wall.height)
    }
    if (!sides.has((index + outer.length - 1) % outer.length)) addGuide(inset)
    if (!sides.has(next)) addGuide(length - inset)
  }
  return {
    wall,
    normal: geometry.normal,
    length: geometry.length,
    sideA,
    sideB,
    faces: [...describeFace(sideA, 'A'), ...describeFace(sideB, 'B')],
    joined: complete && !!sideEdges,
    center,
    angle: -geometry.rotation,
    path,
    positions: new Float32Array(positions),
    distances: new Float32Array(distances),
  }
}

type Selection = NonNullable<ReturnType<typeof getWallSelection>>

/** segment 保存实际量测段，heading 保持文字正向，pixelsPerMeter 固定屏幕间距，edge 是中心线到墙边的像素距离，gap 为标注间距 */
function dimension(
  segment: Selection['faces'][number],
  heading: number,
  pixelsPerMeter: number,
  edge = 0,
  gap = 32,
) {
  const { center, angle, length, label, outward } = segment
  const flip = Math.cos(angle + heading) < 0
  const degrees = (angle * 180) / Math.PI + (flip ? 180 : 0)
  const side = flip ? -outward : outward
  const offset = edge + gap
  const half = (length * pixelsPerMeter) / 2
  return (
    <g
      key={label}
      data-wall-dimension={label}
      transform={`translate(${center.join(' ')}) rotate(${degrees}) scale(${1 / pixelsPerMeter})`}
      strokeWidth={1}
      fill="none"
    >
      <path d={`M${-half} ${side * offset}H${half}`} />
      {[-half, half].map(
        /** x 为实际量测端点的投影位置，延长线和斜刻度保留固定像素长度 */
        (x) => (
          <path
            key={x}
            d={`M${x} ${side * (edge + 5)}V${side * (offset + 8)}M${x - 6} ${side * offset + 6}l12 -12`}
          />
        ),
      )}
      <text
        x={0}
        y={side * (offset - 11)}
        dominantBaseline="central"
        textAnchor="middle"
        fill="var(--editor-wall-dimension)"
        stroke="var(--background)"
        strokeWidth={3}
        paintOrder="stroke"
        fontSize={12}
        fontWeight={600}
      >
        {label && `${label} `}
        {length.toFixed(2)} m
      </text>
    </g>
  )
}

/** selection 提供选中轮廓，relation 标记连接端，pixelsPerMeter 固定标注比例，heading 和 viewport 用于正向排字与边缘避让，invalid 提示非法候选 */
export function WallPlanSelection({
  selection,
  relation,
  pixelsPerMeter,
  heading,
  viewport,
  invalid,
}: {
  selection: Selection
  relation: ReturnType<typeof getWallIndependence>
  pixelsPerMeter: number
  heading: number
  viewport: { center: readonly [number, number]; width: number; height: number }
  invalid?: boolean
}) {
  const id = useId()
  const spacing = 10 / pixelsPerMeter
  const { wall, path, angle, length, center } = selection
  const degrees = (angle * 180) / Math.PI
  const flip = Math.cos(angle + heading) < 0
  const edge = (wall.thickness * pixelsPerMeter) / 2
  const offset = edge + 32
  /* 沿屏幕法向试放标注，默认放下侧，靠近边缘时把整条尺寸线翻到另一侧 */
  const [x, y] = viewport.center
  const direction = angle + heading + (flip ? Math.PI : 0)
  const nx = -Math.sin(direction)
  const ny = Math.cos(direction)
  const marginX = 8 + Math.abs(ny) * 24
  const marginY = 8 + Math.abs(nx) * 24
  /** side 为屏幕墙轴的两侧，station 为标注中心沿轴的位置，distance 是距轴的像素距离 */
  function clearance(side: number, station = 0, distance = offset) {
    const sx = x + station * ny + side * nx * distance
    const sy = y - station * nx + side * ny * distance
    return Math.min(
      Math.min(sx, viewport.width - sx) - marginX,
      Math.min(sy, viewport.height - sy) - marginY,
    )
  }
  const below = clearance(1)
  const side = below < 0 && clearance(-1) > below ? -1 : 1

  /** 分段密集时错开相邻标注，避免两段长度叠在同一行 */
  function faceDimensions() {
    let previousStation = -Infinity
    let previousSide = 0
    let row = 0
    return selection.faces.map(
      /** face 的标签位置沿原墙方向投影到屏幕像素 */
      (face) => {
        const station =
          ((face.center[0] - center[0]) * Math.cos(angle) +
            (face.center[1] - center[1]) * Math.sin(angle)) *
          pixelsPerMeter
        row = face.outward === previousSide && station - previousStation < 72 ? row + 1 : 0
        previousStation = station
        previousSide = face.outward
        const outward = flip ? -face.outward : face.outward
        const along = flip ? -station : station
        const gap = 32 + row * 20
        /* 贴边时跨过墙厚另起一行，保留原墙面编号和真实端点 */
        const room = clearance(outward, along, gap + edge)
        if (room < 0 && clearance(-outward, along, gap + edge + 28) > room) {
          return dimension(
            { ...face, outward: -face.outward },
            heading,
            pixelsPerMeter,
            0,
            gap + 2 * edge + 28,
          )
        }
        return dimension(face, heading, pixelsPerMeter, 0, gap)
      },
    )
  }
  return (
    <g
      pointerEvents="none"
      data-wall-selection={wall.id}
      stroke={invalid ? 'var(--editor-site-invalid)' : 'var(--editor-wall-plan-selection)'}
    >
      <defs>
        <pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width={spacing}
          height={spacing}
          patternTransform={`rotate(${degrees - 45})`}
        >
          <rect width={spacing} height={spacing} fill="var(--background)" stroke="none" />
          <path d={`M${spacing / 2} 0V${spacing}`} strokeWidth={2 / pixelsPerMeter} />
        </pattern>
      </defs>
      <path
        d={path}
        fill={`url(#${id})`}
        fillRule="evenodd"
        strokeWidth={3}
        vectorEffect="non-scaling-stroke"
      />
      {(['start', 'end'] as const).map(
        /** end 按有向墙轴区分起终点，蓝色表示已连接，橙色表示自由端 */
        (end) => (
          <circle
            key={end}
            cx={wall[end][0]}
            cy={wall[end][1]}
            r={4 / pixelsPerMeter}
            fill={
              relation[`${end}Connected`]
                ? 'var(--editor-wall-plan-selection)'
                : 'var(--editor-wall-endpoint)'
            }
            stroke="var(--background)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        ),
      )}
      {/* 接角墙逐面标注，独立墙只标一条；未生成接角时明确提示中心线 */}
      {selection.joined
        ? faceDimensions()
        : dimension(
            {
              center,
              angle,
              length,
              outward: flip ? -side : side,
              label: relation.connected ? '中心线' : '',
            },
            heading,
            pixelsPerMeter,
            edge,
          )}
    </g>
  )
}

/** 竖向标记只提供视觉反馈，射线继续命中真实墙面 */
function skipRaycast() {}

/** selection 的端棱与墙体共用楼层变换，color 来自当前主题的选中色 */
export function WallSceneSelection({ selection, color }: { selection: Selection; color: string }) {
  const { positions, distances, center } = selection
  return (
    <lineSegments position={[center[0], 0, center[1]]} raycast={skipRaycast} renderOrder={1}>
      {/* 端棱按成对顶点绘制，避免相邻端点之间连线 */}
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-lineDistance" args={[distances, 1]} />
      </bufferGeometry>
      {/* 深度测试保留前墙遮挡，不写入深度或改变墙面材质 */}
      <lineDashedMaterial
        color={color}
        dashSize={0.14}
        gapSize={0.09}
        depthWrite={false}
        toneMapped={false}
      />
    </lineSegments>
  )
}
