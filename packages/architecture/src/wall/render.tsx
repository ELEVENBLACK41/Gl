/** 使用楼层平面几何绘制三维直墙与预览 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { getWallGeometry } from './geometry.js'
import { WallNodeSchema } from './schema.js'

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
  const wall = WallNodeSchema.parse(node)
  const geometry = getWallGeometry(wall)
  if (!geometry) return null

  const { id, height, thickness } = wall
  const { center, length, rotation } = geometry

  return (
    /* 长轴沿局部 X，绕 Y 负向旋转使其对齐 XZ 中心线 */
    <mesh
      name={id}
      position={[center[0], height / 2, center[1]]}
      rotation={[0, rotation, 0]}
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
