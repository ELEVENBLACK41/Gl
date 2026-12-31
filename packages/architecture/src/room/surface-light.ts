/** 完成面、墙侧与室内构件共用的夜间着色，按顶点标记受光范围 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { createContext } from 'react'
import { type Color, type MeshStandardMaterial } from 'three'
import type { createLightReceivers } from './light-receivers.js'

export const SurfaceLight = createContext<
  | {
      receivers: ReturnType<typeof createLightReceivers>
      color: string
      weight: { value: number }
    }
  | undefined
>(undefined)

/** height 为房间净高，自动灯统一布置在净高九成处 */
export function getLightHeight(height: number) {
  return height * 0.9
}

/** material 只接收本房暖光，color 已区分直射与反射，weight 由视口在绘制前同步 */
export function applyRoomLight(
  material: MeshStandardMaterial,
  color: Color,
  weight: { value: number },
) {
  /** shader 保留原材质和色调映射。前三个分量是归一化距离，末分量为该面受光比例 */
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roomNightWeight = weight
    shader.uniforms.roomLightColor = { value: color }
    shader.vertexShader = `
      attribute vec4 roomLightOffset;
      varying vec4 vRoomLightOffset;
    ${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n vRoomLightOffset = roomLightOffset;',
    )
    shader.fragmentShader = `
      uniform float roomNightWeight;
      uniform vec3 roomLightColor;
      varying vec4 vRoomLightOffset;
    ${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       float attenuation = vRoomLightOffset.w / (1.0 + dot(vRoomLightOffset.xyz, vRoomLightOffset.xyz));
       totalEmissiveRadiance += diffuseColor.rgb * roomLightColor * roomNightWeight * attenuation;`,
    )
  }
}
