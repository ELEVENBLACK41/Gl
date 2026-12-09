/** 按楼层局部墙段绘制二维墙带与三维轻量预览 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import type {} from '@react-three/fiber'
import { useMemo } from 'react'
import { Path, Shape, Vector2 } from 'three'
import { defaultWallThickness } from './create.js'
import { getWallPreviewParts } from './draft.js'
import type { WallSegment } from './geometry.js'

/* 预览不参与楼层拾取 */
function skipRaycast() {}

/* segments 提供有向中心线，thickness 与 height 以米计，view 和 color 由宿主提供 */
export function WallPreview({
  segments,
  thickness = defaultWallThickness,
  height,
  view,
  color,
}: {
  segments: readonly WallSegment[]
  thickness?: number
  height: number
  view: '2d' | '3d'
  color: string
}) {
  const parts = getWallPreviewParts(segments, thickness)
  if (!parts.length) return null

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
