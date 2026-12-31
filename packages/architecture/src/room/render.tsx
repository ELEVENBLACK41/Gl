/** 将房间净区绘制为楼层局部的木质完成面，所有房间共享材质和米制纹理 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPolygon } from '@gl/core'
import type {} from '@react-three/fiber'
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  Shape,
  Vector2,
} from 'three'

const FloorMaterial = createContext<MeshStandardMaterial | undefined>(undefined)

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

/** color 来自宿主主题，仅在 children 含可见完成面时分配材质，深度偏移不改变工作面标高 */
export function RoomFloorMaterialProvider({
  color,
  children,
}: {
  color?: string
  children: ReactNode
}) {
  const material = useMemo(
    /** 当前视口的所有完成面共用一张木纹图 */
    () =>
      color
        ? new MeshStandardMaterial({
            color,
            map: createWoodMap(),
            roughness: 0.78,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -2,
          })
        : undefined,
    [color],
  )
  useEffect(
    /** 视口卸载或更换主题时成对释放纹理与材质 */
    () => () => {
      material?.map?.dispose()
      material?.dispose()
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

/** footprint 由宿主按房间 ID 提供。ShapeGeometry 直接以局部 X、负 Z 作 UV，推墙时纹理原点不动 */
export function RoomFloorRenderer({ footprint }: { footprint?: FloorPlanPolygon }) {
  const material = useContext(FloorMaterial)
  const shape = useMemo(
    /** 沿净区环序保留短支墙的凹口，旋转后正面朝上 */
    () =>
      footprint &&
      new Shape(footprint.outer.map(/** x、z 为楼层局部米制坐标 */ ([x, z]) => new Vector2(x, -z))),
    [footprint],
  )
  if (!shape || !material) return null
  return (
    <mesh receiveShadow material={material} rotation={[-Math.PI / 2, 0, 0]} raycast={skipFloorHit}>
      {/* 使用净区三角化的单面薄片 */}
      <shapeGeometry args={[shape]} />
    </mesh>
  )
}
