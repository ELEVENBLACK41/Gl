/** 从正式墙带派生选中斜线、端点和三维竖向虚线，所有标记均不参与拾取 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon } from '@gl/core'
import type {} from '@react-three/fiber'
import { useId } from 'react'
import { getWallGeometry } from './geometry.js'
import type { WallFootprint } from './joins.js'
import { buildWallRing } from './plan.js'
import type { WallNode } from './schema.js'
import { getWallCurveFootprint, type WallCurveFootprint } from './wall-curve.js'
import type { getWallIndependence } from './wall-junctions.js'
import { measureWallFaces, type WallFaceSpan } from './wall-measurements.js'

/** wall 提供正式尺寸，footprint 提供接角轮廓，connectedWallIds 用于排除只处理了部分接点的量测 */
export function getWallSelection(
  wall: WallNode,
  footprint?: FloorPlanPolygon,
  connectedWallIds: readonly string[] = [],
) {
  const band = wall.curveOffset
    ? (footprint && 'curve' in footprint ? footprint as WallCurveFootprint : getWallCurveFootprint(wall))
    : undefined
  if (wall.curveOffset && !band) return
  const curve = band?.curve
  const geometry = curve?.chord ?? getWallGeometry(wall)
  if (!geometry) return
  const center = curve?.midpoint ?? geometry.center
  const polygon: WallFootprint = band ?? footprint ?? {
    outer: buildWallRing(wall.start, wall.end, geometry),
  }
  const { outer, holes, sideEdges } = polygon
  /* 正弓高时 A 面靠近圆心，反向时互换，面长沿各自的同心圆弧量取 */
  const arc = curve?.arc
  const ends = polygon.arcBand?.ends
  /** inner 指定量取内圆还是外圆，接角后两侧的实际扫角不同 */
  function faceLength(inner: boolean) {
    const key = inner ? 'inner' : 'outer'
    const angle = ends ? ends[0][key] + ends[1][key] : arc!.angle
    return (inner ? arc!.innerRadius : arc!.outerRadius) * angle
  }
  const arcFaces = arc && [
    { label: 'A', length: faceLength(arc.sign > 0) },
    { label: 'B', length: faceLength(arc.sign < 0) },
  ]
  const complete = connectedWallIds.every(
    /** id 必须出现在实际接角中 */ (id) => polygon.joinedWallIds?.has(id),
  )
  const { sideA, sideB } = complete && !curve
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
  const sides = new Set(curve ? [] : sideEdges ?? [0, 2])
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
    curve,
    arcFaces,
    chordCenter: geometry.center,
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

/* 尺寸线、文字和刻度使用楼层米制坐标，由外层 SVG 一次缩放 */
const dimensionGap = 0.54

/** segment 保存实际量测段，heading 保持文字正向，edge 和 gap 为墙边距离与标注间距 */
function dimension(
  segment: Selection['faces'][number],
  heading: number,
  edge = 0,
  gap = dimensionGap,
) {
  const { center, angle, length, label, outward } = segment
  const flip = Math.cos(angle + heading) < 0
  const degrees = (angle * 180) / Math.PI + (flip ? 180 : 0)
  const side = flip ? -outward : outward
  const offset = edge + gap
  const half = length / 2
  return (
    <g
      key={label}
      data-wall-dimension={label}
      transform={`translate(${center.join(' ')}) rotate(${degrees})`}
      strokeWidth={0.013}
      fill="none"
    >
      <path d={`M${-half} ${side * offset}H${half}`} />
      {[-half, half].map(
        /** x 为量测两端的局部坐标，延长线从墙面外侧开始 */
        (x) => (
          <path
            key={x}
            d={`M${x} ${side * (edge + 0.075)}V${side * (offset + 0.08)}M${x - 0.065} ${side * offset + 0.065}l0.13 -0.13`}
          />
        ),
      )}
      {/* 字号按厘米书写，避免浏览器对亚像素字号取整，读数跟随图纸缩放 */}
      <text
        transform={`translate(0 ${side * (offset + 0.15)}) scale(0.01)`}
        dominantBaseline="central"
        textAnchor="middle"
        fill="var(--editor-wall-dimension)"
        stroke="var(--background)"
        strokeWidth={3.5}
        paintOrder="stroke"
        textRendering="geometricPrecision"
        fontSize={20}
        fontWeight={500}
      >
        {label && `${label} `}
        {length.toFixed(2)} m
      </text>
    </g>
  )
}

/** selection 提供选中轮廓，relation 标记连接端，heading 保持文字正向，invalid 提示非法候选，bending 标记中点拖动，cutting 由切割工具接管读数 */
export function WallPlanSelection({
  selection,
  relation,
  heading,
  invalid,
  bending,
  cutting,
}: {
  selection: Selection
  relation: ReturnType<typeof getWallIndependence>
  heading: number
  invalid?: boolean
  bending?: boolean
  cutting?: boolean
}) {
  const id = useId()
  const spacing = 0.14
  const { wall, path, angle, length, center } = selection
  const degrees = (angle * 180) / Math.PI

  /** 分段密集时错开相邻标注，避免两段长度叠在同一行 */
  function faceDimensions() {
    let previousStation = -Infinity
    let previousSide = 0
    let row = 0
    return selection.faces.map(
      /** face 的标签位置按原墙方向量取，不随视口移动换侧 */
      (face) => {
        const station =
          (face.center[0] - center[0]) * Math.cos(angle) +
          (face.center[1] - center[1]) * Math.sin(angle)
        row = face.outward === previousSide && station - previousStation < 1.1 ? row + 1 : 0
        previousStation = station
        previousSide = face.outward
        return dimension(face, heading, 0, dimensionGap + row * 0.32)
      },
    )
  }
  return (
    <g
      pointerEvents="none"
      data-wall-selection={wall.id}
      stroke={invalid ? 'var(--editor-site-invalid)' : 'var(--editor-node-selection)'}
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
          <path d={`M${spacing / 2} 0V${spacing}`} strokeWidth={0.02} />
        </pattern>
      </defs>
      <path d={path} fill={`url(#${id})`} fillRule="evenodd" strokeWidth={0.03} />
      {(['start', 'end'] as const).map(
        /** end 按有向墙轴区分起终点，蓝色表示已连接，橙色表示自由端 */
        (end) => (
          <circle
            key={end}
            cx={wall[end][0]}
            cy={wall[end][1]}
            r={0.05}
            fill={
              relation[`${end}Connected`]
                ? 'var(--editor-node-selection)'
                : 'var(--editor-wall-endpoint)'
            }
            stroke="var(--background)"
            strokeWidth={0.02}
          />
        ),
      )}
      {/* 弯曲时固定弦端，弓高线从弦中点连到实际弧中点 */}
      {bending ? (
        <g data-wall-curve-guide={wall.id} strokeWidth={0.018} fill="none">
          <path d={`M${wall.start}L${wall.end}`} strokeDasharray="0.09 0.065" />
          <path d={`M${selection.chordCenter}L${center}`} />
          <text
            transform={`translate(${center.join(' ')}) rotate(${-heading * 180 / Math.PI}) translate(0 -0.34) scale(0.01)`}
            textAnchor="middle"
            fill={invalid ? 'var(--editor-site-invalid)' : 'var(--editor-wall-dimension)'}
            stroke="var(--background)"
            strokeWidth={3.5}
            paintOrder="stroke"
            fontSize={20}
            fontWeight={500}
          >
            弓高 {(wall.curveOffset ?? 0).toFixed(3)} m
          </text>
        </g>
      ) : cutting || selection.curve ? null : selection.joined
        ? faceDimensions()
        : dimension(
            {
              center,
              angle,
              length,
              outward: 1,
              label: relation.connected ? '中心线' : '',
            },
            heading,
            wall.thickness / 2,
          )}
    </g>
  )
}

/** 竖向标记只提供视觉反馈，射线继续命中真实墙面 */
function skipRaycast() {}

/** selection 的端棱与墙体共用楼层变换，color 来自主题，bending 时标记弧中点竖线 */
export function WallSceneSelection({
  selection,
  color,
  bending,
}: {
  selection: Selection
  color: string
  bending?: boolean
}) {
  const { positions, distances, center, wall } = selection
  if (selection.curve && !bending) return null
  if (bending)
    return (
      <group position={[center[0], 0, center[1]]}>
        {/* 弧中点从墙脚到墙顶的引导线 */}
        <lineSegments raycast={skipRaycast} renderOrder={2}>
          <bufferGeometry>
            <bufferAttribute
              attach="attributes-position"
              args={[new Float32Array([0, 0, 0, 0, wall.height, 0]), 3]}
            />
          </bufferGeometry>
          <lineBasicMaterial color={color} depthTest={false} depthWrite={false} toneMapped={false} />
        </lineSegments>
        {/* 墙脚活动点不参与实体拾取 */}
        <mesh raycast={skipRaycast} renderOrder={3}>
          <sphereGeometry args={[0.07, 16, 12]} />
          <meshBasicMaterial color={color} depthTest={false} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
    )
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
