/** 用同一组沿墙距离绘制平面切线、三维切面和分段长度 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type {} from '@react-three/fiber'
import type { ReactNode } from 'react'
import { getWallGeometry } from './geometry.js'
import type { WallNode } from './schema.js'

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
  const { length, rotation, normal: [nx, nz] } = getWallGeometry(wall)!
  const [x, z] = wall.start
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
      <g pointerEvents="none" transform={`translate(${x} ${z}) rotate(${-rotation * 180 / Math.PI})`}>
        {cuts.map(/** d 为切线距原起点的距离 */ (d, index) => (
          <g key={index} data-wall-cut={d} transform={`translate(${d} 0)`}>
            <line y1={-half} y2={half} stroke="var(--background)" strokeWidth={6 * scale} />
            <line y1={-half} y2={half} stroke={color} strokeWidth={3 * scale} />
          </g>
        ))}
        {labels.map(/** at 定位读数，窄段错开高度 */ ({ at, size }, index) => (
          <g key={index} transform={`translate(${at} ${-half - (16 + (index && length < 150 * scale ? 24 : 0)) * scale}) scale(${scale}) rotate(${Math.cos(plan.heading - rotation) < 0 ? 180 : 0})`}>
            <rect x={count > 2 ? -49 : -33} y={-10} width={count > 2 ? 98 : 66} height={20} rx={4} fill="var(--background)" />
            <text textAnchor="middle" dominantBaseline="central" fontSize={11} fill="var(--foreground)">{format(size)}</text>
          </g>
        ))}
      </g>
    )
  }
  const width = Math.min(0.09, length / count / 3)
  return (
    <>
      <group position={[x, wall.height / 2, z]} rotation={[0, rotation, 0]}>
        {cuts.map(/** d 对应同一平面切线，底色不写深度，保留前墙遮挡 */ (d, index) => (
          <group key={index} position={[d, 0, 0]}>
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
        label?.([x + nz * at, z - nx * at], format(size), index),
      )}
    </>
  )
}
