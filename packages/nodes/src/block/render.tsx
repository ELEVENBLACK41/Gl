/**
 * 从局部拓扑绘制 Block 及摆放预览，保留原节点的放置变换
 * 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye
 */

import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { type ReactNode, useEffect, useMemo } from 'react'
import type { BufferGeometry, Vector3 } from 'three'
import { buildBlockRenderModel, getBlockFaceId } from './geometry.js'

/* 摆放时让预览网格退出射线拾取 */
function skipRaycast() {}

/* 根据 node 的局部原点绘制构件，preview 指定半透明预览，renderMeshOverlay 复用本体的面映射 */
export function BlockRenderer({
  node,
  preview = false,
  renderMeshOverlay,
}: {
  node: Readonly<BaseNode>
  preview?: boolean
  renderMeshOverlay?: (
    geometry: BufferGeometry,
    origin: Vector3,
    faceAt: typeof getBlockFaceId,
  ) => ReactNode
}) {
  const model = useMemo(
    /* 从已校验的局部拓扑生成网格 */
    () => buildBlockRenderModel(node),
    [node],
  )
  useEffect(
    /* 手动创建的几何随模型替换或组件卸载释放 */
    () => {
      /* 只释放本次渲染持有的几何 */
      return () => model?.geometry.dispose()
    },
    [model],
  )
  if (!model) return null
  const { id, position, rotation, color } = model.node

  return (
    /* 楼层局部位置和绕 Y 朝向只应用一次 */
    <group position={position} rotation={[0, rotation, 0]}>
      {/* 显示原点偏移随构件旋转，预览不参与射线拾取 */}
      <mesh
        name={id}
        geometry={model.geometry}
        getVertexPosition={model.getVertexPosition}
        position={model.origin}
        castShadow={!preview} //阴影
        receiveShadow={!preview} //接收阴影
        raycast={preview ? skipRaycast : undefined}
      >
        {/* 使用构件记录的颜色，并接收视口光照 */}
        <meshStandardMaterial
          color={color}
          transparent={preview}
          opacity={preview ? 0.45 : 1}
          depthWrite={!preview}
        />
      </mesh>
      {/* 组件显示与本体共用局部原点和放置变换 */}
      {renderMeshOverlay?.(model.geometry, model.origin, getBlockFaceId)}
    </group>
  )
}
