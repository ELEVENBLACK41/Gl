/** 用同一组沿墙距离绘制平面切线、三维切面和分段长度 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type {} from '@react-three/fiber'
import type { ReactNode } from 'react'
import type { WallNode } from './schema.js'
import { getWallCurveFrame, getWallCurveGeometry } from './wall-curve.js'

/** 切面仅作标记，确认始终拾取正式墙 */
function skipRaycast() {}

/** wall 为原件，cuts 是有向距离，color 表示合法性，outlineColor 提供三维衬色，plan 提供平面取景，label 锚定墙顶读数 */
export function WallSplitPreview({ wall, cuts, color, outlineColor, plan, label }: {
  wall: WallNode
  cuts: readonly number[]
  color: string
  outlineColor?: string
  plan?: { pixelsPerMeter: number; heading: number }
  label?: (point: FloorPlanPoint, text: string, index: number) => ReactNode
}) {
  const axis = getWallCurveGeometry(wall, wall.curveOffset)!
  const { length } = axis
  /** at 沿有向中心线量取，切面始终垂直于当地切向 */
  function pose(at: number) {
    const { point, tangent } = getWallCurveFrame(axis, at / length)!
    const angle = Math.atan2(tangent[1], tangent[0])
    return { point, angle, transform: `translate(${point}) rotate(${angle * 180 / Math.PI})` }
  }
  const markers = cuts.map(/** d 是两侧共享的米制站位 */ (d) => ({ ...pose(d), d }))
  const count = cuts.length + 1
  const first = cuts[0]!
  const labels = count === 2
    ? [{ at: first / 2, size: first }, { at: (length + first) / 2, size: length - first }]
    : [{ at: length / 2, size: length / count }]
  /** size 是单段米数，多刀只显示一个等分读数 */
  function format(size: number) {
    return `${size.toFixed(3)} m${count > 2 ? ` × ${count}` : ''}`
  }
  if (plan) {
    const scale = 1 / plan.pixelsPerMeter
    const half = wall.thickness / 2 + 6 * scale
    return (
      <g pointerEvents="none">
        {markers.map(/** transform 使用切点的楼层位置和切向 */ ({ d, transform }, index) => (
          <g key={index} data-wall-cut={d} transform={transform}>
            <line y1={-half} y2={half} stroke="var(--background)" strokeWidth={6 * scale} />
            <line y1={-half} y2={half} stroke={color} strokeWidth={3 * scale} />
          </g>
        ))}
        {labels.map(/** at 定位读数，窄段错开高度 */ ({ at, size }, index) => {
          const { transform, angle } = pose(at)
          const y = -half - (16 + (index && length < 150 * scale ? 24 : 0)) * scale
          return (
            <g key={index} transform={`${transform} translate(0 ${y}) scale(${scale}) rotate(${Math.cos(plan.heading + angle) < 0 ? 180 : 0})`}>
              <rect x={count > 2 ? -49 : -33} y={-10} width={count > 2 ? 98 : 66} height={20} rx={4} fill="var(--background)" />
              <text textAnchor="middle" dominantBaseline="central" fontSize={11} fill="var(--foreground)">{format(size)}</text>
            </g>
          )
        })}
      </g>
    )
  }
  const width = Math.min(0.09, length / count / 3)
  return (
    <>
      <group position={[0, wall.height / 2, 0]}>
        {markers.map(/** point、angle 对应同一平面切线，底色不写深度，保留前墙遮挡 */ ({ point, angle }, index) => (
          <group key={index} position={[point[0], 0, point[1]]} rotation={[0, -angle, 0]}>
            <mesh raycast={skipRaycast} renderOrder={2}>
              <boxGeometry args={[width, wall.height + 0.06, wall.thickness + 0.06]} />
              <meshBasicMaterial color={outlineColor} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh raycast={skipRaycast} renderOrder={3}>
              <boxGeometry args={[width * 0.5, wall.height + 0.06, wall.thickness + 0.06]} />
              <meshBasicMaterial color={color} depthWrite={false} toneMapped={false} />
            </mesh>
          </group>
        ))}
      </group>
      {labels.map(/** at 沿中心线取墙顶锚点，index 在移动时保持标签身份 */ ({ at, size }, index) =>
        label?.(pose(at).point, format(size), index),
      )}
    </>
  )
}
