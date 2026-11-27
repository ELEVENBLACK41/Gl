/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { useFrame } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import { MathUtils } from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import { CloudLayer } from './cloud-layer'
import { NightSky, type NightSkySettings } from './night-sky'

/* 天空仅作背景，跳过画布拾取 */
function skipRaycast() {}

/* cover 是云量，sunDirection 指向太阳，night 提供与月光共用的月亮方向及夜色 */
export function CloudSky({
  cover,
  sunDirection,
  night,
}: {
  cover: number
  sunDirection: readonly [number, number, number]
  night?: NightSkySettings
}) {
  const [sky] = useState(
    /* 每个挂载的视口拥有独立的官方天空材质 */
    () => new Sky(),
  )
  /* 低太阳高度时增强瑞利散射，太阳升高后平滑趋近原有白天系数 */
  const lowSun = 1 - MathUtils.smoothstep(sunDirection[1], 0.22, 0.45)
  const rayleigh = 0.5 + 2.5 * lowSun / (1 + 16 * Math.max(0, sunDirection[1]))
  /* 日出与日落共用太阳高度曲线，地平线和云层同步从暖色退入夜色 */
  const elevation = Math.asin(Math.max(-1, Math.min(1, sunDirection[1]))) * 180 / Math.PI
  const twilightStrength = Math.exp(-(((elevation + 2) / 10) ** 2))
  useFrame(
    /* camera 提供当前观察点，让天空始终包围相机，平移视口时没有视差 */
    ({ camera }) => sky.position.copy(camera.position),
  )
  useEffect(
    /* primitive 的几何与材质由创建者在卸载时释放 */
    () => () => {
      sky.geometry.dispose()
      sky.material.dispose()
    },
    [sky],
  )
  return (
    <>
      {/* 官方大气绘制天顶、地平线与日轮，云层单独叠加 */}
      <primitive
        object={sky}
        scale={10000}
        frustumCulled={false}
        renderOrder={1000}
        raycast={skipRaycast}
        material-uniforms-cloudCoverage-value={0}
        /* 保持较低的气溶胶散射强度，将柔和光晕集中在白色日轮周围 */
        material-uniforms-turbidity-value={1}
        material-uniforms-mieCoefficient-value={0.001}
        material-uniforms-mieDirectionalG-value={0.79}
        material-uniforms-rayleigh-value={rayleigh}
        material-uniforms-sunPosition-value={sunDirection}
      />
      {/* 随太阳高度淡入夜空，月亮在自身方位绘制 */}
      {night && (sunDirection[1] < 0.22 || night.direction[1] > -0.007) && (
        <NightSky twilightStrength={twilightStrength} night={night} sunDirection={sunDirection} />
      )}
      {/* 云层遮挡日月与星空 */}
      {cover > 0 && <CloudLayer cover={cover} sunDirection={sunDirection}
        twilightColor={night?.twilight} twilightStrength={twilightStrength} />}
    </>
  )
}
