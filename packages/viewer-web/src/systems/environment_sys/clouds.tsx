/**
 * 最后修改时间：2026-12-04；Edit By 性感蟑螂-Sliye
 * 管理体积云的加载、过渡与按需绘制，并提供云影接收面和后处理通道
 */
import { useProgress } from '@react-three/drei/core/Progress'
import { useFrame, useThree } from '@react-three/fiber'
import { EffectGroup } from '@react-three/postprocessing'
import { AtmosphereParameters } from '@takram/three-atmosphere'
import { AerialPerspective, type AtmosphereApi } from '@takram/three-atmosphere/r3f'
import { Clouds } from '@takram/three-clouds/r3f'
import React, { useEffect, useRef, useState } from 'react'
import { type Color, MathUtils, type Mesh, type PlaneGeometry, Texture, type Vector3 } from 'three'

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

/* 与大气模型共用球面半径，覆盖相机升至 5000 米时约 253 公里外的地平线 */
const groundRadius = AtmosphereParameters.DEFAULT.bottomRadius
const groundExtent = 280_000

/* 将规则网格 geometry 弯成球面，按立方分布把更多顶点留给场地附近 */
function localizeGround(geometry: PlaneGeometry) {
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < position.count; i++) {
    const x = (2 * uv.getX(i) - 1) ** 3 * groundExtent
    const z = (1 - 2 * uv.getY(i)) ** 3 * groundExtent
    /* 相对场地切点计算高度，避免在 GPU 上用两个地球半径相减 */
    const distanceSquared = x * x + z * z
    const height =
      -distanceSquared / (groundRadius + Math.sqrt(groundRadius ** 2 - distanceSquared))
    position.setXYZ(i, x, height, z)
  }
  position.needsUpdate = true
  geometry.computeBoundingSphere()
}

/* ref 指向接收云影的球冠网格，groundAlbedo 为地表反照率 */
export function CloudGround({ ref, groundAlbedo }: { ref: React.Ref<Mesh>; groundAlbedo: Color }) {
  return (
    <mesh ref={ref} visible={false} position={[0, -0.02, 0]} renderOrder={-1}>
      {/* 局部球面提供真实深度，近处采用更密的网格 */}
      <planeGeometry args={[1, 1, 128, 128]} onUpdate={localizeGround} />
      {/* 太阳光、天空散射光和云影由空气透视统一计算 */}
      <meshBasicMaterial color={groundAlbedo} />
    </mesh>
  )
}

/* cloudCoverage 控制云量，groundRef 指向接影地表，atmosphereRef 和 localUpECEF 用于判断日照 */
export function CloudEffects({
  cloudCoverage,
  groundRef,
  atmosphereRef,
  localUpECEF,
}: {
  cloudCoverage: number
  groundRef: React.RefObject<Mesh | null>
  atmosphereRef: React.RefObject<AtmosphereApi | null>
  localUpECEF: Vector3
}) {
  const invalidate = useThree((state) => state.invalidate)
  const [clouds, setClouds] = useState<React.ComponentRef<typeof Clouds> | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const cloudPass = useRef<React.ComponentRef<typeof EffectGroup>>(null)
  const transition = useRef({ from: 0, target: 0, startedAt: 0 })
  /* 云库依次建立缓冲、启用叠加、云影和光束，每帧完成一个阶段 */
  const warmupFrames = useRef(4)
  const size = useThree((state) => state.size)
  const dpr = useThree((state) => state.viewport.dpr)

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

  /* 加载器写入纹理后唤醒按需画布，晴天无需持续轮询加载状态 */
  useEffect(() => {
    /* loaded 和 previous.loaded 分别为本次和上次通知时已完成的资源数 */
    return useProgress.subscribe(({ loaded }, previous) => {
      if (warmupFrames.current && loaded > previous.loaded) invalidate()
    })
  }, [invalidate])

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
    /* 只有白天的云影需要地表深度，暮光和夜间继续使用天空材质的地表补光 */
    if (groundRef.current) {
      const sunHeight = atmosphereRef.current?.sunDirection.dot(localUpECEF) ?? 0
      groundRef.current.visible = clouds.coverage > 0 && sunHeight > 0
    }
    /* 晴天保留加载好的资源，关闭云层通道并停止续帧 */
    if (pass.enabled) invalidate()
  })

  /* 常驻的云层通道复用纹理和着色器，启停与渐变由渲染帧控制 */
  return (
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
      />
      {/* 空气透视使用球面法线计算地表光照，近处云影滤波半径限制为一个纹素 */}
      <AerialPerspective
        sky={false}
        sunLight
        skyLight
        shadowRadius={1} //云影滤波半径 越大越模糊
        stbnTexture={clouds?.stbnTexture ?? undefined}
      />
    </EffectGroup>
  )
}
