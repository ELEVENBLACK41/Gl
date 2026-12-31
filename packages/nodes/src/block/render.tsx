/**
 * 从局部拓扑绘制 Block 及摆放预览，保留原节点的放置变换
 * 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye
 */

import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { type ReactNode, useEffect, useMemo } from 'react'
import type { BufferGeometry, MeshStandardMaterial, Vector3 } from 'three'
import { buildBlockRenderModel, getBlockFaceId } from './geometry.js'

/* 摆放时让预览网格退出射线拾取 */
function skipRaycast() {}

/** node 提供局部拓扑，preview 指定半透明预览，prepareSurface 可为正式网格配置材质，renderMeshOverlay 复用面映射 */
export function BlockRenderer({
  node,
  preview = false,
  prepareSurface,
  renderMeshOverlay,
}: {
  node: Readonly<BaseNode>
  preview?: boolean
  prepareSurface?: (geometry: BufferGeometry, origin: Vector3) => MeshStandardMaterial
  renderMeshOverlay?: (
    geometry: BufferGeometry,
    origin: Vector3,
    faceAt: typeof getBlockFaceId,
  ) => ReactNode
}) {
  const model = useMemo(
    /** 只为正式模型应用宿主提供的显示贡献，几何和材质同寿命 */
    () => {
      const shape = buildBlockRenderModel(node)
      if (!shape) return null
      const material = preview ? undefined : prepareSurface?.(shape.geometry, shape.origin)
      return { ...shape, material }
    },
    [node, preview, prepareSurface],
  )
  useEffect(
    /* 手动创建的几何随模型替换或组件卸载释放 */
    () => {
      /* 只释放本次渲染持有的几何 */
      return () => {
        model?.geometry.dispose()
        model?.material?.dispose()
      }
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
        {model.material ? (
          <primitive object={model.material} attach="material" />
        ) : (
          <meshStandardMaterial
            color={color}
            transparent={preview}
            opacity={preview ? 0.45 : 1}
            depthWrite={!preview}
          />
        )}
      </mesh>
      {/* 组件显示与本体共用局部原点和放置变换 */}
      {renderMeshOverlay?.(model.geometry, model.origin, getBlockFaceId)}
    </group>
  )
}
