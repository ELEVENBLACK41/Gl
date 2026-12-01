'use client'

/**
 * 此文件为天空和大气渲染的占位文件，使用 three.js 的 Sky 和 Atmosphere 组件
 */
import { useThree } from '@react-three/fiber'
import { EffectComposer, ToneMapping } from '@react-three/postprocessing'
import {
  Atmosphere,
  type AtmosphereApi,
  Sky,
  SkyLight,
  SunLight,
} from '@takram/three-atmosphere/r3f'
import { ToneMappingMode } from 'postprocessing'
import React, { useCallback, useEffect } from 'react'

/* 秋分附近的 UTC 正午，便于在零度经线观察白天天空 */
const previewDate = new Date('2026-11-20T12:00:00Z')

export const Scene = () => {
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)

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

  useEffect(() => {
    const previousExposure = gl.toneMappingExposure
    gl.toneMappingExposure = 10
    invalidate()

    /* 离开场景时恢复视口原来的曝光 */
    return () => {
      gl.toneMappingExposure = previousExposure
      invalidate()
    }
  }, [gl, invalidate])

  return (
    /* 大气上下文提供固定时刻的太阳方向与散射数据 */
    <Atmosphere
      ref={setAtmosphere}
      date={previewDate}
      ground={false} //不需要绘制地面 默认底色为黑色
    >
      {/* 天空根据相机观察方向绘制大气背景 */}
      <Sky />
      <group>
        <SkyLight />
        <SunLight intensity={0.3} />
      </group>
      {/* 将场景亮度转换为屏幕可显示的颜色 */}
      <EffectComposer>
        {/* 使用 AgX 色调映射保留天空渐变与太阳高光 */}
        <ToneMapping mode={ToneMappingMode.AGX} />
      </EffectComposer>
    </Atmosphere>
  )
}
