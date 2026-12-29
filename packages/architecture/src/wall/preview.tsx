/** 按楼层局部墙段绘制二维墙带与三维轻量预览 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type {} from '@react-three/fiber'
import { useMemo } from 'react'
import { Path, Shape, Vector2 } from 'three'
import { defaultWallThickness } from './create.js'
import { getWallPreviewParts } from './draft.js'
import type { WallSegment } from './geometry.js'

/* 预览不参与楼层拾取 */
function skipRaycast() {}

/** segments 提供有向中心线，outlines 是接入后的实算轮廓，thickness 与 height 以米计，view 和 color 由宿主提供 */
export function WallPreview({
  segments,
  outlines,
  thickness = defaultWallThickness,
  height,
  view,
  color,
}: {
  segments: readonly WallSegment[]
  outlines?: readonly (readonly FloorPlanPoint[])[]
  thickness?: number
  height: number
  view: '2d' | '3d'
  color: string
}) {
  const parts = outlines ? [] : getWallPreviewParts(segments, thickness)
  if (!outlines && !parts.length) return null

  if (view === '2d') {
    const centerline = segments
      .map(
        /* start 和 end 保留取点原位，接角仅调整墙带 */
        ({ start, end }) => `M${start}L${end}`,
      )
      .join(' ')
    return (
      <g pointerEvents="none" aria-hidden="true" fill={color}>
        <g opacity={0.35}>
          {outlines?.map(/** outer 为分段后单面新墙的楼层轮廓 */ (outer, index) => (
            <path key={index} data-wall-join-preview="" d={`M${outer.join('L')}Z`} />
          ))}
          {parts.map(
            /* 墙带与空腔均绕局部中心旋转，SVG 正角与三维绕 Y 轴方向相反 */
            ({ center, rotation, length, depth, opening }, index) => (
              <path
                key={index}
                transform={`translate(${center}) rotate(${(-rotation * 180) / Math.PI})`}
                d={rectanglePath(length, depth) + (opening ? rectanglePath(...opening) : '')}
                fillRule="evenodd"
              />
            ),
          )}
        </g>
        <path
          d={centerline}
          fill="none"
          stroke={color}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      </g>
    )
  }

  return (
    <group>
      {outlines?.map(/** outer 与平面预览复用同一组接角坐标 */ (outer, index) => {
        const [x, z] = outer[0]!
        const shape = new Shape(outer.map(/** 转为局部坐标，保留远坐标精度 */ ([u, v]) => new Vector2(u - x, z - v)))
        return (
          <mesh key={index} position={[x, 0, z]} rotation={[-Math.PI / 2, 0, 0]} raycast={skipRaycast}>
            {/* 按支墙的折线端盖拉伸，预览不写深度 */}
            <extrudeGeometry args={[shape, { depth: height, bevelEnabled: false }]} />
            <meshLambertMaterial color={color} transparent opacity={0.4} depthTest={false} depthWrite={false} />
          </mesh>
        )
      })}
      {parts.map(
        /* part 提供楼层局部位置和拼接后的实体尺寸 */
        (part, index) => (
          <mesh
            key={index}
            position={[part.center[0], part.opening ? 0 : height / 2, part.center[1]]}
            rotation={[-Math.PI / 2, part.rotation, 0, 'YXZ']}
            scale={[part.length, part.depth, height]}
            raycast={skipRaycast}
          >
            {/* 开放墙段缩放单位盒，带空腔的闭环只绘制外壳 */}
            {part.opening ? (
              <WallShellGeometry
                x={part.opening[0] / (2 * part.length)}
                y={part.opening[1] / (2 * part.depth)}
              />
            ) : (
              <boxGeometry />
            )}
            <meshLambertMaterial
              color={color}
              transparent
              opacity={0.4}
              depthTest={false}
              depthWrite={false}
            />
          </mesh>
        ),
      )}
    </group>
  )
}

/* length 与 depth 指定平面矩形的局部长深，路径以原点为中心 */
function rectanglePath(length: number, depth: number) {
  return `M${-length / 2} ${-depth / 2}h${length}v${depth}h${-length}Z`
}

/* x、y 为单位外壳内环的半宽和半深，位置、旋转和尺寸交给父级变换 */
function WallShellGeometry({ x, y }: { x: number; y: number }) {
  const outline = useMemo(
    /* 仅在内环比例变化时更新轮廓 */
    () => {
      const shape = new Shape([
        new Vector2(-0.5, -0.5),
        new Vector2(-0.5, 0.5),
        new Vector2(0.5, 0.5),
        new Vector2(0.5, -0.5),
      ])
      shape.holes.push(
        new Path([new Vector2(-x, -y), new Vector2(x, -y), new Vector2(x, y), new Vector2(-x, y)]),
      )
      return shape
    },
    [x, y],
  )
  return <extrudeGeometry args={[outline, extrusion]} />
}

const extrusion = { depth: 1, bevelEnabled: false }
