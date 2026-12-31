/** 地板和天花共用房间净区与三角网，所有房间共享完成面材质 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint, FloorPlanPolygon } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import type {} from '@react-three/fiber'
import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react'
import {
  BackSide,
  Color,
  DataTexture,
  Float32BufferAttribute,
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
type LightAnchors = ReadonlyMap<string, FloorPlanPoint>
const RoomLightAnchors = createContext<LightAnchors | undefined>(undefined)

/** material 只接收本房的暖光，color 已按完成面区分直射与反射，weight 由视口在绘制前同步 */
function applyRoomLight(material: MeshStandardMaterial, color: Color, weight: { value: number }) {
  /** shader 沿用标准材质的木纹和色调映射，插值平面偏移后再求衰减，避免大三角形中央偏暗 */
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roomNightWeight = weight
    shader.uniforms.roomLightColor = { value: color }
    shader.vertexShader = `
      attribute vec2 roomLightOffset;
      varying vec2 vRoomLightOffset;
    ${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vRoomLightOffset = roomLightOffset;',
    )
    shader.fragmentShader = `
      uniform float roomNightWeight;
      uniform vec3 roomLightColor;
      varying vec2 vRoomLightOffset;
    ${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       float attenuation = 1.0 / (1.0 + dot(vRoomLightOffset, vRoomLightOffset));
       totalEmissiveRadiance += diffuseColor.rgb * roomLightColor * roomNightWeight * attenuation;`,
    )
  }
}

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

/** color、ceilingColor 和 nightLightColor 来自主题，nightWeight 驱动昼夜，lightAnchors 供 children 按房间身份取灯位 */
export function RoomFloorMaterialProvider({
  color,
  ceilingColor,
  nightLightColor,
  nightWeight,
  lightAnchors,
  children,
}: {
  color?: string
  ceilingColor?: string
  nightLightColor?: string
  nightWeight?: { value: number }
  lightAnchors?: LightAnchors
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
  return (
    /** 向画布内的房间提供共享材质 */
    <FloorMaterial.Provider value={material}>
      {/* 灯位变化独立于共享材质的生命周期 */}
      <RoomLightAnchors.Provider value={lightAnchors}>{children}</RoomLightAnchors.Provider>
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
  const lightHeight = (ceiling.height - floor.elevation) * 0.9
  const geometry = useMemo(
    /** 沿净区环序保留短支墙的凹口，旋转后正面朝上 */
    () => {
      if (!footprint) return
      const shape = new ShapeGeometry(
        new Shape(
          footprint.outer.map(/** x、z 为楼层局部米制坐标 */ ([x, z]) => new Vector2(x, -z)),
        ),
      )
      if (anchor) {
        /** 灯在净高九成处，以离地高度归一化水平距离。几何局部 Y 对应楼层负 Z */
        const position = shape.getAttribute('position')
        const offsets = new Float32BufferAttribute(position.count * 2, 2)
        for (let i = 0; i < position.count; i++) {
          offsets.setXY(i, (position.getX(i) - anchor[0]) / lightHeight, (-position.getY(i) - anchor[1]) / lightHeight)
        }
        shape.setAttribute('roomLightOffset', offsets)
      }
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
