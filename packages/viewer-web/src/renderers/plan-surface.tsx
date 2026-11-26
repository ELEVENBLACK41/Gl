/* 最后修改时间：2026-11-26；Edit By 性感蟑螂-Sliye */
// 此文件为拖动场地角点的编辑工具，提供轮廓预览、边长标注和合法性校验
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
        // receiveShadow 让地面投影落在场地内侧
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <shapeGeometry args={[shape]} />
          {/* 场地填面承接正式构件的投影 */}
          <meshLambertMaterial color={fillColor} />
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
