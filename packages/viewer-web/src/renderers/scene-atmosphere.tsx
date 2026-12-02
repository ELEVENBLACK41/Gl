'use client'

/**
 * 最后修改时间：2026-12-02；Edit By 性感蟑螂-Sliye
 * 此文件为天空和大气渲染的占位文件，使用 three.js 的 Sky 和 Atmosphere 组件
 */
import { useThree } from '@react-three/fiber'
import { EffectComposer, ToneMapping } from '@react-three/postprocessing'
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
import { ToneMappingMode } from 'postprocessing'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { SRGBColorSpace } from 'three'

/* 秋分附近的 UTC 正午，便于在零度经线观察白天天空 */
const previewDate = new Date('2026-11-20T12:00:00Z')

/* 为按需视口准备大气纹理并组装天空与光源 */
export const Scene = () => {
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

      /* 本地 X 朝北、Y 朝上、Z 朝东；6378137 是 WGS84 赤道半径，单位为米 */
      atmosphere.worldToECEFMatrix.set(0, 1, 0, 6378137, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1)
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
        .replace('void main()', `#include <tonemapping_pars_fragment>
          #include <colorspace_pars_fragment>
          void main()`)
        .replace('#include <mrt_output>', `
          outputColor.rgb = ACESFilmicToneMapping(outputColor.rgb * 10.0);
          ${parameters.outputColorSpace === SRGBColorSpace ? 'outputColor = sRGBTransferOETF(outputColor);' : ''}
          #include <mrt_output>`)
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

  if (!textures) return null

  return (
    /* 大气上下文提供固定时刻的太阳方向与散射数据 */
    <Atmosphere
      ref={setAtmosphere}
      textures={textures}
      date={previewDate}
      ground={false} //不需要绘制地面 默认底色为黑色
    >
      {/* 天空根据相机观察方向绘制大气背景 */}
      <Sky ref={skyRef} />
      <group>
        <SkyLight intensity={7} />
        <SunLight intensity={1.6} />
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
