/**
 * 最后修改时间：2026-12-04；Edit By 性感蟑螂-Sliye
 * 绘制天空和恒星，统一设置暮光、夜景与天空曝光
 */
import { useThree } from '@react-three/fiber'
import { type PrecomputedTextures, SkyMaterial, StarsMaterial } from '@takram/three-atmosphere'
import { Sky, Stars } from '@takram/three-atmosphere/r3f'
import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { type Color, MathUtils, type Matrix4 } from 'three'

/* 天空在地平线上下 3° 过渡，地表从日落开始接入底光 */
const twilightSine = Math.sin(MathUtils.degToRad(3))

/* 日盘、星点和云先在线性空间合成，统一交给 AgX 曝光 */
export const skyExposure = 10

/* 星表 */
const starsDataUrl = new URL('../../renderers/stars.bin', import.meta.url).href

/* groundAlbedo 为地表反照率，starsFrame 转换星表方向，textures 更新时重新绑定天空材质 */
export function AtmosphereSky({
  groundAlbedo,
  starsFrame,
  textures,
}: {
  groundAlbedo: Color
  starsFrame: Matrix4
  textures: PrecomputedTextures
}) {
  const skyRef = useRef<ComponentRef<typeof Sky>>(null)
  const [stars, setStars] = useState<ComponentRef<typeof Stars> | null>(null)
  const gl = useThree((state) => state.gl)
  const invalidate = useThree((state) => state.invalidate)

  /* 天空与星点保留线性高光，由天空通道统一处理辉光和显示颜色 */
  useEffect(() => {
    // 拿到旧的材质引用，再设成 10
    const previousExposure = gl.toneMappingExposure
    gl.toneMappingExposure = skyExposure
    /* material 为天空或星点材质，保留暮光和半浮点高光保护 */
    function installToneMapping(material: SkyMaterial | StarsMaterial) {
      const originalCompile = material.onBeforeCompile
      /* 星点保留深度测试，避免空气透视把星点当作地面重新打光 */
      const originalDepthWrite = material.depthWrite
      if (material instanceof StarsMaterial) material.depthWrite = false
      /* parameters 提供线性输出着色器，renderer 交给大气库适配渲染目标 */
      material.onBeforeCompile = function (parameters, renderer) {
        /* 底光在太阳从 +3° 落到 -3° 期间接替日光，星点仍在 -12° 完全显现
        *  大气得shader使用地心坐标，vCameraPosition从地心指向相机，归一化后得到相机所在位置得近似得向上坐标
        *  把他和太阳得方向做点积，就能知道太阳在地平线得上方还是下方
        *
        */
        parameters.fragmentShader = parameters.fragmentShader
          .replace(
            'void main() {',
            `void main() {
              vec3 localUp = normalize(vCameraPosition);
              float sunHeight = dot(localUp, sunDirection);`,
          )
          /**
           * 给天空和地表加夜间底色
           */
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
                 if (intersectsGround) {
                   /* 直射光退场后再接入地表底光，避免切换接影曲面时亮度突变 */
                   fillWeight = 1.0 - smoothstep(-${twilightSine}, 0.0, sunHeight);
                   fill = nightTint * groundAlbedo * 0.0075;
                 }
               #else
                 if (RayIntersectsGround(ATMOSPHERE, cameraRadius, viewHeight)) fill = vec3(0.0);
               #endif
               outputColor.rgb += fill * fillWeight * atmosphereWeight;
             }
             /* 半浮点通道最多容纳 65504，给正午日盘的辉光合成留出余量 */
             outputColor.rgb = min(outputColor.rgb, vec3(60000.0));
             #include <mrt_output>`,
          )
          /**
           * 对星星做日夜淡出
           */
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
        material.depthWrite = originalDepthWrite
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
  }, [gl, invalidate, textures, stars])

  return (
    <>
      {/* 天空根据相机观察方向绘制大气背景 */}
      {/* 月盘放大 20%，按半径倍率的平方补偿月面亮度 */}
      <Sky
        ref={skyRef}
        moonAngularRadius={0.0054} //月亮得角半径
        lunarRadianceScale={3.6}  //月面辐射亮度倍率
        groundAlbedo={groundAlbedo} //地表反照率 用它来画远处得地表
      />
      {/* 把随时间旋转的星表方向转换为北京本地的北、上、东坐标 */}
      <group matrix={starsFrame} matrixAutoUpdate={false}>
        {/* 星表与天空共用时间、大气纹理和光照方向 */}
        <Stars ref={setStars} data={starsDataUrl} pointSize={1.7} intensity={20} renderOrder={1} />
      </group>
    </>
  )
}
