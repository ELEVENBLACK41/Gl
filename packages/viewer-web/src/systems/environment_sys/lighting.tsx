/**
 * 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye
 * 根据当地日月方向更新场景灯光与构件阴影范围
 */
import { useFrame, useThree } from '@react-three/fiber'
import { type AtmosphereApi, SkyLight, SunLight } from '@takram/three-atmosphere/r3f'
import { type ComponentRef, type RefObject, useEffect, useRef, useState } from 'react'
import { type AmbientLight, type DirectionalLight, MathUtils, type Matrix4, type Vector3 } from 'three'
import { getNightWeight } from './night-weight'
import { createShadowFrame } from './shadow-frame'

/* light 使用以场地原点为中心、半径为 extent 的正交阴影范围 */
function fitShadowCamera(light: DirectionalLight, extent: number) {
  const camera = light.shadow.camera
  if (camera.right === extent) return
  camera.left = camera.bottom = -extent
  camera.right = camera.top = extent
  camera.far = extent * 4
  camera.updateProjectionMatrix()
}

/** atmosphereRef 提供日月方向，localUpECEF 和 starsFrame 换算当地高度与方向，shadowRadius 为阴影半径，nightWeight 同步构件材质 */
export function Lighting({ atmosphereRef, localUpECEF, starsFrame, shadowRadius, nightWeight }: {
  atmosphereRef: RefObject<AtmosphereApi | null>
  localUpECEF: Vector3
  starsFrame: Matrix4
  shadowRadius: number
  nightWeight?: { value: number }
}) {
  const sunRef = useRef<ComponentRef<typeof SunLight>>(null)
  const moonRef = useRef<DirectionalLight>(null)
  const ambientRef = useRef<AmbientLight>(null)
  const fillRef = useRef<DirectionalLight>(null)
  const [updateShadows] = useState(createShadowFrame)
  const canvas = useThree(/** state 提供当前视口的 WebGL 画布 */ (state) => state.gl.domElement)
  const invalidate = useThree(/** state 只刷新所属视口 */ (state) => state.invalidate)
  useEffect(
    /** 上下文恢复后贴图对象仍在，GPU 深度数据需要重新绘制 */
    () => {
      /** 固定时刻和静止相机也要立即恢复当前投影 */
      function restoreShadows() {
        if (sunRef.current) sunRef.current.shadow.needsUpdate = true
        if (moonRef.current) moonRef.current.shadow.needsUpdate = true
        invalidate()
      }
      canvas.addEventListener('webglcontextrestored', restoreShadows)
      /** 画布卸载时移除所属监听 */
      return () => canvas.removeEventListener('webglcontextrestored', restoreShadows)
    },
    [canvas, invalidate],
  )
  /** scene 提供投影物，camera 提供图层，按需绘制前同步日月交接 */
  useFrame(({ scene, camera }) => {
    const atmosphere = atmosphereRef.current
    const moon = moonRef.current
    const sun = sunRef.current
    const ambient = ambientRef.current
    const fill = fillRef.current
    if (!atmosphere || !moon || !sun || !ambient || !fill) return
    const sunHeight = localUpECEF.dot(atmosphere.sunDirection)
    const night = getNightWeight(sunHeight)
    if (nightWeight) nightWeight.value = night
    moon.position.copy(atmosphere.moonDirection).transformDirection(starsFrame)
    const moonWeight = night * MathUtils.smoothstep(moon.position.y, 0, 0.09)
    moon.intensity = 0.55 * moonWeight
    moon.castShadow = moon.intensity > 0
    sun.castShadow = sunHeight > 0
    /** 日月不会同时投影，只有方向、覆盖范围或投影物改变才刷新对应深度图 */
    const extent = updateShadows(
      scene, camera, shadowRadius,
      sun.castShadow ? sun : moon.castShadow ? moon : undefined,
      sun.castShadow ? atmosphere.sunDirection : atmosphere.moonDirection,
    )
    sun.distance = extent * 2
    moon.position.multiplyScalar(extent * 2)
    fitShadowCamera(sun, extent)
    fitShadowCamera(moon, extent)
    /* 太阳从 6° 降到地平线时逐渐补光，月光接替后回到夜间基础亮度 */
    const lowSun = 1 - MathUtils.smoothstep(sunHeight, 0, 0.105)
    // 无月光环境补光 0.35  有则0.5  更亮一点
    ambient.intensity = lowSun * MathUtils.lerp(0.35, 0.5, moonWeight)
    /* 无月光时以弱侧光区分构件朝向，避免各个面只有一样的环境光 */
    fill.intensity = 0.3 * lowSun * (1 - moonWeight)
  }, -1)

  return (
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
  )
}
