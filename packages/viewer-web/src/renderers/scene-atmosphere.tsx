'use client'

/**
 * 最后修改时间：2026-12-03；Edit By 性感蟑螂-Sliye
 * 按北京当地时刻绘制天空、恒星和场景光照
 */
import { useFrame, useThree } from '@react-three/fiber'
import { EffectComposer } from '@react-three/postprocessing'
import {
  type PrecomputedTextures,
  PrecomputedTexturesGenerator,
  SkyMaterial,
  StarsMaterial,
} from '@takram/three-atmosphere'
import {
  Atmosphere,
  type AtmosphereApi,
  Sky,
  SkyLight,
  Stars,
  SunLight,
} from '@takram/three-atmosphere/r3f'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type AmbientLight,
  Color,
  type DirectionalLight,
  MathUtils,
  Matrix4,
  Mesh,
  Sphere,
  SRGBColorSpace,
  Vector3,
} from 'three'

/* 北京市中心参考点，按 WGS84 椭球面高 0 米建立北、上、东局部坐标系 */
/* 东经决定北京所在的经线；乘 π/180 把角度换成 Math.sin、Math.cos 使用的弧度 */
const longitude = (116.4074 * Math.PI) / 180
/* 北纬决定北京在这条经线上的位置，同样换成弧度 */
const latitude = (39.9042 * Math.PI) / 180
/* 经度的正弦和余弦用于计算各个本地方向在赤道平面上的分量 */
const sinLon = Math.sin(longitude)
const cosLon = Math.cos(longitude)
/* 纬度的正弦和余弦用于计算本地“上”和“北”相对赤道平面的倾斜程度 */
const sinLat = Math.sin(latitude)
const cosLat = Math.cos(latitude)
/* WGS84 扁率：赤道半径与极半径之差占赤道半径的比例 */
const flattening = 1 / 298.257223563
/* 第一偏心率的平方 e²，由扁率算出，后面用它把地球两极较扁的形状计入位置计算 */
const eccentricitySquared = flattening * (2 - flattening)
/* 北京纬度处的卯酉圈曲率半径 N（米），由赤道半径 6378137 米算出，用于求北京原点的地心位置 */
const primeVerticalRadius = 6378137 / Math.sqrt(1 - eccentricitySquared * sinLat ** 2)

/* 北京局部坐标到地心坐标的变换 */
/*
 * Matrix4.set 按行填写；读每一列，可以看出一个本地坐标对最终位置的贡献
 * 第一列是北（本地 +X），第二列是上（本地 +Y），第三列是东（本地 +Z），都是地心地固坐标系 ECEF 中的单位向量
 * 第四列前三项是北京原点的 ECEF 位置（米）；前三行分别算出结果的 ECEF X、Y、Z
 * 例如本地位置 (0, 2, 0) 表示在北京原点上方 2 米，地心位置就是第四列前三项加上第二列前三项的 2 倍
 * 最后一行保持第四分量 w：位置取 w = 1，计算时加上北京原点；方向取 w = 0，第四列的平移贡献为零
 */
const beijingFrame = new Matrix4().set(
  -sinLat * cosLon, cosLat * cosLon, -sinLon, primeVerticalRadius * cosLat * cosLon,
  -sinLat * sinLon, cosLat * sinLon, cosLon, primeVerticalRadius * cosLat * sinLon,
  cosLat, sinLat, 0, primeVerticalRadius * (1 - eccentricitySquared) * sinLat,
  0, 0, 0, 1,
)
/* 星表随 Viewer 构建，资源地址由宿主打包器解析 */
const starsDataUrl = new URL('./stars.bin', import.meta.url).href

/* 恒星方向只需从地心坐标转回本地轴向 */
const starsFrame = new Matrix4().extractRotation(beijingFrame).transpose()
const localUpECEF = new Vector3().setFromMatrixColumn(beijingFrame, 1)

/* light 使用以场地原点为中心、半径为 extent 的正交阴影范围 */
function fitShadowCamera(light: DirectionalLight, extent: number) {
  const camera = light.shadow.camera
  if (camera.right === extent) return
  camera.left = camera.bottom = -extent
  camera.right = camera.top = extent
  camera.far = extent * 4
  camera.updateProjectionMatrix()
}

/* date 为宿主时间戳，shadowRadius 为阴影覆盖半径，groundColor 为远景地表的主题色 */
export const Scene = ({
  date = Date.UTC(2026, 10, 26, 4),
  shadowRadius = 0,
  groundColor,
}: { date?: number; shadowRadius?: number; groundColor?: string }) => {
  const groundAlbedo = useMemo(
    /* 将主题色转为线性反照率，宿主隐藏地表时使用零反射 */
    () => new Color(groundColor || 0),
    [groundColor],
  )
  const atmosphereRef = useRef<AtmosphereApi | null>(null)
  const sunRef = useRef<React.ComponentRef<typeof SunLight>>(null)
  const moonRef = useRef<DirectionalLight>(null)
  const ambientRef = useRef<AmbientLight>(null)
  const [bounds] = useState(() => new Sphere())
  /* 在按需绘制前同步日月交接，月升和暮光在地平线附近连续变化 */
  useFrame(({ scene }) => {
    const atmosphere = atmosphereRef.current
    const moon = moonRef.current
    const sun = sunRef.current
    const ambient = ambientRef.current
    if (!atmosphere || !moon || !sun || !ambient) return
    let extent = Math.max(16, shadowRadius + 8)
    /* object 为可见场景对象，高楼层的投影构件也须纳入阴影相机 */
    scene.traverseVisible((object) => {
      if (!(object instanceof Mesh) || !object.castShadow) return
      const geometry = object.geometry
      if (!geometry.boundingSphere) geometry.computeBoundingSphere()
      object.updateWorldMatrix(true, false)
      bounds.copy(geometry.boundingSphere).applyMatrix4(object.matrixWorld)
      extent = Math.max(extent, bounds.center.length() + bounds.radius + 1)
    })
    sun.distance = extent * 2
    fitShadowCamera(sun, extent)
    fitShadowCamera(moon, extent)
    const sunHeight = localUpECEF.dot(atmosphere.sunDirection)
    const night = 1 - MathUtils.smoothstep(sunHeight, -0.105, 0)
    moon.position.copy(atmosphere.moonDirection).transformDirection(starsFrame)
    moon.intensity = 0.55 * night * MathUtils.smoothstep(moon.position.y, 0, 0.09)
    moon.position.multiplyScalar(extent * 2)
    moon.castShadow = moon.intensity > 0
    sun.castShadow = sunHeight > 0
    ambient.intensity = 0.18 * night
  }, -1)
  const skyRef = useRef<React.ComponentRef<typeof Sky>>(null)
  const [stars, setStars] = useState<React.ComponentRef<typeof Stars> | null>(null)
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
      atmosphereRef.current = atmosphere
      if (!atmosphere) return

      /* 三列分别为北、上、东单位向量，最后一列是北京参考点的地心坐标 */
      atmosphere.worldToECEFMatrix.copy(beijingFrame)
      invalidate()
    },
    [invalidate],
  )

  /* 单独映射天空的高动态范围，为地平线保留从亮蓝到浅色的渐变 */
  useEffect(() => {
    // 拿到了天空得ref,在onBeforeCompile回调里面接入色调映射函数，这个回调发生在天空着色器送去GPU绘制之前
    // 所以可以把材质插入进去
    /* material 为天空或星点材质，共用相同的曝光与输出色域 */
    function installToneMapping(material: SkyMaterial | StarsMaterial) {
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
        /* 以当地太阳高度控制暮光，太阳从地平线落到 -12° 时逐渐显出完整星光 */
        if (material instanceof StarsMaterial) {
          parameters.fragmentShader = parameters.fragmentShader.replace(
            'radiance += transmittance * vColor;',
            `float sunAltitudeSine = dot(normalize(vCameraPosition), sunDirection);
             float visibility = 1.0 - smoothstep(sin(radians(-12.0)), 0.0, sunAltitudeSine);
             if (visibility == 0.0) discard;
             radiance += transmittance * vColor * visibility;`,
          )
        }
        originalCompile.call(this, parameters, renderer)
      }
      material.needsUpdate = true

      /* 卸载时恢复大气库的编译逻辑 */
      return () => {
        material.customProgramCacheKey = originalCacheKey
        material.onBeforeCompile = originalCompile
        material.needsUpdate = true
      }
    }
    const skyMaterial = skyRef.current?.material
    const restoreSky = skyMaterial instanceof SkyMaterial ? installToneMapping(skyMaterial) : undefined
    const restoreStars = stars?.material instanceof StarsMaterial ? installToneMapping(stars.material) : undefined
    invalidate()
    /* 纹理或星表重新挂载时释放上一次材质配置 */
    return () => {
      restoreSky?.()
      restoreStars?.()
    }
  }, [gl, invalidate, textures, stars])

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
      // ground={false} //不需要绘制地面 默认底色为黑色
    >
      {/* 天空根据相机观察方向绘制大气背景 */}
      {/* 月盘放大 20%，按半径倍率的平方补偿月面亮度 */}
      <Sky ref={skyRef} moonAngularRadius={0.0054} lunarRadianceScale={3.6} groundAlbedo={groundAlbedo} />
      {/* 把随时间旋转的星表方向转换为北京本地的北、上、东坐标 */}
      <group matrix={starsFrame} matrixAutoUpdate={false}>
        {/* 星表与天空共用时间、大气纹理和光照方向 */}
        <Stars ref={setStars} data={starsDataUrl} pointSize={1.7} intensity={20} renderOrder={1} />
      </group>
      <group>
        {/* 天空散射照亮日间的背光面 */}
        <SkyLight intensity={10} />
        {/* 太阳灯随当地太阳方向投射日影 */}
        <SunLight ref={sunRef} intensity={4} />
        {/* 月光方向跟随月盘，月相不参与强度计算 */}
        <directionalLight
          ref={moonRef}
          intensity={0}
          shadow-mapSize={[2048, 2048]} //光照阴影质量
          shadow-normalBias={0.015}
        />
        {/* 夜间底光保留背光面与无月时的建筑轮廓 */}
        <ambientLight ref={ambientRef} intensity={0} />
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
