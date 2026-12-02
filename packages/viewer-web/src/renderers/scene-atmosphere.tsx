'use client'

/**
 * 最后修改时间：2026-12-02；Edit By 性感蟑螂-Sliye
 * 此文件为天空和大气渲染的占位文件，使用 three.js 的 Sky 和 Atmosphere 组件
 */
import { useThree } from '@react-three/fiber'
import { EffectComposer } from '@react-three/postprocessing'
import {
  type PrecomputedTextures,
  PrecomputedTexturesGenerator,
  SkyMaterial,
} from '@takram/three-atmosphere'
import {
  Atmosphere,
  type AtmosphereApi,
  Sky,
  SkyLight,
  SunLight,
} from '@takram/three-atmosphere/r3f'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { SRGBColorSpace } from 'three'

/* 北京市中心参考点，按 WGS84 椭球面高 0 米建立北、上、东局部坐标系 */
const longitude = 116.4074 * Math.PI / 180
const latitude = 39.9042 * Math.PI / 180
const sinLon = Math.sin(longitude)
const cosLon = Math.cos(longitude)
const sinLat = Math.sin(latitude)
const cosLat = Math.cos(latitude)
const flattening = 1 / 298.257223563
const eccentricitySquared = flattening * (2 - flattening)
const primeVerticalRadius = 6378137 / Math.sqrt(1 - eccentricitySquared * sinLat ** 2)

/* date 为宿主提供的毫秒时间戳，独立视口默认显示北京示例日中午 */
export const Scene = ({ date = Date.UTC(2026, 10, 26, 4) }: { date?: number }) => {
  const skyRef = useRef<React.ComponentRef<typeof Sky>>(null)
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)
  const [textures, setTextures] = useState<PrecomputedTextures>()

  /* 让天空与合成器共用生成器的纹理，光照数据读回后刷新静止的视口 */
  useEffect(() => {
    let active = true
    const generator = new PrecomputedTexturesGenerator(gl)
    setTextures(generator.textures)
    /* 延后启动，使开发模式的挂载清理可以跳过已取消的预计算 */
    async function prepareTextures() {
      await Promise.resolve()
      if (!active) return
      const autoClear = gl.autoClear
      try {
        await generator.update()
        if (active) invalidate()
      } catch (error) {
        gl.autoClear = autoClear
        if (active) console.error(error)
      }
    }
    void prepareTextures()
    /* 卸载后由生成器释放纹理，迟到的结果无需提交 */
    return () => {
      active = false
      generator.dispose()
    }
  }, [gl, invalidate])

  /* atmosphere 是大气实例，通过它设置编辑器世界坐标到地球坐标的变换 */
  const setAtmosphere = useCallback(
    (atmosphere: AtmosphereApi | null) => {
      if (!atmosphere) return

      /* 三列分别为北、上、东单位向量，最后一列是北京参考点的地心坐标 */
      atmosphere.worldToECEFMatrix.set(
        -sinLat * cosLon, cosLat * cosLon, -sinLon, primeVerticalRadius * cosLat * cosLon,
        -sinLat * sinLon, cosLat * sinLon, cosLon, primeVerticalRadius * cosLat * sinLon,
        cosLat, sinLat, 0, primeVerticalRadius * (1 - eccentricitySquared) * sinLat,
        0, 0, 0, 1,
      )
      invalidate()
    },
    [invalidate],
  )

  /* 单独映射天空的高动态范围，为地平线保留从亮蓝到浅色的渐变 */
  useEffect(() => {
    // 拿到了天空得ref,在onBeforeCompile回调里面接入色调映射函数，这个回调发生在天空着色器送去GPU绘制之前
    // 所以可以把材质插入进去
    const material = skyRef.current?.material
    if (!(material instanceof SkyMaterial)) return

    const originalCompile = material.onBeforeCompile
    const originalCacheKey = material.customProgramCacheKey
    /* RawShaderMaterial 需要区分屏幕输出与线性离屏输出的编译缓存 */
    material.customProgramCacheKey = function () {
      const target = gl.getRenderTarget()
      const output = target === null ? gl.outputColorSpace : 'target/' + target.texture.colorSpace
      return originalCacheKey.call(this) + '/' + output
    }
    /* parameters 提供当前输出色域，renderer 交给大气材质完成多渲染目标适配 */
    material.onBeforeCompile = function (parameters, renderer) {
      parameters.fragmentShader = parameters.fragmentShader
        .replace(
          'void main()',
          `#include <tonemapping_pars_fragment>
          #include <colorspace_pars_fragment>
          void main()`,
        )
        .replace(
          '#include <mrt_output>',`
          outputColor.rgb = ACESFilmicToneMapping(outputColor.rgb * 10.0);
          ${parameters.outputColorSpace === SRGBColorSpace ? 'outputColor = sRGBTransferOETF(outputColor);' : ''}
          #include <mrt_output>`,
        )
      originalCompile.call(this, parameters, renderer)
    }
    material.needsUpdate = true
    invalidate()

    /* 卸载时恢复大气库的编译逻辑 */
    return () => {
      material.customProgramCacheKey = originalCacheKey
      material.onBeforeCompile = originalCompile
      material.needsUpdate = true
    }
  }, [gl, invalidate, textures])

  /* 面板更新时刻后，为按需画布请求一帧以显示新的日月方向 */
  useEffect(() => {
    invalidate()
  }, [date, invalidate])

  if (!textures) return null

  return (
    /* 大气上下文提供所选时刻的太阳方向与散射数据 */
    <Atmosphere
      ref={setAtmosphere}
      textures={textures}
      date={date}
      ground={false} //不需要绘制地面 默认底色为黑色
    >
      {/* 天空根据相机观察方向绘制大气背景 */}
      <Sky ref={skyRef} />
      <group>
        <SkyLight intensity={6} />
        <SunLight intensity={1.8} />
      </group>
      {/* 将场景亮度转换为屏幕可显示的颜色 */}
      <EffectComposer>
        {/* 使用 AgX 色调映射保留天空渐变与太阳高光 */}
        {/* 这里全屏EffectComposer会影响画面中得每一个颜色值，所有去掉，
        小坑，在useEffect中单独给天空得大气颜色添加压缩 */}
        {/* LINEAR,
            REINHARD,
            REINHARD2,
            REINHARD2_ADAPTIVE,
            UNCHARTED2,
            OPTIMIZED_CINEON,
            CINEON,
            ACES_FILMIC,
            AGX,
            NEUTRAL */}
        {/* <ToneMapping mode={ToneMappingMode.ACES_FILMIC} /> */}
        {null}
      </EffectComposer>
    </Atmosphere>
  )
}
