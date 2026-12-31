/** 地板和天花共用房间净区与三角网，所有房间共享完成面材质 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import {
  BackSide,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  Vector2,
} from 'three'
import type { RoomNode } from './schema.js'

const FloorMaterial = createContext<
  { floor: MeshStandardMaterial; ceiling: MeshStandardMaterial } | undefined
>(undefined)

/** 生成可平铺的明度纹理。每 2.4 米铺十二行错缝板，底色由主题提供，不依赖外部贴图 */
function createWoodMap() {
  const size = 512
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    const row = (y / size) * 12
    const board = Math.floor(row)
    const v = row - board
    for (let x = 0; x < size; x++) {
      const column = (x / size) * 2 + ((board * 0.47) % 1)
      const plank = Math.floor(column)
      const u = column - plank
      const phase = board * 37 + (plank % 2) * 13
      const grain = v * 36 + 2 * Math.sin(u * 5 + phase) + Math.sin(u * 11 + v * 6)
      const seam = v < 0.03 || u < 0.006
      const light = seam
        ? 85
        : 196 + 34 * Math.sin(phase) + 15 * Math.sin(grain) + 9 * Math.sin(grain * 3 + phase)
      const i = (y * size + x) * 4
      data[i] = data[i + 1] = data[i + 2] = light
      data[i + 3] = 255
    }
  }
  const map = new DataTexture(data, size, size)
  map.wrapS = map.wrapT = RepeatWrapping
  map.repeat.set(1 / 2.4, 1 / 2.4)
  map.generateMipmaps = true
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}

/** color 和 ceilingColor 来自宿主主题，仅在 children 含可见完成面时分配两种共享材质 */
export function RoomFloorMaterialProvider({
  color,
  ceilingColor,
  children,
}: {
  color?: string
  ceilingColor?: string
  children: ReactNode
}) {
  const material = useMemo(
    /** 当前视口的所有完成面共用一张木纹图 */
    () => {
      if (!color) return
      return {
        floor: new MeshStandardMaterial({
          color,
          map: createWoodMap(),
          roughness: 0.78,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
        }),
        /** 天花实体朝下，从上方照射的日光由其背面投下阴影 */
        ceiling: new MeshStandardMaterial({
          color: ceilingColor ?? color,
          shadowSide: BackSide,
          roughness: 0.95,
        }),
      }
    },
    [color, ceilingColor],
  )
  useEffect(
    /** 视口卸载或更换主题时成对释放纹理与材质 */
    () => () => {
      material?.floor.map?.dispose()
      material?.floor.dispose()
      material?.ceiling.dispose()
    },
    [material],
  )
  return (
    /** 向画布内的房间提供共享材质 */
    <FloorMaterial.Provider value={material}>{children}</FloorMaterial.Provider>
  )
}

/** 完成面不拦截构件选择和工作面取点 */
function skipFloorHit() {}

/** node 提供局部完成面高度，footprint 按房间 ID 取净区。局部 X、负 Z 直接作 UV，推墙时木纹原点不动 */
export function RoomFloorRenderer({
  node,
  footprint,
}: {
  node: Readonly<BaseNode>
  footprint?: FloorPlanPolygon
}) {
  const material = useContext(FloorMaterial)
  const geometry = useMemo(
    /** 沿净区环序保留短支墙的凹口，旋转后正面朝上 */
    () =>
      footprint &&
      new ShapeGeometry(
        new Shape(
          footprint.outer.map(/** x、z 为楼层局部米制坐标 */ ([x, z]) => new Vector2(x, -z)),
        ),
      ),
    [footprint],
  )
  useEffect(
    /** 两面共用的几何仅在轮廓变更或房间卸载时释放一次 */
    () => () => geometry?.dispose(),
    [geometry],
  )
  if (!geometry || !material) return null
  const { floor, ceiling } = node as RoomNode
  return (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      {/* 楼层局部高度沿旋转后的 Z 轴向上，两个完成面均不拦截取点 */}
      <mesh
        geometry={geometry}
        material={material.floor}
        position-z={floor.elevation}
        receiveShadow
        raycast={skipFloorHit}
      />
      {/* 沿面法向镜像，保持平面顶点和 UV 不变，选中轮廓替换材质时仍只从下方可见 */}
      <mesh
        geometry={geometry}
        scale-z={-1}
        material={material.ceiling}
        position-z={ceiling.height}
        castShadow
        receiveShadow
        raycast={skipFloorHit}
      />
    </group>
  )
}
