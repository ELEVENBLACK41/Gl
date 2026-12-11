/** 绘制活动段的楼层双轴、最近轴角弧和终点垂线 */
/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */

import { measureNearestAxisAngle, measurePlanSegment } from '@gl/core'
import type { PlanPoint } from '@gl/viewer-web'

const halfSpan = 1000

/* 辅助线由工具绘制，射线继续交给工作面 */
function skipRaycast() {}

/* start、end 为有效活动段的两端，length 为米制长度；弧线与读数共用同一圆心和角平分线 */
export function getDrawingAxisAngle(start: PlanPoint, end: PlanPoint, length: number) {
  const { axis, sweep } = measureNearestAxisAngle(start, end)
  const radius = Math.min(length / 2, Math.max(0.36, Math.min(0.82, length * 0.22)))
  const middle = axis + sweep / 2
  const anchor: PlanPoint = [
    start[0] + (radius + 0.16) * Math.cos(middle),
    start[1] + (radius + 0.16) * Math.sin(middle),
  ]
  /* 短弧位于同一象限，起点与两端投影的极值包住整个扇区，供两侧标签避让 */
  const ex = radius * Math.cos(axis + sweep)
  const ez = radius * Math.sin(axis + sweep)
  const ax = radius * Math.cos(axis)
  const az = radius * Math.sin(axis)
  const x = start[0] + (Math.abs(ax) > Math.abs(ex) ? ax : ex)
  const z = start[1] + (Math.abs(az) > Math.abs(ez) ? az : ez)
  const bounds: PlanPoint[] = sweep ? [start, [x, start[1]], [x, z], [start[0], z]] : [start]
  return {
    start,
    axis,
    sweep,
    radius,
    anchor,
    bounds,
    text: `${Math.round((Math.abs(sweep) * 180) / Math.PI)}°`,
  }
}

/* angle 提供楼层局部圆弧，plan 选择二维绘制，color 沿用当前辅助线主题色 */
export function DrawingAngleArc({
  angle,
  plan,
  color,
}: {
  angle: ReturnType<typeof getDrawingAxisAngle>
  plan: boolean
  color: string
}) {
  const {
    start: [x, z],
    radius,
    axis,
    sweep,
  } = angle
  if (!sweep) return null
  if (plan) {
    const end = axis + sweep
    const path = `M ${x + radius * Math.cos(axis)} ${z + radius * Math.sin(axis)} A ${radius} ${radius} 0 0 ${sweep > 0 ? 1 : 0} ${x + radius * Math.cos(end)} ${z + radius * Math.sin(end)}`
    return (
      <path
        d={path}
        stroke={color}
        fill="none"
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
        aria-hidden="true"
      />
    )
  }
  /* 绕 X 轴负转 90° 使圆环正面朝上，圆环局部角度与楼层 XZ 角度互为相反数 */
  return (
    <mesh position={[x, 0.05, z]} rotation-x={-Math.PI / 2} raycast={skipRaycast}>
      <ringGeometry
        args={[
          Math.max(0, radius - 0.015),
          radius + 0.015,
          24,
          1,
          -Math.max(axis, axis + sweep),
          Math.abs(sweep),
        ]}
      />
      <meshBasicMaterial color={color} depthWrite={false} />
    </mesh>
  )
}

/* start 是已确认起点，end 是可选的有效候选，view 选择绘制方式，color 来自宿主辅助线配色 */
export function DrawingGuides({
  start,
  end,
  view,
  color,
}: {
  start: PlanPoint
  end?: PlanPoint
  view: '2d' | '3d'
  color: string
}) {
  const lines: { center: PlanPoint; direction: PlanPoint }[] = [
    { center: start, direction: [1, 0] },
    { center: start, direction: [0, 1] },
  ]
  const segment = end && measurePlanSegment(start, end)
  if (end && segment) lines.push({ center: end, direction: segment.normal })

  return lines.map(
    /* center 与单位方向 direction 使用楼层局部坐标，index 区分两条固定轴和可选垂线 */
    ({ center: [x, z], direction: [dx, dz] }, index) =>
      view === '2d' ? (
        <line
          key={index}
          x1={x - dx * halfSpan}
          y1={z - dz * halfSpan}
          x2={x + dx * halfSpan}
          y2={z + dz * halfSpan}
          stroke={color}
          strokeOpacity={0.6}
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
          aria-hidden="true"
        />
      ) : (
        <mesh
          key={index}
          position={[x, 0.026, z]}
          rotation-y={-Math.atan2(dz, dx)}
          scale={[2 * halfSpan, 0.004, 0.035]}
          raycast={skipRaycast}
        >
          <boxGeometry />
          <meshBasicMaterial color={color} transparent opacity={0.6} depthWrite={false} />
        </mesh>
      ),
  )
}
