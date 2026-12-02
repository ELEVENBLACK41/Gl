/**
 * 绘制场地范围的填色与轮廓
 * 最后修改时间：2026-12-02；Edit By 性感蟑螂-Sliye
 */
import { useMemo } from 'react'
import { Shape, Vector2 } from 'three'
import type { PlanPoint, PlanReference } from '../canvas/plan-reference'

interface PlanSurfaceProps {
  points: readonly PlanPoint[]
  reference?: PlanReference
  fillColor?: string
  edgeColor: string
}

/* 在 reference 的 XZ 平面绘制 points 围成的轮廓，fillColor 填充，edgeColor 描边 */
export function PlanSurface({ points, reference, fillColor, edgeColor }: PlanSurfaceProps) {
  const shape = useMemo(
    /* 将 points 从 XZ 坐标换到 Shape 使用的 XY 坐标 */
    () =>
      new Shape(
        points.map(
          /* 以 x 和反向 z 构造待旋转到地面的平面顶点 */
          ([x, z]) => new Vector2(x, -z),
        ),
      ),
    [points],
  )
  const positions = useMemo(
    /* 稍微抬高轮廓，避免和同一平面的填色、网格互相遮挡 */
    () =>
      new Float32Array(
        points.flatMap(
          /* 用 [x, y, z] 表示每个轮廓顶点 */
          ([x, z]) => [x, 0.012, z],
        ),
      ),
    [points],
  )

  return (
    <group
      position={reference ? [...reference.origin] : undefined}
      rotation={reference ? [0, reference.rotation, 0] : undefined}
    >
      {fillColor && (
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <shapeGeometry args={[shape]} />
          {/* 半透明场地填面随光照明暗变化，并接收构件投影 */}
          <meshLambertMaterial color={fillColor} transparent opacity={0.45} depthWrite={false} />
        </mesh>
      )}
      <lineLoop>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={edgeColor} depthWrite={false} />
      </lineLoop>
    </group>
  )
}
