'use client'

/**
 * 最后修改时间：2026-12-04；Edit By 性感蟑螂-Sliye
 * 按北京当地时刻绘制天空、体积云、恒星和场景光照
 */
import { useProgress } from '@react-three/drei/core/Progress'
import { createPortal, useFrame, useThree } from '@react-three/fiber'
import { EffectComposer, EffectGroup, ToneMapping } from '@react-three/postprocessing'
import {
  type PrecomputedTextures,
  PrecomputedTexturesGenerator,
  SkyMaterial,
  StarsMaterial,
} from '@takram/three-atmosphere'
import {
  AerialPerspective,
  Atmosphere,
  type AtmosphereApi,
  Sky,
  SkyLight,
  Stars,
  SunLight,
} from '@takram/three-atmosphere/r3f'
import { Clouds } from '@takram/three-clouds/r3f'
import { LensFlare } from '@takram/three-geospatial-effects/r3f'
import { ToneMappingMode } from 'postprocessing'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  type AmbientLight,
  Color,
  type DataArrayTexture,
  type DirectionalLight,
  MathUtils,
  Matrix4,
  Mesh,
  Sphere,
  Texture,
  Scene as ThreeScene,
  Uniform,
  Vector3,
} from 'three'

/* 远景地表与天空共用地平线上下 3° 的底光过渡范围 */
const twilightSine = Math.sin(MathUtils.degToRad(3))

/* 日盘、星点和云先在线性空间合成，统一交给 AgX 曝光 */
const skyExposure = 10

/* 每次切换云量用0.8秒从当前画面过渡到新档位 */
const cloudTransitionSeconds = 0.8

/* effect 的默认纹理先返回空对象，加载器填入数据后才会更新版本 */
function cloudTexturesReady(effect: React.ComponentRef<typeof Clouds>) {
  const textures = [
    effect.localWeatherTexture,
    effect.shapeTexture,
    effect.shapeDetailTexture,
    effect.turbulenceTexture,
    effect.stbnTexture,
  ]
  /* texture 是云库加载的天气、形状、扰动或蓝噪声纹理 */
  return textures.every((texture) => texture instanceof Texture && texture.version > 0)
}

/* worldPosition 为地表交点的本地米坐标，按从近到远的顺序采样云库的级联阴影 */
const groundCloudShadow = `
  uniform mat4 inverseViewMatrix;
  uniform mat4 worldToECEFMatrix;
  uniform highp sampler2DArray cloudShadowMap;
  uniform mat4 cloudShadowMatrices[4];
  uniform int cloudShadowCount;

  /* 地表位于云底以下，蓝通道记录阳光穿过整层云的光学厚度 */
  float groundSunTransmittance(vec3 worldPosition) {
    float transmittance = 1.0;
    float remaining = 1.0;
    for (int i = 0; i < cloudShadowCount; ++i) {
      vec4 clip = cloudShadowMatrices[i] * vec4(worldPosition, 1.0);
      vec2 ndc = clip.xy / clip.w;
      float edge = max(abs(ndc.x), abs(ndc.y));
      if (edge >= 1.0) continue;
      /* 在贴图边缘平滑交给下一级，避免出现方形阴影边界 */
      float weight = remaining * (1.0 - smoothstep(0.85, 1.0, edge));
      float depth = texture(cloudShadowMap, vec3(ndc * 0.5 + 0.5, float(i))).b;
      transmittance -= weight * (1.0 - exp(-depth));
      remaining -= weight;
      if (remaining <= 0.0) break;
    }
    return transmittance;
  }
`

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

/* date 为宿主时间戳，cloudCoverage 为云量比例，shadowRadius 为阴影覆盖半径，groundColor 为远景地表的主题色 */
export const Scene = ({
  date = Date.UTC(2026, 10, 26, 4),
  cloudCoverage = 0.2,
  shadowRadius = 0,
  groundColor,
}: {
  date?: number
  cloudCoverage?: number
  shadowRadius?: number
  groundColor?: string
}) => {
  const groundAlbedo = useMemo(
    /* 将主题色转为线性反照率，宿主隐藏地表时使用零反射 */
    () => new Color(groundColor || 0),
    [groundColor],
  )
  const atmosphereRef = useRef<AtmosphereApi | null>(null)
  const sunRef = useRef<React.ComponentRef<typeof SunLight>>(null)
  const moonRef = useRef<DirectionalLight>(null)
  const ambientRef = useRef<AmbientLight>(null)
  const fillRef = useRef<DirectionalLight>(null)
  const [bounds] = useState(() => new Sphere())
  /* 在按需绘制前同步日月交接，月升和暮光在地平线附近连续变化 */
  useFrame(({ scene }) => {
    const atmosphere = atmosphereRef.current
    const moon = moonRef.current
    const sun = sunRef.current
    const ambient = ambientRef.current
    const fill = fillRef.current
    if (!atmosphere || !moon || !sun || !ambient || !fill) return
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
    const moonWeight = night * MathUtils.smoothstep(moon.position.y, 0, 0.09)
    moon.intensity = 0.55 * moonWeight
    moon.position.multiplyScalar(extent * 2)
    moon.castShadow = moon.intensity > 0
    sun.castShadow = sunHeight > 0
    /* 太阳从 6° 降到地平线时逐渐补光，月光接替后回到夜间基础亮度 */
    const lowSun = 1 - MathUtils.smoothstep(sunHeight, 0, 0.105)
    // 无月光环境补光 0.35  有则0.5  更亮一点
    ambient.intensity = lowSun * MathUtils.lerp(0.35, 0.5, moonWeight)
    /* 无月光时以弱侧光区分构件朝向，避免各个面只有一样的环境光 */
    fill.intensity = 0.3 * lowSun * (1 - moonWeight)
  }, -1)
  /* 独立天空场景绘制天体和球面地表，主场景保留原有深度和工具颜色 */
  const [skyScene] = useState(() => new ThreeScene())
  const skyRef = useRef<React.ComponentRef<typeof Sky>>(null)
  const [stars, setStars] = useState<React.ComponentRef<typeof Stars> | null>(null)
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)
  const [textures, setTextures] = useState<PrecomputedTextures>()
  const [clouds, setClouds] = useState<React.ComponentRef<typeof Clouds> | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const cloudPass = useRef<React.ComponentRef<typeof EffectGroup>>(null)
  const transition = useRef({ from: 0, target: 0, startedAt: 0 })
  /* 云库依次建立缓冲、启用叠加、云影和光束，每帧完成一个阶段 */
  const warmupFrames = useRef(4)
  const size = useThree((state) => state.size)
  const dpr = useThree((state) => state.viewport.dpr)
  /* 云库为最多四级阴影预留矩阵，天空与光束共用上一帧完成的贴图 */
  const [groundShadow] = useState(() => ({
    cloudShadowMap: new Uniform<DataArrayTexture | null>(null),
    cloudShadowMatrices: new Uniform([new Matrix4(), new Matrix4(), new Matrix4(), new Matrix4()]),
    cloudShadowCount: new Uniform(0),
  }))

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

  /* 天空与星点保留线性高光，由天空通道统一处理辉光和显示颜色 */
  useEffect(() => {
    /* 由天空合成器的 AgX 统一曝光，云层与天体以相同的线性亮度参与合成 */
    const previousExposure = gl.toneMappingExposure
    gl.toneMappingExposure = skyExposure
    /* material 为天空或星点材质，保留暮光和半浮点高光保护 */
    function installToneMapping(material: SkyMaterial | StarsMaterial) {
      const originalCompile = material.onBeforeCompile
      /* parameters 提供线性输出着色器，renderer 交给大气库适配渲染目标 */
      material.onBeforeCompile = function (parameters, renderer) {
        /* 底光在太阳从 +3° 落到 -3° 期间接替日光，星点仍在 -12° 完全显现 */
        parameters.fragmentShader = parameters.fragmentShader
          .replace(
            'void main() {',
            `void main() {
              vec3 localUp = normalize(vCameraPosition);
              float sunHeight = dot(localUp, sunDirection);`,
          )
          .replace(
            '#include <mrt_output>',
            /* 沿用大气的瑞利散射色，天空按仰角渐变，地表按主题反照率接收底光 */
            `float fillWeight = 1.0 - smoothstep(-${twilightSine}, ${twilightSine}, sunHeight);
             if (fillWeight > 0.0) {
               float cameraRadius = length(vCameraPosition);
               float atmosphereWeight = 1.0 - smoothstep(ATMOSPHERE.bottom_radius, ATMOSPHERE.top_radius, cameraRadius);
               vec3 nightTint = mix(vec3(1.0), normalize(ATMOSPHERE.rayleigh_scattering), 0.6);
               float viewHeight = dot(localUp, normalize(vRayDirection));
               vec3 fill = nightTint * mix(0.00295, 0.0017, sqrt(max(viewHeight, 0.0)));
               #ifdef GROUND_ALBEDO
                 if (intersectsGround) fill = nightTint * groundAlbedo * 0.0075;
               #else
                 if (RayIntersectsGround(ATMOSPHERE, cameraRadius, viewHeight)) fill = vec3(0.0);
               #endif
               outputColor.rgb += fill * fillWeight * atmosphereWeight;
             }
             /* 半浮点通道最多容纳 65504，给正午日盘的辉光合成留出余量 */
             outputColor.rgb = min(outputColor.rgb, vec3(60000.0));
             #include <mrt_output>`,
          )
        if (material instanceof SkyMaterial) {
          Object.assign(parameters.uniforms, groundShadow)
          /* 大气交点距离换回米，沿相机射线求本地位置，避免地心大坐标相减损失精度 */
          parameters.fragmentShader = parameters.fragmentShader
            .replace('void main() {', `${groundCloudShadow}\nvoid main() {`)
            .replace(
              'vec3 radiance = groundAlbedo',
              `vec3 localRay = transpose(mat3(worldToECEFMatrix)) * rayDirection;
               vec3 localGround = inverseViewMatrix[3].xyz + localRay * (distanceToGround / METER_TO_LENGTH_UNIT);
               /* 掠射角下单个像素跨越大片地表，让地平线附近的细碎云影渐隐 */
               float visibility = smoothstep(0.0, 0.1, -dot(surfaceNormal, rayDirection));
               sunIrradiance *= mix(1.0, groundSunTransmittance(localGround), visibility);
               vec3 radiance = groundAlbedo`,
            )
        }
        if (material instanceof StarsMaterial) {
          parameters.fragmentShader = parameters.fragmentShader.replace(
            'radiance += transmittance * vColor;',
            `float nightWeight = 1.0 - smoothstep(sin(radians(-12.0)), 0.0, sunHeight);
             if (nightWeight == 0.0) discard;
             radiance += transmittance * vColor * nightWeight;`,
          )
        }
        originalCompile.call(this, parameters, renderer)
      }
      material.needsUpdate = true

      /* 卸载时恢复大气库的编译逻辑 */
      return () => {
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
      gl.toneMappingExposure = previousExposure
      restoreSky?.()
      restoreStars?.()
    }
  }, [gl, groundShadow, invalidate, textures, stars])

  /* 资源请求结束后仍缺少纹理时，在用户下次选择有云天气时重试 */
  const retryCloudTextures = React.useEffectEvent(() => {
    if (clouds && !useProgress.getState().active && !cloudTexturesReady(clouds)) {
      setLoadAttempt(loadAttempt + 1)
    }
  })

  /* 面板更新云量后唤醒按需画布 */
  useEffect(() => {
    if (cloudCoverage > 0) retryCloudTextures()
    invalidate()
  }, [cloudCoverage, invalidate])

  /* 晴天调整视口尺寸后，提前为新尺寸分配一帧云层缓冲 */
  useEffect(() => {
    if (!cloudPass.current?.enabled) warmupFrames.current = Math.max(1, warmupFrames.current)
    invalidate()
  }, [size.width, size.height, dpr, invalidate])

  /* 日月方向变化时刷新静止的晴天 */
  useEffect(() => {
    invalidate()
  }, [date, invalidate])

  /* 加载器写入纹理后唤醒按需画布，晴天无需持续轮询加载状态 */
  useEffect(() => {
    /* loaded 和 previous.loaded 分别为本次和上次通知时已完成的资源数 */
    return useProgress.subscribe(({ loaded }, previous) => {
      if (warmupFrames.current && loaded > previous.loaded) invalidate()
    })
  }, [invalidate])

  /* 天空合成器在优先级 1 输出背景，此后用主场景自己的深度绘制模型和工具 */
  useFrame(({ gl, scene, camera }) => {
    const autoClear = gl.autoClear
    try {
      if (textures) gl.clearDepth()
      gl.autoClear = !textures
      gl.render(scene, camera)
    } finally {
      gl.autoClear = autoClear
    }
  }, 2)

  /* clock 提供单调递增的秒数，低帧率下也按相同的时长过渡 */
  useFrame(({ clock }) => {
    const pass = cloudPass.current
    if (!clouds || !pass) return
    if (warmupFrames.current > 0) {
      if (!cloudTexturesReady(clouds)) return
      pass.enabled = true
      warmupFrames.current -= 1
      invalidate()
      return
    }

    /* 快速改档时从当前画面接续，避免跳回上一次选择的目标云量 */
    const change = transition.current
    if (change.target !== cloudCoverage) {
      change.from = clouds.coverage
      change.target = cloudCoverage
      change.startedAt = clock.elapsedTime
    }
    if (clouds.coverage !== cloudCoverage) {
      const elapsed = clock.elapsedTime - change.startedAt
      const progress = MathUtils.smoothstep(elapsed, 0, cloudTransitionSeconds)
      clouds.coverage = MathUtils.lerp(change.from, change.target, progress)
    }
    pass.enabled = cloudCoverage > 0 || clouds.coverage > 0
    const shadow = pass.enabled ? clouds.atmosphereShadow : null
    groundShadow.cloudShadowCount.value = shadow?.cascadeCount ?? 0
    groundShadow.cloudShadowMap.value = shadow?.map ?? null
    if (shadow) groundShadow.cloudShadowMatrices.value = shadow.matrices
    /* 晴天保留加载好的资源，关闭云层通道并停止续帧 */
    if (pass.enabled) invalidate()
  })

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
          {/* 天空根据相机观察方向绘制大气背景 */}
          {/* 月盘放大 20%，按半径倍率的平方补偿月面亮度 */}
          <Sky
            ref={skyRef}
            moonAngularRadius={0.0054}
            lunarRadianceScale={3.6}
            groundAlbedo={groundAlbedo}
          />
          {/* 把随时间旋转的星表方向转换为北京本地的北、上、东坐标 */}
          <group matrix={starsFrame} matrixAutoUpdate={false}>
            {/* 星表与天空共用时间、大气纹理和光照方向 */}
            <Stars
              ref={setStars}
              data={starsDataUrl}
              pointSize={1.7}
              intensity={20}
              renderOrder={1}
            />
          </group>
        </>,
        skyScene,
      )}
      <group>
        {/* 天空散射照亮日间的背光面 */}
        <SkyLight intensity={10} />
        {/* 太阳灯随当地太阳方向投射日影 */}
        <SunLight
          ref={sunRef}
          intensity={4}
          shadow-mapSize={[2048, 2048]} //阴影分辨率，越高越精细
          shadow-normalBias={0.015} //	缓解表面阴影条纹、自阴影问题
          shadow-radius={2} //阴影边缘柔和程度，越大越模糊
        />
        {/* 月光方向跟随月盘，月相不参与强度计算 因为这个库就没有月光 只能给个直光模拟*/}
        <directionalLight
          ref={moonRef}
          intensity={0}
          shadow-mapSize={[2048, 2048]} //光照阴影质量
          shadow-normalBias={0.015}
        />
        {/* 夜间底光保留背光面与无月时的建筑轮廓 */}
        <ambientLight ref={ambientRef} intensity={0} />
        {/* 暮光和无月夜间的编辑补光，仅为构件提供明暗层次 */}
        <directionalLight ref={fillRef} position={[-3, 5, 2.5]} intensity={0} />
      </group>
      {/* 天空独占半浮点颜色缓冲，前景继续直接写入画布 */}
      <EffectComposer scene={skyScene} multisampling={0}>
        {/* 常驻的云层通道复用纹理和着色器，启停与渐变由渲染帧控制 */}
        <EffectGroup key={loadAttempt} ref={cloudPass} enabled={false}>
          {/* 体积云沿用官方风速，按云层高度插值光照并简化地面反弹光，保留光束和湍流 */}
          <Clouds
            ref={setClouds}
            coverage={0}
            localWeatherVelocity={[0.001, 0]}
            temporalUpscale={true} // 是否进行时间放大，也就是将云层中射线行进的纹素数量减少1/16  实测 性能杀手
            lightShafts={true} //使用额外的光线行进来渲染光束（暮光） 增强了云与光交互的视觉效果，但计算成本较高 这个实测还行
            haze={true} //
            clouds-accurateSunSkyLight={false}
            clouds-maxIterationCountToGround={1}
            shadow-maxFar={100000}
            shadow-mapSize={[256, 256]}
            shadow-splitLambda={0.95}
          />
          {/* 空气透视，将体积云合成到现有天空 */}
          <AerialPerspective sky={false} stbnTexture={clouds?.stbnTexture ?? undefined} />
        </EffectGroup>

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
