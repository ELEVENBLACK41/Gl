/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */

import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { BoxNodeSchema } from './schema.js'

/* 用已注册的 node 参数绘制长方体，从底面锚点换算到网格中心 */
export function BoxRenderer({ node }: { node: Readonly<BaseNode> }) {
  const {
    id,
    position: [x, y, z],
    rotation,
    size,
    color,
  } = BoxNodeSchema.parse(node)

  return (
    /* 处于所属楼层局部坐标中的长方体网格 */
    <mesh name={id} position={[x, y + size[1] / 2, z]} rotation={[0, rotation, 0]}>
      {/* 场景参数驱动的几何尺寸 */}
      <boxGeometry args={size} />
      {/* 使用构件记录的颜色，并接收视口光照 */}
      <meshStandardMaterial color={color} />
    </mesh>
  )
}
