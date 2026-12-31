/** 地板和天花共用房间净区与三角网，所有房间共享完成面材质 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import type { BlockNode } from '@gl/nodes'
import type {} from '@react-three/fiber'
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import {
  BackSide,
  type BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  Path,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  Vector2,
  type Vector3,
} from 'three'
import type { createLightReceivers } from './light-receivers.js'
import type { RoomNode } from './schema.js'
import { applyRoomLight, getLightHeight, SurfaceLight } from './surface-light.js'

const FloorMaterial = createContext<
  { floor: MeshStandardMaterial; ceiling: MeshStandardMaterial } | undefined
>(undefined)
type LightAnchors = ReadonlyMap<string, FloorPlanPoint>
const RoomLightAnchors = createContext<LightAnchors | undefined>(undefined)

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

/** color、ceilingColor 和 nightLightColor 来自主题，nightWeight 驱动昼夜，lightAnchors 与 receivers 供 children 查询灯位和受光面 */
export function RoomFloorMaterialProvider({
  color,
  ceilingColor,
  nightLightColor,
  nightWeight,
  lightAnchors,
  receivers,
  children,
}: {
  color?: string
  ceilingColor?: string
  nightLightColor?: string
  nightWeight?: { value: number }
  lightAnchors?: LightAnchors
  receivers?: ReturnType<typeof createLightReceivers>
  children: ReactNode
}) {
  const material = useMemo(
    /** 当前视口的所有完成面共用一张木纹图 */
    () => {
      if (!color) return
      const surfaces = {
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
      if (nightLightColor && nightWeight) {
        /** 天花只接收较弱的间接光，不向场景添加会穿过墙体的点光源 */
        applyRoomLight(surfaces.floor, new Color(nightLightColor).multiplyScalar(0.65), nightWeight)
        applyRoomLight(surfaces.ceiling, new Color(nightLightColor).multiplyScalar(0.18), nightWeight)
      }
      return surfaces
    },
    [color, ceilingColor, nightLightColor, nightWeight],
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
  const lighting = useMemo(
    /** 受光关系随正式快照替换，调整时间时沿用共享权重 */
    () => receivers && nightLightColor && nightWeight
      ? { receivers, color: nightLightColor, weight: nightWeight }
      : undefined,
    [receivers, nightLightColor, nightWeight],
  )
  return (
    /** 向画布内的房间提供共享材质 */
    <FloorMaterial.Provider value={material}>
      {/* 灯位变化独立于共享材质的生命周期 */}
      <RoomLightAnchors.Provider value={lightAnchors}>
        {/* 墙和室内物件按正式身份取受光区间 */}
        <SurfaceLight.Provider value={lighting}>{children}</SurfaceLight.Provider>
      </RoomLightAnchors.Provider>
    </FloorMaterial.Provider>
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
  const anchor = useContext(RoomLightAnchors)?.get(node.id)
  const { floor, ceiling } = node as RoomNode
  const lightHeight = getLightHeight(ceiling.height - floor.elevation)
  const geometry = useMemo(
    /** 沿净区环序保留短支墙的凹口，旋转后正面朝上 */
    () => {
      if (!footprint) return
      /** 外环和孔壁都从楼层 XZ 转入同一局部平面，避免天花和地板的孔位错开 */
      function vector([x, z]: FloorPlanPoint) {
        return new Vector2(x, -z)
      }
      const contour = new Shape(footprint.outer.map(vector))
      for (const hole of footprint.holes ?? []) contour.holes.push(new Path(hole.map(vector)))
      const shape = new ShapeGeometry(contour)
      const position = shape.getAttribute('position')
      const offsets = new Float32BufferAttribute(position.count * 4, 4)
      if (anchor) {
        /** 灯在净高九成处，以离地高度归一化水平距离。几何局部 Y 对应楼层负 Z */
        for (let i = 0; i < position.count; i++) {
          offsets.setXYZW(i, (position.getX(i) - anchor[0]) / lightHeight, (-position.getY(i) - anchor[1]) / lightHeight, 0, 1)
        }
      }
      shape.setAttribute('roomLightOffset', offsets)
      return shape
    },
    [footprint, anchor, lightHeight],
  )
  useEffect(
    /** 两面共用的几何仅在轮廓变更或房间卸载时释放一次 */
    () => () => geometry?.dispose(),
    [geometry],
  )
  if (!geometry || !material) return null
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

/** node 为宿主配对的 Block，只向净区内的构件提供受光材质 */
export function useBlockSurface(node: Readonly<BaseNode>) {
  const lighting = useContext(SurfaceLight)
  const light = lighting?.receivers.blocks.get(node.id)
  const anchor = light?.anchor
  const height = light?.height
  const color = lighting?.color
  const weight = lighting?.weight
  return useMemo(
    /** 按构件变换把灯位转回局部，旋转与悬挑不使用包围盒中心代替节点原点 */
    () => {
      if (!anchor || !height || !color || !weight) return
      const block = node as BlockNode
      const [x, y, z] = block.position
      const cos = Math.cos(block.rotation)
      const sin = Math.sin(block.rotation)
      const dx = anchor[0] - x
      const dz = anchor[1] - z
      const h = getLightHeight(height)
      /** geometry 使用相对显示原点 origin 的顶点，不改变原有拓扑与面索引 */
      return (geometry: BufferGeometry, origin: Vector3) => {
        const positions = geometry.getAttribute('position')
        const offsets = new Float32BufferAttribute(positions.count * 4, 4)
        const lx = dx * cos - dz * sin - origin.x
        const lz = dx * sin + dz * cos - origin.z
        for (let i = 0; i < positions.count; i++) {
          offsets.setXYZW(i, (positions.getX(i) - lx) / h, (positions.getZ(i) - lz) / h,
            (positions.getY(i) + origin.y + y - h) / h, 1)
        }
        geometry.setAttribute('roomLightOffset', offsets)
        const material = new MeshStandardMaterial({ color: block.color })
        applyRoomLight(material, new Color(color).multiplyScalar(0.65), weight)
        return material
      }
    },
    [node, anchor, height, color, weight],
  )
}
