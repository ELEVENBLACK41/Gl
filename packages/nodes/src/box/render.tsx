/**
 * 绘制长方体构件及其摆放预览
 * 最后修改时间：2026-12-03；Edit By 性感蟑螂-Sliye
 */

import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { BoxNodeSchema } from './schema.js'

/* 摆放时让预览网格退出射线拾取 */
function skipRaycast() {}

/* 根据 node 的底面锚点绘制长方体，preview 指定半透明预览 */
export function BoxRenderer({
  node,
  preview = false,
}: {
  node: Readonly<BaseNode>
  preview?: boolean
}) {
  const {
    id,
    position: [x, y, z],
    rotation,
    size,
    color,
  } = BoxNodeSchema.parse(node)

  return (
    /* 处于所属楼层局部坐标中的长方体网格 */
    <mesh
      name={id}
      castShadow={!preview}  //阴影
      receiveShadow={!preview} //接收阴影
      position={[x, y + size[1] / 2, z]}
      rotation={[0, rotation, 0]}
      raycast={preview ? skipRaycast : undefined}
    >
      {/* 场景参数驱动的几何尺寸 */}
      <boxGeometry args={size} />
      {/* 使用构件记录的颜色，并接收视口光照 */}
      <meshStandardMaterial
        color={color}
        transparent={preview}
        opacity={preview ? 0.45 : 1}
        depthWrite={!preview}
      />
    </mesh>
  )
}
