/** 在活动绘制段的起点显示楼层双轴，在候选终点显示垂线 */
/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */

import { measurePlanSegment } from '@gl/core'
import type { PlanPoint } from '@gl/viewer-web'

const halfSpan = 1000

/* 辅助线由工具绘制，射线继续交给工作面 */
function skipRaycast() {}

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
