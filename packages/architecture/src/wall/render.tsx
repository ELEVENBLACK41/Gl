/** 使用楼层平面几何绘制三维直墙与预览 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { useMemo } from 'react'
import { Shape, Vector2 } from 'three'
import { getWallGeometry } from './geometry.js'
import { WallNodeSchema } from './schema.js'

/* 让预览墙体退出射线拾取 */
function skipRaycast() {}

/* 根据 node 的中心线绘制直墙，footprint 提供同层接角后的占地，preview 表示工具预览 */
export function WallRenderer({
  node,
  footprint,
  preview = false,
}: {
  node: Readonly<BaseNode>
  footprint?: FloorPlanPolygon
  preview?: boolean
}) {
  const wall = WallNodeSchema.parse(node)
  const geometry = getWallGeometry(wall)
  const centerX = geometry?.center[0]
  const centerZ = geometry?.center[1]
  const extrusion = useMemo(
    /* 以墙中心为局部原点保留远坐标精度，将 XZ 映射到形状的 X、负 Y */
    () => {
      if (!footprint || centerX === undefined || centerZ === undefined) return null
      const shape = new Shape(footprint.outer.map(
        /* x、z 是平面图也使用的接角顶点 */
        ([x, z]) => new Vector2(x - centerX, centerZ - z),
      ))
      return { shape, options: { depth: wall.height, bevelEnabled: false } }
    },
    [footprint, wall.height, centerX, centerZ],
  )
  if (!geometry) return null

  const { id, height, thickness } = wall
  const { center, length, rotation } = geometry

  return (
    /* 长轴沿局部 X，绕 Y 负向旋转使其对齐 XZ 中心线 */
    <mesh
      name={id}
      position={[center[0], extrusion ? 0 : height / 2, center[1]]}
      rotation={extrusion ? [-Math.PI / 2, 0, 0] : [0, rotation, 0]}
      castShadow={!preview}
      receiveShadow={!preview}
      raycast={preview ? skipRaycast : undefined}
    >
      {/* 接角墙拉伸共享轮廓，平端墙沿用局部长方体 */}
      {extrusion ? (
        <extrudeGeometry args={[extrusion.shape, extrusion.options]} />
      ) : (
        <boxGeometry args={[length, height, thickness]} />
      )}
      {/* 受光墙面材质，预览随工具透明显示 */}
      <meshStandardMaterial
        transparent={preview}
        opacity={preview ? 0.45 : 1}
        depthWrite={!preview}
      />
    </mesh>
  )
}
