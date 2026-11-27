/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { WallNodeSchema } from '@gl/architecture/schema'
import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'

/* 让预览墙体退出射线拾取 */
function skipRaycast() {}

/* 根据 node 的中心线在楼层局部坐标绘制直墙，preview 表示半透明的工具预览 */
export function WallRenderer({
  node,
  preview = false,
}: {
  node: Readonly<BaseNode>
  preview?: boolean
}) {
  const { id, start, end, height, thickness } = WallNodeSchema.parse(node)
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)
  /* 与平面轮廓保持一致，跳过长度溢出或半厚度下溢的墙 */
  if (!Number.isFinite(length) || thickness / 2 === 0) return null

  return (
    /* 长轴沿局部 X，绕 Y 负向旋转使其对齐 XZ 中心线 */
    <mesh
      name={id}
      position={[start[0] + dx / 2, height / 2, start[1] + dz / 2]}
      rotation={[0, -Math.atan2(dz, dx), 0]}
      castShadow={!preview}
      receiveShadow={!preview}
      raycast={preview ? skipRaycast : undefined}
    >
      {/* 墙长、墙高与墙厚分别对应局部 X、Y、Z */}
      <boxGeometry args={[length, height, thickness]} />
      {/* 受光墙面材质，预览随工具透明显示 */}
      <meshStandardMaterial
        transparent={preview}
        opacity={preview ? 0.45 : 1}
        depthWrite={!preview}
      />
    </mesh>
  )
}
