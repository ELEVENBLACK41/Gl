/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */
// 此文件为拖动场地角点的编辑工具，提供轮廓预览、边长标注和合法性校验
import { useMemo } from "react";
import { Shape, Vector2 } from "three";

export type PlanPoint = readonly [x: number, z: number];

interface PlanSurfaceProps {
  points: readonly PlanPoint[];
  fillColor?: string;
  edgeColor: string;
}

/* 在 XZ 基准面绘制 points 围成的轮廓，fillColor 用于填充，edgeColor 用于描边 */
export function PlanSurface({
  points,
  fillColor,
  edgeColor,
}: PlanSurfaceProps) {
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
  );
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
  );

  return (
    <group>
      {fillColor && (
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <shapeGeometry args={[shape]} />
          <meshBasicMaterial color={fillColor} />
        </mesh>
      )}
      <lineLoop>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color={edgeColor} />
      </lineLoop>
    </group>
  );
}
