'use client'

/**
 * 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye
 * 按北京当地时刻绘制天空、体积云、恒星和场景光照
 */
import { createPortal, useFrame, useThree } from '@react-three/fiber'
import { EffectComposer, ToneMapping } from '@react-three/postprocessing'
import { type PrecomputedTextures, PrecomputedTexturesGenerator } from '@takram/three-atmosphere'
import { Atmosphere, type AtmosphereApi } from '@takram/three-atmosphere/r3f'
import { Ellipsoid, Geodetic } from '@takram/three-geospatial'
import { LensFlare } from '@takram/three-geospatial-effects/r3f'
import { type EffectComposer as SkyComposer, ToneMappingMode } from 'postprocessing'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Color, MathUtils, Matrix4, type Mesh, Scene as ThreeScene, Vector3 } from 'three'
import { AtmosphereSky, skyExposure } from '../systems/environment_sys/atmosphere'
import { CloudEffects, CloudGround } from '../systems/environment_sys/clouds'
import { Lighting } from '../systems/environment_sys/lighting'
import { getFallbackNightWeight, type NightLighting } from '../systems/environment_sys/night-weight'

/* 北京市中心参考点，按 WGS84 椭球面高 0 米建立北、上、东局部坐标系 */
const beijingOrigin = new Geodetic(MathUtils.degToRad(116.4074),MathUtils.degToRad(39.9042),0,).toECEF()
const beijingFrame = Ellipsoid.WGS84.getNorthUpEastFrame(beijingOrigin)

/* 恒星方向只需从地心坐标转回本地轴向 */
const starsFrame = new Matrix4().extractRotation(beijingFrame).transpose()
const localUpECEF = new Vector3().setFromMatrixColumn(beijingFrame, 1)

/** date 为宿主时间戳，nightLighting 提供夜间权重和回退时刻，cloudCoverage 为云量比例，shadowRadius 为阴影覆盖半径，groundColor 为远景地表的主题色
 * onFirstFrame 在光照就绪或切到基础照明后通知视口显示画布
 */
export const Scene = ({
  date = Date.UTC(2026, 10, 26, 4),
  nightLighting,
  cloudCoverage = 0.2,
  shadowRadius = 0,
  groundColor,
  onFirstFrame,
}: {
  date?: number
  nightLighting?: NightLighting
  cloudCoverage?: number
  shadowRadius?: number
  groundColor?: string
  onFirstFrame?: (status: 'ready' | 'error') => void
}) => {
  const groundAlbedo = useMemo(
    /* 将主题色转为线性反照率，宿主隐藏地表时使用零反射 */
    () => new Color(groundColor || 0),
    [groundColor],
  )
  const atmosphereRef = useRef<AtmosphereApi | null>(null)
  /* 独立天空场景绘制天体和球面地表，主场景保留原有深度和工具颜色 */
  const [skyScene] = useState(() => new ThreeScene())
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)
  const composerRef = useRef<SkyComposer>(null)
  const lightReady = useRef(false)
  /* undefined 等待初始化，null 使用基础照明 */
  const [textures, setTextures] = useState<PrecomputedTextures | null>()
  const groundRef = useRef<Mesh>(null)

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
        if (!active) return
        lightReady.current = true
        invalidate()
      } catch (error) {
        gl.autoClear = autoClear
        if (!active) return
        /* 预计算可能在离屏绘制期间中断，恢复画布后再绘制降级帧 */
        gl.setRenderTarget(null)
        setTextures(null)
        console.error(error)
        invalidate()
      }
    }
    void prepareTextures()
    /* 卸载后由生成器释放纹理，迟到的结果无需提交 */
    return () => {
      active = false
      lightReady.current = false
      generator.dispose()
    }
  }, [gl, invalidate])

  /* atmosphere 是大气实例，通过它设置编辑器世界坐标到地球坐标的变换 */
  const setAtmosphere = useCallback(
    (atmosphere: AtmosphereApi | null) => {
      atmosphereRef.current = atmosphere
      if (!atmosphere) return

      /* 三列分别为北、上、东单位向量，最后一列是北京参考点的地心坐标 */
      atmosphere.worldToECEFMatrix.copy(beijingFrame)
      invalidate()
    },
    [invalidate],
  )

  /* 日月方向变化时刷新静止的晴天 */
  useEffect(() => {
    invalidate()
  }, [date, invalidate])

  /* 天空合成器在优先级 1 输出背景，此后用主场景自己的深度绘制模型和工具 */
  useFrame(({ gl, scene, camera }) => {
    const autoClear = gl.autoClear
    try {
      /** 降级后没有 Lighting，在前景绘制前同步同一个权重 */
      if (textures === null && nightLighting)
        nightLighting.weight.value = getFallbackNightWeight(nightLighting)
      if (textures) gl.clearDepth()
      gl.autoClear = !textures
      gl.render(scene, camera)
      /* 天空合成和前景绘制都完成后，视口才可以显示这一帧 */
      if (textures === null) onFirstFrame?.('error')
      else if (lightReady.current && composerRef.current) onFirstFrame?.('ready')
    } finally {
      gl.autoClear = autoClear
    }
  }, 2)

  /* 大气预计算失败时仍能看清场地和构件 */
  if (textures === null) return <ambientLight />
  if (!textures) return null

  return (
    /* 大气上下文提供所选时刻的太阳方向与散射数据 */
    <Atmosphere
      ref={setAtmosphere}
      textures={textures}
      date={date}
      // ground={false} //不需要绘制地面 默认底色为黑色
    >
      {/* 复用主相机和大气上下文，把天体挂到独立的天空场景 */}
      {createPortal(
        <>
          {/* 天空与星点共用暮光和夜景材质设置 */}
          <AtmosphereSky groundAlbedo={groundAlbedo} starsFrame={starsFrame} textures={textures} />
          {/* 云影接收面为当前天空场景提供深度 */}
          {groundColor && <CloudGround ref={groundRef} groundAlbedo={groundAlbedo} />}
        </>,
        skyScene,
      )}
      
      {/* 场景光照根据北京当地的日月方向更新构件阴影和夜间补光 */}
      <Lighting
        nightWeight={nightLighting?.weight}
        atmosphereRef={atmosphereRef}
        localUpECEF={localUpECEF}
        starsFrame={starsFrame}
        shadowRadius={shadowRadius}
      />
      {/* 天空独占半浮点颜色缓冲，前景继续直接写入画布 */}
      <EffectComposer ref={composerRef} scene={skyScene} multisampling={0}>
        {/* 常驻的云层通道复用纹理和着色器，启停与渐变由渲染帧控制 */}
        <CloudEffects
          cloudCoverage={cloudCoverage}
          groundRef={groundRef}
          atmosphereRef={atmosphereRef}
          localUpECEF={localUpECEF}
        />
        {/* 镜头辉光在 AgX 前提取亮部，将原有亮度阈值换算回曝光前的线性空间 */}
        <LensFlare
          intensity={0.002}
          thresholdMaterial-thresholdLevel={10 / skyExposure}
          thresholdMaterial-thresholdRange={1 / skyExposure}
        />
        {/* 辉光叠加后使用 AgX 压缩天空高光 */}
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
        <ToneMapping mode={ToneMappingMode.AGX} />
      </EffectComposer>
    </Atmosphere>
  )
}
